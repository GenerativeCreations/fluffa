import type { PlayerMeta } from '@/state/gameStore';

/**
 * Staged match moments for repeatable art review. Everything is rendered by the
 * production <Scene>; only the replicated inputs (roster and snapshots) are authored.
 * A mover is at (x, z) exactly at the moment's reference time and travels at (vx, vz).
 */
export interface Mover { x: number; z: number; vx: number; vz: number; facing?: number; kick?: boolean; emote?: number; down?: boolean; slide?: boolean }
export interface Moment {
  phase: number;
  me: number;
  zoom?: number;
  yaw?: number;
  pitch?: number;
  ball: { x: number; z: number; y: number; vx: number; vz: number; /** Velocity on the way in, before the reference time. */ inbound?: readonly [number, number] };
  ref: Mover;
  players: Mover[];
  /** Score on the board, and who got the goals by roster order. */
  score?: readonly [number, number];
  goals?: readonly number[];
}

const run = (x: number, z: number, vx: number, vz: number, extra: Partial<Mover> = {}): Mover => ({ x, z, vx, vz, ...extra });

export const MOMENTS = {
  /** Contested midfield break at the default camera. */
  play: {
    phase: 2, me: 3, ball: { x: 6, z: 3, y: 0, vx: 7, vz: -1 }, ref: run(-8, -11, 5, -1),
    players: [
      run(-49, 0, 0, 0, { facing: 0 }), run(-20, -12, 6, 1), run(-18, 13, 6, -1), run(4, 3.4, 8, -1), run(14, -9, 8, 1),
      run(49, 0, 0, 0, { facing: Math.PI }), run(24, 9, -5, -3), run(22, -7, -4, 2), run(9, 0, -6, 2), run(1, 8, 6, -4),
    ],
  },
  /** Carrying the ball along the near touchline, where the map and key guide sit. */
  touchline: {
    phase: 2, me: 3, ball: { x: 9, z: 31, y: 0, vx: 8, vz: 0 }, ref: run(-6, 12, 5, 1),
    players: [
      run(-49, 0, 0, 0, { facing: 0 }), run(-14, -8, 6, 1), run(-12, 22, 6, 0), run(6, 31, 8, 0), run(20, 4, 8, 1),
      run(49, 0, 0, 0, { facing: Math.PI }), run(24, 18, -5, 3), run(22, -7, -4, 2), run(14, 26, -5, 3), run(-2, 28, 7, 2),
    ],
  },
  /** A flat-out break at match speed: everyone chases the player on the ball. */
  chase: {
    phase: 2, me: 3, zoom: 14, ball: { x: 21.6, z: 2.4, y: 0, vx: 19, vz: 1 }, ref: run(9, -9, 14, 1),
    players: [
      run(-49, 0, 0, 0, { facing: 0 }), run(-4, -12, 15, 1), run(2, 13, 15, -1), run(20, 2, 19, 1), run(23, -9, 17, 2),
      run(50, 1, 0, 0, { facing: Math.PI }), run(16, 5.4, 21, -1), run(15, -2.6, 22, 2), run(27, 7, 12, -7), run(9, 9, 16, -3),
    ],
  },
  /** A struck shot with the keeper set. */
  shot: {
    phase: 2, me: 3, ball: { x: 37.6, z: .3, y: 1.4, vx: 26, vz: 3 }, ref: run(28, -12, 4, 1),
    players: [
      run(-46, 0, 0, 0, { facing: 0 }), run(4, -10, 5, 0), run(10, 13, 6, -1), run(36, 0, 6, 1, { kick: true }), run(40, -12, 7, 3),
      run(52, 2.4, 0, 3, { facing: Math.PI }), run(38.5, 6.8, 6, 0, { slide: true }), run(41, -5, 4, 3), run(30, 6, 7, -2), run(28, -8, 6, 2),
    ],
  },
  /** The keeper at full stretch and a rival flat on the grass. */
  save: {
    phase: 2, me: 3, zoom: 22, ball: { x: 48.8, z: 6.7, y: 1.9, vx: 2, vz: 2, inbound: [25, 11] }, ref: run(30, -8, 3, 1),
    players: [
      run(-46, 0, 0, 0, { facing: 0 }), run(4, -10, 5, 0), run(10, 13, 6, -1), run(39, 2, 6, 1), run(42, -7, 5, 3),
      run(51, 5, 0, 5, { facing: Math.PI, slide: true }), run(35, 10.5, 0, 0, { facing: 2.4, down: true }), run(45, -3, 4, 3), run(27, 6, 7, -2), run(28, -8, 6, 2),
    ],
  },
  /** Goal celebration in front of the net. */
  goal: {
    phase: 3, me: 3, zoom: 17, ball: { x: 55.4, z: 2, y: 0, vx: 0, vz: 0 }, ref: run(39, -14, 0, 0, { facing: 0.6 }),
    players: [
      run(-46, 0, 0, 0, { facing: 0 }), run(38, -5, 6, 3, { emote: 3 }), run(37, 6, 6, -2, { emote: 3 }), run(45, 0, 0, 0, { facing: 2.3, emote: 3 }), run(42.4, -2.6, 0, 0, { facing: 0.9, emote: 3 }),
      run(52, -3, 0, 0, { facing: Math.PI, down: true }), run(48, 7, 0, 0, { facing: 2.6 }), run(46, -9, 0, 0, { facing: 1.6 }), run(36, 11, 0, 0, { facing: -0.6 }), run(33, -9, 0, 0, { facing: 0.6 }),
    ],
  },
  /** Close look at characters while they stand and jog. */
  close: {
    phase: 2, me: 2, zoom: 30, ball: { x: 2.2, z: 1.4, y: 0, vx: 0, vz: 0 }, ref: run(-12, -13, 0, 0, { facing: 0.8 }),
    players: [
      run(-3.5, 4.5, 0, 0, { facing: 0.9 }), run(-5.5, -0.5, 0, 0, { facing: 0.7 }), run(0, 0.5, 0, 0, { facing: 0.6 }), run(-1, -5.4, 5, 3), run(5, 5.6, -4, 1),
      run(4, -6.5, 0, 0, { facing: 1.6 }), run(4.4, -1.6, 0, 0, { facing: 1.3 }), run(8, 1.8, 0, 0, { facing: 1.8 }), run(9, -3.4, -5, 3), run(0.2, 7.6, 3, -3),
    ],
  },
  /** Both sides lined up for the first whistle. */
  kickoff: {
    phase: 1, me: 3, ball: { x: 0, z: 0, y: 0, vx: 0, vz: 0 }, ref: run(-6, -7, 0, 0, { facing: 0.8 }),
    players: [
      run(-49, 0, 0, 0, { facing: 0 }), run(-24, -12, 0, 0), run(-24, 13, 0, 0), run(-2.4, 1.2, 0, 0), run(-9, -8, 0, 0),
      run(49, 0, 0, 0, { facing: Math.PI }), run(24, 12, 0, 0, { facing: Math.PI }), run(24, -12, 0, 0, { facing: Math.PI }), run(9, 4, 0, 0, { facing: Math.PI }), run(10, -7, 0, 0, { facing: Math.PI }),
    ],
  },
  /** The whistle for the break. */
  half: {
    phase: 4, me: 3, score: [2, 1], goals: [0, 0, 0, 1, 1, 0, 0, 0, 1, 0], ball: { x: 6, z: 3, y: 0, vx: 0, vz: 0 }, ref: run(-4, -7, 0, 0, { facing: 0.8 }),
    players: [
      run(-49, 0, 0, 0, { facing: 0 }), run(-20, -12, 0, 0), run(-18, 13, 0, 0), run(4, 3.4, 0, 0), run(14, -9, 0, 0),
      run(49, 0, 0, 0, { facing: Math.PI }), run(24, 9, 0, 0, { facing: 3 }), run(22, -7, 0, 0, { facing: 3 }), run(9, 0, 0, 0, { facing: 2.6 }), run(1, 8, 0, 0, { facing: -1 }),
    ],
  },
  /** The winners with their trophy. */
  full: {
    phase: 5, me: 3, score: [3, 1], goals: [0, 0, 0, 2, 1, 0, 0, 0, 1, 0], ball: { x: 20, z: 3, y: 0, vx: 0, vz: 0 }, ref: run(-4, -7, 0, 0, { facing: 0.8 }),
    players: [
      run(-49, 0, 0, 0, { facing: 0 }), run(-20, -12, 0, 0), run(-18, 13, 0, 0), run(4, 3.4, 0, 0), run(14, -9, 0, 0),
      run(49, 0, 0, 0, { facing: Math.PI }), run(24, 9, 0, 0, { facing: 3 }), run(22, -7, 0, 0, { facing: 3 }), run(9, 0, 0, 0, { facing: 2.6 }), run(1, 8, 0, 0, { facing: -1 }),
    ],
  },
  /** Whole stadium. */
  wide: {
    phase: 2, me: 3, zoom: 6, ball: { x: 0, z: 0, y: 0, vx: 0, vz: 0 }, ref: run(-14, -14, 0, 0, { facing: 0.8 }),
    players: [
      run(-46, 0, 0, 0, { facing: 0 }), run(-22, -14, 5, 1), run(-22, 14, 5, -1), run(-4, 2, 6, 0), run(-6, -8, 6, 0),
      run(46, 0, 0, 0, { facing: Math.PI }), run(22, 14, -5, 0), run(22, -14, -5, 0), run(8, 4, -6, 0), run(8, -9, -6, 0),
    ],
  },
} satisfies Record<string, Moment>;
export type MomentName = keyof typeof MOMENTS;

/** `cast` shifts every id, and with it who celebrates, runs and stands in which way. `people` are the movers other humans control. */
export function rosterFor(moment: Moment, cast = 0, people: readonly number[] = []): PlayerMeta[] {
  const half = moment.players.length / 2;
  return moment.players.map((mover, index) => ({
    id: 500 + cast + index, team: index < half ? 0 : 1, slot: index % half, name: index === moment.me ? 'Player One' : people.includes(index) ? `Guest ${index + 1}` : `CPU ${index % half + 1}`, ready: true, goals: moment.goals?.[index] ?? 0,
    chat: false, emote: mover.emote ?? 0, isMe: index === moment.me, isBot: index !== moment.me && !people.includes(index),
    downedUntilMs: mover.down ? Number.MAX_SAFE_INTEGER : 0, slideUntilMs: mover.slide ? Number.MAX_SAFE_INTEGER : 0, yellow: 0, red: false,
  }));
}
