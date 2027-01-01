'use client';

import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { getCam } from '@/state/cameraControls';
import { beginCharge, endCharge } from '@/state/charge';
import { useGameStore } from '@/state/gameStore';
import { clearAll, noteServerClock, pushSnapshot } from '@/state/worldBuffer';
import { KeyGuide, MatchHud, PlayerBar } from '@/scene/hud/MatchHud';
import { Minimap } from '@/scene/Minimap';
import { SoundButton } from '@/scene/hud/SoundButton';
import { CommentaryTicker } from '@/scene/CommentaryTicker';
import { BallArrow } from '@/scene/BallArrow';
import { MOMENTS, rosterFor, type Moment, type MomentName } from './moments';

const Scene = dynamic(() => import('@/scene/Scene'), { ssr: false });
const LEAD_MS = 2500;
declare global { interface Window { /** Stage start, read by the capture script. */ __labStart?: number; /** Plays the moment again from its first frame. */ __relive?: () => void } }

/** Development-only art review stage. `?moment=shot&home=0&away=9`; add `show=1` for the lobby line-up,
 * `people=2,8` to have other humans control those movers,
 * `shape=1,lift` to hold a shot with that spin (-1 to 1) and lift on it. */
export default function MatchLab() {
  const params = useSearchParams();
  const name = (Object.hasOwn(MOMENTS, params.get('moment') ?? '') ? params.get('moment') : 'play') as MomentName;
  const moment: Moment = MOMENTS[name];
  const home = Number(params.get('home')) || 0;
  const away = params.has('away') ? Number(params.get('away')) || 0 : 9;
  const camera = useMemo(() => ({ zoom: Number(params.get('zoom')) || moment.zoom, yaw: moment.yaw, pitch: Number(params.get('pitch')) || moment.pitch }), [params, moment]);
  const cast = Number(params.get('cast')) || 0;
  const people = params.get('people');
  const show = params.get('show') === '1';
  const shape = params.get('shape');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    clearAll();
    const store = useGameStore.getState();
    // Without a selected match the arena shows the front-page cast instead of play.
    useGameStore.setState({ selectedMatchId: 'lab', worldStatus: 'ready', status: 'connected' });
    store.setSides({
      team0Country: home, team1Country: away, team0Custom: false, team1Custom: false, team0Kit: 0, team1Kit: 0,
      team0Animals: [], team1Animals: [], host: 0, teamSize: moment.players.length / 2, geometryVersion: 1,
      team0Formation: 0, team1Formation: 0, team0Name: '', team1Name: '',
    });
    const roster = rosterFor(moment, cast, people?.split(',').map(Number));
    roster.forEach(store.upsertPlayer);
    store.setMyPlayer(roster[moment.me].id, roster[moment.me].team);
    store.setMatch(moment.score?.[0] ?? (moment.phase === 3 ? 1 : 0), moment.score?.[1] ?? 0, show ? 0 : moment.phase, 1, false);
    const reference = Date.now() + LEAD_MS;
    if (moment.phase === 3) store.addEvent({ id: 1, kind: 0, team: roster[moment.me].team, who: roster[moment.me].name, atMs: reference - 300 });
    window.__relive = () => {
      const { score0, score1 } = useGameStore.getState();
      // One goal fewer first, so the stands erupt again too.
      store.setMatch(moment.phase === 3 ? score0 - 1 : score0, score1, 2, 1, false);
      setTimeout(() => store.setMatch(score0, score1, show ? 0 : moment.phase, 1, false), 400);
    };
    const push = () => {
      const now = Date.now();
      noteServerClock(now);
      // Loop so the stage keeps moving when a person watches it; captures sample at `reference`.
      const at = (((now - reference + LEAD_MS) % (LEAD_MS * 1.6)) - LEAD_MS) / 1000;
      moment.players.forEach((mover, index) => {
        const moving = mover.vx !== 0 || mover.vz !== 0;
        pushSnapshot(`p:${500 + cast + index}`, {
          t: now, x: mover.x + mover.vx * at, z: mover.z + mover.vz * at,
          facing: mover.facing ?? (moving ? Math.atan2(mover.vz, mover.vx) : 0),
          ...(mover.kick ? { actionKind: 'kick' as const, actionContactAtMs: now - at * 1000 } : {}),
        });
      });
      const { ball, ref } = moment;
      // A struck ball rolls along at the kicker's feet until the boot arrives.
      const kicker = moment.players.find(mover => mover.kick), roll = at >= 0 ? ball : ball.inbound ? { vx: ball.inbound[0], vz: ball.inbound[1] } : kicker ?? ball;
      pushSnapshot('ball', { t: now, x: ball.x + roll.vx * at, z: ball.z + roll.vz * at, y: Math.max(0, ball.y - Math.max(0, -at) * ball.y * 3), facing: 0 });
      pushSnapshot('ref', { t: now, x: ref.x + ref.vx * at, z: ref.z + ref.vz * at, facing: ref.facing ?? Math.atan2(ref.vz, ref.vx) });
    };
    push();
    const timer = setInterval(push, 40);
    const mount = requestAnimationFrame(() => { window.__labStart = reference - LEAD_MS; setReady(true); });
    return () => { clearInterval(timer); cancelAnimationFrame(mount); setReady(false); useGameStore.getState().resetMatchWorld(); useGameStore.setState({ selectedMatchId: null }); };
  }, [moment, home, away, show, cast, people]);

  useEffect(() => {
    if (!ready) return;
    // The camera rig resets itself whenever the pitch geometry settles, so hold the
    // requested framing through the lead-in and then hand control back.
    const frame = () => {
      const view = getCam();
      if (camera.zoom) view.zoom = camera.zoom;
      if (camera.yaw != null) view.yaw = camera.yaw;
      if (camera.pitch) view.pitch = camera.pitch;
    };
    const timer = setInterval(frame, 50);
    const stop = setTimeout(() => clearInterval(timer), LEAD_MS * 2);
    return () => { clearInterval(timer); clearTimeout(stop); };
  }, [ready, camera]);

  useEffect(() => {
    if (!ready || !shape) return;
    const hold = () => beginCharge(Number(shape.split(',')[0]) || 0, shape.includes('lift'));
    const start = setTimeout(hold, 300), timer = setInterval(hold, 1400);
    return () => { clearTimeout(start); clearInterval(timer); endCharge(); };
  }, [ready, shape]);

  return <main className="relative h-dvh overflow-hidden bg-[#0a2e16]" data-moment={name} data-lead-ms={LEAD_MS}>
    {ready && <div className="absolute inset-0 z-0 isolate"><Scene /></div>}
    {ready && params.get('hud') === '1' && <><MatchHud /><PlayerBar touch={false} /><BallArrow /><Minimap /><CommentaryTicker />{params.get('keys') === '1' && <KeyGuide />}</>}
    {params.get('sound') === '1' && <SoundButton className="fluffa-sound absolute z-40" />}
  </main>;
}
