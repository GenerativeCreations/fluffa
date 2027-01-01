import { act, createRoot, extend } from "@react-three/fiber";
import * as THREE from "three";
import { Animal, type AnimalProps } from "../src/scene/Animal";
import { ANIMALS, kitFor } from "../src/state/countries";
import { useGameStore } from "../src/state/gameStore";
import { clearAll, noteServerClock, pushSnapshot, resetClock, type Snapshot } from "../src/state/worldBuffer";

/** One moment of a staged match: what the server says and what the roster shows. */
export interface Beat {
  name: string; seconds: number;
  /** Metres per second along +X, and turn in radians per second. */
  speed?: number; spin?: number;
  props?: Partial<AnimalProps>;
  /** Milliseconds a lunge or a fall lasts from the start of the beat. */
  slide?: number; down?: number;
  kick?: Snapshot["actionKind"];
  ballNear?: boolean;
  /** Anything else that changes as the beat starts, such as the match phase. */
  enter?: () => void;
}
export interface Joints { root: THREE.Object3D; rig: THREE.Object3D; upper: THREE.Object3D; head: THREE.Object3D; legs: THREE.Object3D[]; arms: THREE.Object3D[] }

/** Runs the real athletes through a match, without a browser or a graphics card, on a clock the test owns. */
export async function playBeats(cast: readonly { key: string; id: number; num: number }[], beats: readonly Beat[], fps: number, look: (beat: Beat, seconds: number, cast: number, joints: Joints) => void) {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  extend(THREE as never);
  const realNow = Date.now;
  let now = 1_800_000_000_000;
  Date.now = () => now;
  const canvas = { width: 640, height: 480, style: {}, addEventListener() {}, removeEventListener() {} };
  const gl = { render() {}, setPixelRatio() {}, setSize() {}, dispose() {}, shadowMap: {}, domElement: canvas, xr: { addEventListener() {}, removeEventListener() {} } };
  const root = createRoot(canvas as never);
  try {
    resetClock(); clearAll();
    await root.configure({ gl: () => gl as never, frameloop: "never", size: { width: 640, height: 480, top: 0, left: 0 }, camera: { position: [0, 30, 34] } });
    const at = cast.map((_, i) => ({ x: 0, z: (i % 20 - 10) * 3, facing: i }));
    const kits = [kitFor(0), kitFor(9)];
    let clock = 0, nextPush = 0, store: ReturnType<typeof root.render> | undefined;
    for (const beat of beats) {
      const from = now, until = (ms?: number) => ms ? from + ms : 0;
      const push = () => {
        noteServerClock(now);
        cast.forEach(({ id }, i) => pushSnapshot(`p:${id}`, { t: now, ...at[i], ...(beat.kick ? { actionKind: beat.kick, actionContactAtMs: from + 200 } : {}) }));
        pushSnapshot("ball", { t: now, x: beat.ballNear ? at[0].x + 1 : 30, z: beat.ballNear ? at[0].z : 5, facing: 0 });
      };
      if (!store) push();
      await act(async () => {
        beat.enter?.();
        store = root.render(<>{cast.map(({ key, id, num }, i) =>
          <Animal key={id} id={id} num={num} def={ANIMALS[key]} kit={kits[i % 2]} isMe={false} slideUntilMs={until(beat.slide)} downedUntilMs={until(beat.down)} {...beat.props} />)}</>);
      });
      const { advance, scene } = store!.getState();
      const joints = scene.children.filter(child => child.getObjectByName("athlete-head")).map((body): Joints => {
        const head = body.getObjectByName("athlete-head")!, upper = head.parent!, source = upper.parent!;
        const arms = upper.children.filter(part => part.scale.y !== 1 && Math.abs(part.position.z) > .1);
        return { root: body, head, upper, rig: source.parent!, legs: source.children.slice(0, 2), arms };
      });
      for (let frame = 0; frame < beat.seconds * fps; frame++) {
        now += 1000 / fps; clock += 1 / fps;
        for (const place of at) {
          place.facing += (beat.spin ?? 0) / fps;
          place.x += Math.cos(place.facing) * (beat.speed ?? 0) / fps; place.z += Math.sin(place.facing) * (beat.speed ?? 0) / fps;
        }
        if (now >= nextPush) { nextPush = now + 40; push(); }
        advance(clock);
        joints.forEach((body, i) => look(beat, frame / fps, i, body));
      }
    }
  } finally {
    await act(async () => { root.unmount(); });
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: undefined });
    useGameStore.setState({ phase: 0 });
    Date.now = realNow; resetClock(); clearAll();
  }
}
