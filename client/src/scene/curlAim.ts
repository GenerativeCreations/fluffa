import { heldShape } from "@/state/charge";
import { autoSpin, type ShotFrom } from "@/state/curl";
import { useGameStore } from "@/state/gameStore";
import { pitchGeometry } from "@/state/pitchGeometry";
import { sampleEntity } from "./interpolation";

/** Close enough to the ball, on the ground, to strike it. */
const AT_FEET = 3.4;

/** Where I would shoot from this instant, and whether the ball is there to be struck. */
export function shotFrom(): (ShotFrom & { keeperZ: number; atFeet: boolean }) | null {
  const { myPlayerId, roster, teamSize, geometryVersion } = useGameStore.getState();
  const me = roster.find(player => player.id === myPlayerId), pose = me && sampleEntity(`p:${me.id}`), ball = pose && sampleEntity("ball");
  if (!me || !pose) return null;
  const keeper = roster.find(player => player.team !== me.team && player.slot === 0), at = keeper && sampleEntity(`p:${keeper.id}`);
  return {
    x: pose.x, z: pose.z, facing: pose.facing, goalX: (me.team === 0 ? 1 : -1) * pitchGeometry(teamSize, geometryVersion).halfX, keeperZ: at ? at.z : pose.z,
    atFeet: !!ball && (ball.y ?? 0) < 1.2 && Math.hypot(ball.x - pose.x, ball.z - pose.z) < AT_FEET,
  };
}

/** Spin on the shot being held, -1 to 1; 0 for a straight one. The server judges whether the ball was in reach. */
export function loadedSpin(from: ShotFrom & { keeperZ: number } | null = shotFrom()): number {
  const side = heldShape()?.side;
  if (!side || !from) return 0;
  // Positive spin turns to the right of the way the ball is going, whichever goal it is going to.
  return side === "auto" ? autoSpin(from, from.keeperZ) : side;
}
