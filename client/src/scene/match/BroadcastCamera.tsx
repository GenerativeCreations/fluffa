"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { useGameStore } from "@/state/gameStore";
import { camDirection, cameraDistance, consumeRecenter, cutawayNear, getCam, resetCam } from "@/state/cameraControls";
import { indicatorForProjection, setBallIndicator, setMyIndicator } from "@/state/ballIndicator";
import { serverNowMs } from "@/state/matchClock";
import { replay } from "@/state/replay";
import { replayShot } from "./replayShot";
import { showcaseMode, type ShowcaseMode } from "../showcase/poses";
import { sampleEntity } from "../interpolation";
import { usePitchGeometry } from "../pitchGeometry";
import { furView } from "../fur";
import { ghost } from "../toyShading";
import { champion } from "./champion";
import { followTarget, goalStage, lensBlur, lensClearance, mapCover } from "./cameraFollow";

/** Where the camera currently looks; the shadow light follows it. */
export const cameraFocus = new THREE.Vector3();
const BALL_R = .6;

/** Pixels the front-page menu fills from the bottom of an upright phone; the cast stands on top of it. */
const PHONE_MENU = 508;
/** Any further back and the near boards and stand get between the lens and the cast. */
const SHOWCASE_REACH = 27;
/** Team-photo framing for the front page and lobby, leaving room for the panels around it. */
function frameShowcase(camera: THREE.PerspectiveCamera, mode: Exclude<ShowcaseMode, null>, width: number, height: number, seconds: number) {
  const wide = width >= 1100 && height >= 600, aspect = width / height;
  // Landscape phones and small tablets keep the menu on the left, like the desktop front page.
  const split = !wide && width >= 640 && aspect > 1.2;
  const row = mode === "front" ? (wide ? 15 : split ? 9 : 14.4) : wide ? 17 : 14.8;
  const share = split ? .5 : !wide ? .98 : mode === "front" ? .56 : Math.max(.5, 1 - 676 / width);
  const visible = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const wanted = Math.max(17, row / (visible * aspect * share)), reach = Math.min(SHOWCASE_REACH, wanted);
  // A tall narrow screen asks for more distance than there is, so the rest comes from a wider lens.
  const lens = wanted / reach;
  const yaw = Math.sin(seconds * .22) * (wide ? .1 : .05), pitch = .085;
  // Wide screens: cast right of the title. Tall screens: cast above the buttons.
  const right = split ? .25 : wide && mode === "front" ? .212 : 0, up = split ? .04 : wide ? (mode === "front" ? -.1 : .085) : mode === "front" ? THREE.MathUtils.clamp(PHONE_MENU / height + width / (row * height) * 2.2 - .5, .08, .36) : .1;
  cameraFocus.set(0, 0, -1);
  camera.position.set(Math.sin(yaw) * Math.cos(pitch) * reach, 2.2 + Math.sin(pitch) * reach, Math.cos(yaw) * Math.cos(pitch) * reach - 1);
  camera.lookAt(0, 2.2, -1);
  camera.near = .5;
  camera.setViewOffset(width, height, (.5 - (.5 + right) * lens) * width, (.5 - (.5 - up) * lens) * height, width * lens, height * lens);
  camera.updateMatrixWorld();
  return reach;
}

