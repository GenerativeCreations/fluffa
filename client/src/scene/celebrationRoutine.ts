/** Whole-body goal celebration for one athlete. Angles are in the rig's own axes, +X forward. */
export interface CelebrationRoutine {
  /** Height off the grass, in body units. */
  hop: number;
  /** 0 standing, 1 on both knees. */
  kneel: number;
  bank: number; turn: number;
  lean: number; twist: number; chin: number;
  outL: number; outR: number;
  swingL: number; swingR: number;
  elbowL: number; elbowR: number;
  /** Forearm swung sideways past the upper arm: up towards the ear when positive, in towards the hip when negative. */
  foldL: number; foldR: number;
  legL: number; legR: number; kneeL: number; kneeR: number;
  /** Landing squash, 0 to 1. */
  squash: number;
  /** Feet planted apart, each leg's outward angle. */
  stance: number;
  /** Somersault about the middle of the body: positive goes over backwards, -PI/2 lies flat on the belly. */
  flip: number;
  /** How far short of the spot the athlete still is, sliding in, in body units. */
  slide: number;
}
export const ROUTINES = ["jump", "aeroplane", "knee-slide", "fist-pump", "dance", "clap"] as const;
/** "lift" belongs to the champion with the trophy and is never drawn by lot. */
export type RoutineName = typeof ROUTINES[number] | typeof SOLOS[number] | "lift";
/** Party pieces nobody but the scorer performs. */
export const SOLOS = ["backflip", "listen", "flex", "belly-slide"] as const;
export const HERO: readonly RoutineName[] = ["backflip", "knee-slide", "flex", "fist-pump", "aeroplane", "listen", "jump"];
/** Wings and flippers have no fists to pump or elbows to flex, but they slide beautifully. */
export const HERO_WINGS: readonly RoutineName[] = ["belly-slide", "backflip", "aeroplane", "jump"];

export function createCelebrationRoutine(): CelebrationRoutine {
  return { hop: 0, kneel: 0, bank: 0, turn: 0, lean: 0, twist: 0, chin: 0, outL: 0, outR: 0, swingL: 0, swingR: 0, elbowL: 0, elbowR: 0, foldL: 0, foldR: 0, legL: 0, legR: 0, kneeL: 0, kneeR: 0, squash: 0, stance: 0, flip: 0, slide: 0 };
}

/** Neighbouring ids never share a routine, and a scorer always gets one of the big ones. */
export function routineFor(id: number, scorer: boolean, wideLimbs = false): RoutineName {
  const set = scorer ? wideLimbs ? HERO_WINGS : HERO : ROUTINES, index = Math.abs(Math.trunc(id)) || 0;
  return set[index % set.length];
}

const ease = (from: number, to: number, value: number) => { const x = Math.max(0, Math.min(1, (value - from) / (to - from))); return x * x * (3 - 2 * x); };

