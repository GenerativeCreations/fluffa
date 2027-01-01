"use client";

import { useEffect, useState } from "react";
import { leaveForDiscovery, skipLesson } from "@/net/spacetime";
import { pushBrowserUrl } from "@/state/browserLocation";
import { useControlLabel, useDevice, type Device } from "@/state/controlLabels";
import { useGameStore, useTraining } from "@/state/gameStore";
import { ALL_LESSONS, countLearned, learned, LESSONS, lessonKeys, nextLesson, PRACTICE, SCRIMMAGE, type LessonId } from "@/state/lessons";
import { sampleEntity } from "../interpolation";
import { useTouchLayout } from "../TouchControls";
import { beginTraining } from "../TrainingChoices";

/** How long a finished lesson is cheered before the next one is set. */
const CHEER_MS = 1500;
const CHEERS = ["Nice!", "Got it!", "Lovely!", "That's it!", "Great!"];

function Keys({ lesson, device }: { lesson: LessonId; device: Device }) {
  useControlLabel(); // drawn again when a key is changed
  return <span className="fluffa-lesson-keys">{lessonKeys(lesson, device).map((key, i) => <kbd key={i}>{key}</kbd>)}</span>;
}

/** Whether the ball is within reach, looked at a few times a second. */
function useHasBall(): boolean {
  const [has, setHas] = useState(true);
  useEffect(() => {
    const timer = setInterval(() => {
      const id = useGameStore.getState().myPlayerId, me = id == null ? null : sampleEntity(`p:${id}`), ball = sampleEntity("ball");
      setHas(!!me && !!ball && Math.hypot(me.x - ball.x, me.z - ball.z) < 5);
    }, 250);
    return () => clearInterval(timer);
  }, []);
  return has;
}

/** Scrimmage: one thing to try at a time. */
function LessonCard({ done }: { done: number }) {
  const device = useDevice(useTouchLayout()), hasBall = useHasBall();
  const [at, setAt] = useState(() => nextLesson(done));
  const [skipped, setSkipped] = useState(-1);
  const passed = at >= 0 && learned(done, at);
  useEffect(() => {
    if (!passed) return;
    const timer = setTimeout(() => setAt(nextLesson(done)), skipped === at ? 0 : CHEER_MS);
    return () => clearTimeout(timer);
  }, [passed, done, at, skipped]);

  if (at < 0) return <section className="fluffa-lesson absolute" data-passed aria-live="polite">
    <strong>That&apos;s every control!</strong><p>Next goal wins the scrimmage.</p>
  </section>;
  const lesson = LESSONS[at], cheer = passed && skipped !== at;
  return <section className="fluffa-lesson absolute" data-passed={cheer || undefined} aria-label="Lesson">
    <div className="fluffa-lesson-bar" role="progressbar" aria-label="Lessons done" aria-valuemin={0} aria-valuemax={LESSONS.length} aria-valuenow={countLearned(done)}>
      {LESSONS.map(({ id }, i) => <i key={id} data-done={learned(done, i) || undefined} data-now={i === at || undefined} />)}
    </div>
    <div aria-live="polite">
      <header><strong>{cheer ? CHEERS[at % CHEERS.length] : lesson.name}</strong>{!cheer && <Keys lesson={lesson.id} device={device} />}</header>
      <p>{cheer ? `${lesson.name} learned.` : lesson.ball && !hasBall ? "Get to the ball first. Run into whoever has it, or slide." : lesson.how}</p>
    </div>
    {!cheer && <button type="button" onClick={() => { setSkipped(at); skipLesson(at); }}>Skip</button>}
  </section>;
}

/** Practice: everything there is to try, ticked off as it is done. */
function PracticeList({ done }: { done: number }) {
  const device = useDevice(useTouchLayout());
  return <details className="fluffa-tries absolute" open={device !== "touch"} key={device === "touch" ? "small" : "wide"}>
    <summary>Tried {countLearned(done)} of {LESSONS.length}</summary>
    <ul>{LESSONS.map((lesson, i) => <li key={lesson.id} data-done={learned(done, i) || undefined}>
      <b aria-label={learned(done, i) ? "Done" : "Not yet"}>{learned(done, i) ? "✓" : ""}</b><span>{lesson.name}</span><Keys lesson={lesson.id} device={device} />
    </li>)}</ul>
  </details>;
}

/** After the last goal there is no lobby to go back to, so say what is next. */
function WhatNext() {
  const play = async () => {
    await leaveForDiscovery();
    const url = new URL(window.location.href);
    url.searchParams.set("quick", "1");
    pushBrowserUrl(url.toString());
  };
  return <section className="fluffa-panel fluffa-next absolute" aria-label="What next">
    <strong>You know every control</strong>
    <button type="button" className="fluffa-cta" onClick={() => void play()}>Play a real match</button>
    <button type="button" className="fluffa-ghost" onClick={() => void beginTraining(SCRIMMAGE)}>Scrimmage again</button>
    <button type="button" className="fluffa-ghost" onClick={() => void leaveForDiscovery()}>Main menu</button>
  </section>;
}

export function Lessons() {
  const training = useTraining(), phase = useGameStore(s => s.phase), seated = useGameStore(s => s.myPlayerId != null);
  if (!training || !seated) return null;
  if (phase === 5) return <WhatNext />;
  if (training.mode === PRACTICE) return <PracticeList done={training.done} />;
  // Kept in place, though hidden, through goals: a lesson learned by scoring is still cheered afterwards.
  return <div hidden={phase !== 2}><LessonCard key={training.matchId} done={training.done & ALL_LESSONS} /></div>;
}