const CENTRE = { x: 0, z: 3 };
/** Televised main-stand camera: follows the ball while keeping your player in shot. */
export function BroadcastCamera() {
  const geometry = usePitchGeometry();
  const wide = useMemo(() => process.env.NODE_ENV !== "production" && typeof window !== "undefined" && new URLSearchParams(window.location.search).get("stadiumView") === "wide", []);
  useEffect(() => { resetCam(); }, [geometry.halfX, geometry.halfZ]);
  const pivot = useRef(new THREE.Vector3());
  const target = useRef(new THREE.Vector3());
  const direction = useRef(new THREE.Vector3());
  const projected = useRef(new THREE.Vector3());
  const distance = useRef(0);
  const closeUp = useRef(0);
  const blocker = useRef<{ key: string | null; strength: number }>({ key: null, strength: 0 });
  const lead = useRef({ x: 0, ballX: 0 });
  const kickOff = useRef(0), finalSeconds = useRef(0);
  const calm = useMemo(() => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  const lookAt = useRef(new THREE.Vector3());
  const filming = useRef(false);
  const subject = useRef(new THREE.Vector3());
  const heroDirection = useRef(new THREE.Vector3());
  useFrame((state, dt) => {
    const camera = state.camera as THREE.PerspectiveCamera;
    const { myPlayerId, phase, events, roster, selectedMatchId, worldStatus, score0, score1 } = useGameStore.getState();
    const show = wide ? null : showcaseMode(selectedMatchId, worldStatus, phase);
    if (show) {
      lensBlur.focus = frameShowcase(camera, show, state.size.width, state.size.height, state.clock.elapsedTime);
      distance.current = 0;
      goalStage.on = false; goalStage.final = false; kickOff.current = 0;
      furView.distance = 0;
      ghost.blocker.value.w = 0;
      lensBlur.strength = .75; lensBlur.hush = 0;
      lensClearance.current = 0;
      setBallIndicator(null); setMyIndicator(null);
      return;
    }
    const ball = sampleEntity("ball");
    if (replay.on && ball) {
      // The second camera: low beside the goal, turning with the ball. A cut in and a cut out.
      const { from, to } = replayShot(geometry, ball, replay.side);
      if (!filming.current) { lookAt.current.set(to.x, to.y, to.z); camera.position.set(from.x, from.y, from.z); }
      filming.current = true;
      camera.position.lerp(projected.current.set(from.x, from.y, from.z), 1 - Math.exp(-dt * 3.2));
      lookAt.current.lerp(projected.current.set(to.x, to.y, to.z), 1 - Math.exp(-dt * 7));
      camera.lookAt(lookAt.current);
      if (camera.view?.enabled) camera.clearViewOffset();
      camera.near = .5;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      cameraFocus.set(ball.x, 1, ball.z);
      furView.distance = lensBlur.focus = camera.position.distanceTo(lookAt.current);
      lensBlur.strength = .5; lensBlur.hush = .5;
      lensClearance.current = 0;
      ghost.blocker.value.w = 0; ghost.who = null;
      goalStage.on = false; closeUp.current = 0; distance.current = 0;
      setBallIndicator(null); setMyIndicator(null);
      return;
    }
    filming.current = false;
    const me = myPlayerId != null ? sampleEntity(`p:${myPlayerId}`) : null;
    // Only a struck ball earns a lead: dribbles and short passes leave the frame at rest.
    const flight = ball ? (ball.x - lead.current.ballX) / Math.max(dt, .001) : 0, pace = Math.abs(flight) > 60 ? 0 : flight;
    lead.current.ballX = ball?.x ?? 0;
    lead.current.x = THREE.MathUtils.damp(lead.current.x, THREE.MathUtils.clamp(pace * .24, -6, 6) * THREE.MathUtils.smoothstep(Math.abs(pace), 15, 25), 3.2, dt);
    const cam = getCam();
    const captain = wide ? null : champion(phase, score0, score1, roster);
    const celebrating = (phase === 3 || captain !== null) && !wide;
    const follow = wide ? { x: 0, z: 0, pull: 1 } : followTarget(geometry, celebrating ? null : me, ball, cameraDistance(cam.zoom) / cameraDistance(11), celebrating ? 0 : lead.current.x);
    target.current.set(follow.x, 1, follow.z);
    // Snap on a reset (R / button) or whenever the pivot is far off: a fresh match, a
    // reconnect or a player switch would otherwise drift across the whole pitch.
    const snap = consumeRecenter() || distance.current === 0 || pivot.current.distanceTo(target.current) > 34;
    pivot.current.lerp(target.current, snap ? 1 : 1 - Math.pow(.03, dt));
    const wanted = cameraDistance(cam.zoom, state.size.width / state.size.height) * (celebrating ? .62 : follow.pull);
    distance.current = snap ? wanted : THREE.MathUtils.damp(distance.current, wanted, celebrating ? 1.6 : 2.4, dt);
    camDirection(direction.current);
    // Goal cut: swing down to pitch level beside the scorer, leaving room for the banner.
    const goal = celebrating ? events.findLast(event => event.kind === 0) : undefined;
    const hero = goal && roster.find(player => player.team === goal.team && player.name === goal.who);
    const star = captain ? CENTRE : hero && sampleEntity(`p:${hero.id}`);
    // The trophy shot is a cut; the goal shot swoops in.
    closeUp.current = !star ? 0 : captain ? 1 : THREE.MathUtils.damp(closeUp.current, 1, 3.2, dt);
    finalSeconds.current = captain ? finalSeconds.current + dt : 0;
    goalStage.final = captain !== null;
    goalStage.on = !!star;
    if (star) {
      goalStage.x = star.x; goalStage.z = star.z; goalStage.yaw = cam.yaw + (star.x > 0 ? -.3 : .3);
      goalStage.limitX = geometry.halfX - 1.4; goalStage.limitZ = geometry.halfZ - 1.4;
      const drift = cam.yaw + (star.x > 0 ? -.3 : .3) + Math.sin(state.clock.elapsedTime * .35) * .1;
      const push = captain ? 1.42 - .3 * THREE.MathUtils.smoothstep(finalSeconds.current, 0, 5) : 1;
      const low = captain ? .07 : .11, size = captain ? 1 : THREE.MathUtils.clamp(goalStage.size, .76, 1), reach = push * 15.3 * size * Math.max(1, Math.min(1.5, Math.sqrt(1.25 / (state.size.width / state.size.height))));
      goalStage.reach = 15.3 * size;
      subject.current.set(star.x, captain ? 3.6 : 2.95 * (.25 + size * .75), star.z);
      const ease = THREE.MathUtils.smoothstep(closeUp.current, 0, 1);
      pivot.current.lerp(subject.current, ease);
      heroDirection.current.set(Math.sin(drift) * Math.cos(low), Math.sin(low), Math.cos(drift) * Math.cos(low));
      direction.current.lerp(heroDirection.current, ease).normalize();
      distance.current = THREE.MathUtils.lerp(distance.current, reach, ease);
    }
    // Kick-off: open low over the centre circle and crane up to the match view as the count runs down.
    kickOff.current = phase === 1 ? Math.min(1, kickOff.current + Math.min(dt, .1) / 2.4) : 0;
    const crane = wide || calm || phase !== 1 ? 1 : THREE.MathUtils.smootherstep(kickOff.current, 0, 1);
    // Start on the side your team faces, so the captain looks into the lens.
    const yaw = cam.yaw + (1 - crane) * (roster.find(player => player.id === myPlayerId)?.team === 1 ? -.75 : .75), pitch = THREE.MathUtils.lerp(Math.min(cam.pitch, .13), cam.pitch, crane);
    if (crane < 1) {
      heroDirection.current.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
      direction.current.copy(heroDirection.current);
      distance.current = THREE.MathUtils.lerp(22, wanted, crane);
      pivot.current.lerpVectors(subject.current.set(0, .9, 0), target.current, crane);
    }
    camera.position.copy(pivot.current).addScaledVector(direction.current, distance.current);
    // In open play look past the ball, so the action sits in the lower middle with the stand above it.
    const raise = wide ? 0 : distance.current * .075 * (1 - closeUp.current) * Math.max(0, 1 - cam.pitch / .8);
    lookAt.current.copy(pivot.current).setY(pivot.current.y + raise);
    camera.lookAt(lookAt.current);
    // Slide the picture sideways so the scorer stands clear of the lower-third banner.
    const shift = star && state.size.width > state.size.height ? closeUp.current * (captain ? .17 : .13) : 0;
    // Upright phones put the result under the podium instead.
    const lift = captain && state.size.width <= state.size.height ? .2 : 0;
    if (lift) camera.setViewOffset(state.size.width, state.size.height, 0, lift * state.size.height, state.size.width, state.size.height);
    else if (shift > .001) camera.setViewOffset(state.size.width, state.size.height, -shift * state.size.width, 0, state.size.width, state.size.height);
    else if (camera.view?.enabled) camera.clearViewOffset();
    const near = cutawayNear(distance.current, yaw, pitch, geometry.halfX, geometry.halfZ, pivot.current.x, pivot.current.z);
    lensClearance.current = star ? distance.current * .72 * closeUp.current : 0;
    const wantedNear = star ? 1 : near;
    if (Math.abs(camera.near - wantedNear) > .01) {
      camera.near = wantedNear;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
    // Whoever covers your athlete fades out, one blocker at a time.
    const veil = blocker.current;
    let covering: string | null = null, best = 3.6;
    if (me && phase === 2 && !wide) {
      const awayX = camera.position.x - me.x, awayZ = camera.position.z - me.z, away = Math.hypot(awayX, awayZ);
      mapCover.on = false;
      for (const player of roster) {
        const spot = sampleEntity(`p:${player.id}`);
        if (spot) {
          projected.current.set(spot.x, 1.2, spot.z).project(camera);
          const across = Math.abs(projected.current.x) * state.size.width / 2, above = (projected.current.y + 1) / 2 * state.size.height;
          if (across < 130 && above > -50 && above < 165) mapCover.on = true;
        }
        // Someone flat on the grass, floored or sliding, covers nobody.
        if (player.id === myPlayerId || Math.max(player.downedUntilMs, player.slideUntilMs) > serverNowMs()) continue;
        const pose = sampleEntity(`p:${player.id}`);
        if (!pose) continue;
        const dx = pose.x - me.x, dz = pose.z - me.z, along = (dx * awayX + dz * awayZ) / away, across = Math.abs(dx * awayZ - dz * awayX) / away;
        if (along < 1.4 || along > 10.5 || across > 2.3) continue;
        // Closest to the sight line first, then closest to the athlete.
        if (across + along * .12 < best) { best = across + along * .12; covering = `p:${player.id}`; }
      }
      ghost.mine.value.set(me.x, 2, me.z).applyMatrix4(camera.matrixWorldInverse);
    }
    veil.strength = THREE.MathUtils.damp(veil.strength, covering != null && covering === veil.key ? 1 : 0, 9, dt);
    if (veil.strength < .02) veil.key = covering;
    const hidden = veil.key ? sampleEntity(veil.key) : null;
    if (hidden) projected.current.set(hidden.x, 2, hidden.z).applyMatrix4(camera.matrixWorldInverse);
    ghost.who = veil.strength > .3 ? veil.key : null;
    ghost.blocker.value.set(projected.current.x, projected.current.y, projected.current.z, hidden ? veil.strength : 0);
    furView.distance = distance.current;
    lensBlur.focus = distance.current;
    // Broadcast lenses let the stand fall out of focus a little even in open play.
    lensBlur.strength = star ? closeUp.current : wide ? 0 : .6;
    lensBlur.hush = wide ? 0 : 1 - closeUp.current;
    cameraFocus.copy(pivot.current);
    // Nobody needs directions to the ball while a close-up or a result is showing.
    if (ball && phase <= 2) {
      projected.current.set(ball.x, BALL_R + ball.y, ball.z).project(camera);
      setBallIndicator(indicatorForProjection(projected.current.x, projected.current.y, state.size.width, state.size.height));
    } else setBallIndicator(null);
    if (me && phase === 2 && !wide) {
      projected.current.set(me.x, 2, me.z).project(camera);
      setMyIndicator(indicatorForProjection(projected.current.x, projected.current.y, state.size.width, state.size.height));
    } else setMyIndicator(null);
  }, -5);
  return null;
}