/** Deterministic and allocation-free; every field of `out` is overwritten. */
export function writeCelebrationRoutine(name: RoutineName, seconds: number, wideLimbs: boolean, out: CelebrationRoutine) {
  for (const key in out) out[key as keyof CelebrationRoutine] = 0;
  const top = wideLimbs ? 1.75 : 2.55, sin = Math.sin, t = seconds;
  switch (name) {
    case "jump": {
      // A real jump: crouch, spring with a tuck, land and squash.
      const cycle = (t * 1.25) % 1, air = cycle < .62 ? sin(cycle / .62 * Math.PI) : 0, crouch = cycle < .62 ? 0 : sin((cycle - .62) / .38 * Math.PI);
      out.hop = air * .98; out.squash = crouch;
      // One foot stays ahead of the other, so even the landing has a shape.
      out.legL = .3 + air * .5 + crouch * .3; out.legR = -.26 - air * .12 + crouch * .5;
      out.kneeL = -air * 1.35 - crouch * 1.05; out.kneeR = -air * 1.05 - crouch * 1.05;
      out.outL = top * (.84 + .16 * air) - crouch * .2; out.outR = top * (.76 + .24 * air) - crouch * .3; out.swingL = -.3; out.swingR = -.3; out.foldL = .1; out.foldR = .2;
      out.lean = .16 * air - crouch * .28; out.chin = .2 + .12 * air; out.twist = .22 * sin(t * 3.9);
      break;
    }
    case "aeroplane": {
      const sway = sin(t * 3), step = sin(t * 11);
      out.bank = sway * .42; out.turn = sway * .3; out.lean = -.2; out.chin = .28;
      out.outL = 1.62 + sway * .55; out.outR = 1.62 - sway * .55; out.elbowL = .3; out.elbowR = .3;
      out.hop = Math.abs(step) * .14;
      out.legL = step * .6; out.legR = -step * .6;
      out.kneeL = -.3 - Math.max(0, step) * .9; out.kneeR = -.3 - Math.max(0, -step) * .9;
      break;
    }
    case "knee-slide": {
      const shake = sin(t * 9);
      // Down on one knee, three quarters on, so the lens can tell a knee from a boot.
      out.kneel = 1; out.legL = 1.42; out.kneeL = -1.42; out.legR = -.12; out.kneeR = -1.4; out.stance = .14; out.turn = .22;
      out.lean = .2 + shake * .03; out.chin = .1; out.bank = .06; out.twist = -.12 + sin(t * 2.2) * .16;
      out.outL = 1.15 + shake * .1; out.outR = top * .88 - shake * .12; out.swingL = .2; out.swingR = -.2;
      out.foldL = .3; out.foldR = .15 - shake * .25;
      break;
    }
    case "fist-pump": {
      const pump = Math.max(0, sin(t * 6));
      out.hop = pump * .22; out.lean = -.1 + pump * .2; out.twist = -.3 + pump * .22; out.chin = pump * .16; out.turn = -.15;
      out.legL = .95 - pump * .2; out.kneeL = -1.35; out.legR = -.06; out.kneeR = -.22 + pump * .15;
      out.outL = .4; out.swingL = .7; out.elbowL = 1.3;
      out.outR = top * (.72 + pump * .28); out.swingR = -.25; out.foldR = .7 - pump * .6;
      break;
    }
    case "dance": {
      const beat = sin(t * 6.5), half = sin(t * 3.25);
      out.bank = beat * .13; out.twist = half * .4; out.hop = Math.abs(beat) * .16; out.lean = .05;
      out.legL = .22 + beat * .28; out.legR = .22 - beat * .28; out.kneeL = -.5 - beat * .35; out.kneeR = -.5 + beat * .35;
      out.outL = half > 0 ? top : .55; out.outR = half > 0 ? .55 : top;
      const blend = Math.min(1, Math.abs(half) * 3), middle = (top + .55) / 2;
      out.outL = middle + (out.outL - middle) * blend; out.outR = middle + (out.outR - middle) * blend;
      out.swingL = -.3 * blend; out.swingR = -.3 * blend; out.foldL = .25; out.foldR = .25; out.turn = half * .3;
      break;
    }
    case "backflip": {
      // Dip, over it goes, stick the landing, then hold the "ta-da" while the crowd catches up.
      const cycle = t % 3.1, dip = ease(0, .26, cycle) * (1 - ease(.26, .38, cycle)), turn = ease(.3, .98, cycle), air = Math.max(0, sin((cycle - .3) / .68 * Math.PI)) * (cycle > .3 && cycle < .98 ? 1 : 0);
      const land = ease(.94, 1.02, cycle) * (1 - ease(1.02, 1.3, cycle)), pride = ease(1.05, 1.35, cycle) * (1 - ease(2.85, 3.1, cycle));
      out.flip = turn < 1 ? turn * Math.PI * 2 : 0; out.hop = air * .98 + pride * Math.abs(sin(t * 7)) * .1; out.squash = Math.max(dip, land);
      out.legL = air * 1.2 + (dip + land) * .55 + pride * .16; out.legR = air * 1.05 + (dip + land) * .55 - pride * .1;
      out.kneeL = -air * 1.7 - (dip + land) * 1.1; out.kneeR = -air * 1.7 - (dip + land) * 1.1;
      out.outL = .35 + air * .5 + pride * (top * .92 - .35); out.outR = .35 + air * .5 + pride * (top * .8 - .35);
      out.swingL = air * .8 - dip * .9 - pride * .3; out.swingR = out.swingL;
      out.lean = -(dip + land) * .35 + pride * .16; out.chin = pride * .22; out.bank = pride * sin(t * 3) * .12; out.twist = pride * sin(t * 3) * .25; out.stance = pride * .24;
      break;
    }
    case "listen": {
      // A paw to one ear and then the other: is anybody out there?
      const cycle = t % 3.6, over = ease(1.55, 1.85, cycle) - ease(3.3, 3.6, cycle), side = 1 - over * 2, nod = sin(t * 5.2) * .05;
      const left = (side + 1) / 2, right = 1 - left;
      out.outL = .86 + left * .94; out.outR = .86 + right * .94;
      out.foldL = -1.35 + left * 2.3; out.foldR = -1.35 + right * 2.3; out.swingL = -left * .12; out.swingR = -right * .12;
      out.bank = -side * .2; out.twist = side * .3; out.turn = -side * .3; out.lean = -.12 + nod; out.chin = .1 + nod;
      out.hop = Math.max(0, 1 - Math.abs(side) * 1.2) * .3;
      out.legL = .1 + left * .22; out.legR = .1 + right * .22; out.kneeL = -.12 - left * .2; out.kneeR = -.12 - right * .2; out.stance = .17;
      break;
    }
    case "flex": {
      // Strongest plush in the building. The arms never quite agree.
      const pump = Math.max(0, sin(t * 4.4)), other = Math.max(0, -sin(t * 4.4)), side = sin(t * 2.2);
      out.outL = 1.62 + side * .3; out.outR = 1.62 - side * .3; out.foldL = 1.25 + pump * .35; out.foldR = 1.25 + other * .35;
      out.squash = (pump + other) * .22; out.bank = side * .2; out.twist = side * .4; out.lean = .12; out.chin = .12; out.stance = .24;
      out.legL = .34; out.legR = -.2; out.kneeL = -.5 - pump * .2; out.kneeR = -.12 - other * .2; out.turn = side * .25;
      break;
    }
    case "belly-slide": {
      // Down on the belly across the grass, a happy paddle, then up for the cheers and staying up: once is a slide, twice is falling over.
      const cycle = Math.min(t, 4.6), down = 1 - ease(1.15, 1.45, cycle), up = 1 - down, kick = sin(t * 13), hopping = Math.abs(sin(t * 6)) * up;
      out.flip = -1.32 * down; out.slide = down * 5.5 * (1 - ease(-.5, .85, cycle));
      out.turn = .95 * down; out.chin = 1.7 * down + .25 * up; out.lean = .28 * down + .12 * up; out.twist = kick * .06 * down;
      out.outL = 1.45 * down + top * up * .95; out.outR = 1.45 * down + top * up * .95; out.swingL = .25 * down - .2 * up + kick * .16 * down; out.swingR = .25 * down - .2 * up - kick * .16 * down;
      out.legL = -.2 * down + kick * .22 * down + .15 * up; out.legR = -.2 * down - kick * .22 * down - .12 * up; out.kneeL = -(.7 + kick * .5) * down - hopping * .4; out.kneeR = -(.7 - kick * .5) * down - hopping * .4;
      out.hop = hopping * .4; out.stance = .12 * up;
      break;
    }
    case "lift": {
      // One paw thrusts the trophy at the sky, the other pumps along.
      const beat = Math.max(0, sin(t * 4.6));
      out.hop = beat * .3; out.squash = Math.max(0, -sin(t * 4.6)) * .4; out.lean = .1; out.chin = .3; out.bank = -.05 + beat * .06; out.twist = .12;
      out.outR = Math.min(2.12, top + .1) + beat * .14; out.elbowR = .08;
      out.outL = 1.5 + beat * .75; out.elbowL = .75 - beat * .35;
      out.legL = .2 + beat * .25; out.legR = -.16; out.kneeL = -.2 - beat * .5; out.kneeR = -.12 - beat * .2;
      break;
    }
    case "clap": {
      const clap = sin(t * 8) * .5 + .5;
      out.outL = top + .42 - clap * .55; out.outR = out.outL; out.swingL = -.3; out.swingR = -.3;
      out.hop = (1 - clap) * .2; out.lean = .06; out.chin = .22; out.bank = sin(t * 4) * .1;
      out.kneeL = -.15 - clap * .35; out.kneeR = -.15 - clap * .35; out.legL = clap * .16; out.legR = clap * .16;
      break;
    }
  }
}
