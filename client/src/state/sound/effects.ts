/**
 * Every match sound, made from oscillators and noise: no recordings, so nothing to license or download.
 * Each one is scheduled on whatever context it is given, live or offline.
 */
export interface Cue { ctx: BaseAudioContext; out: AudioNode; at: number }

const noises = new WeakMap<BaseAudioContext, AudioBuffer>();
/** Two seconds of white noise, shared by everything that hisses, slaps or rustles. */
export function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  let buffer = noises.get(ctx);
  if (!buffer) {
    buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    // A fixed seed: the same match always sounds the same, and tests can compare renders.
    let seed = 0x2f6e2b1;
    for (let i = 0; i < data.length; i++) { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; data[i] = seed / 2147483648; }
    noises.set(ctx, buffer);
  }
  return buffer;
}

function gainAt(cue: Cue, start: number, peak: number, attack: number, decay: number) {
  const gain = cue.ctx.createGain();
  gain.gain.setValueAtTime(.0001, start);
  gain.gain.exponentialRampToValueAtTime(Math.max(.0002, peak), start + attack);
  gain.gain.exponentialRampToValueAtTime(.0001, start + attack + decay);
  gain.connect(cue.out);
  return gain;
}
function thump(cue: Cue, from: number, to: number, seconds: number, peak: number, delay = 0, type: OscillatorType = "sine") {
  const at = cue.at + delay, osc = cue.ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(from, at);
  osc.frequency.exponentialRampToValueAtTime(to, at + seconds);
  osc.connect(gainAt(cue, at, peak, .003, seconds));
  osc.start(at); osc.stop(at + seconds + .05);
}
function hiss(cue: Cue, filter: BiquadFilterType, from: number, to: number, q: number, attack: number, decay: number, peak: number, delay = 0) {
  const at = cue.at + delay, source = cue.ctx.createBufferSource(), shape = cue.ctx.createBiquadFilter();
  source.buffer = noiseBuffer(cue.ctx);
  source.loop = true;
  shape.type = filter; shape.Q.value = q;
  shape.frequency.setValueAtTime(from, at);
  shape.frequency.exponentialRampToValueAtTime(to, at + attack + decay);
  source.connect(shape).connect(gainAt(cue, at, peak, attack, decay));
  source.start(at, (at * 7.31) % 1.5); source.stop(at + attack + decay + .05);
}

/** Boot on leather: a tap for a pass, a cannon for a shot hit with everything. */
export function kick(cue: Cue, power: number) {
  thump(cue, 210 + power * 60, 62 - power * 14, .09 + power * .1, .38 + power * .5);
  hiss(cue, "bandpass", 1900, 1100, .9, .002, .035 + power * .03, .28 + power * .4);
  if (power > .45) { thump(cue, 95, 38, .24, power * .55, .004); hiss(cue, "lowpass", 2600, 500, .5, .004, .16, power * .3); }
}
/** A leg or a wing swung hard, before anything is hit. */
export function swing(cue: Cue) { hiss(cue, "bandpass", 500, 1500, 1.4, .05, .09, .1); }
export function header(cue: Cue) { thump(cue, 330, 130, .08, .5); hiss(cue, "bandpass", 1200, 800, 1, .002, .03, .2); }
export function bounce(cue: Cue, strength: number) { thump(cue, 170, 85, .06, .12 + strength * .3); hiss(cue, "lowpass", 1400, 500, .5, .002, .04, .05 + strength * .1); }
/** Two gloves full of ball. */
export function save(cue: Cue, power: number) {
  hiss(cue, "bandpass", 850, 520, 1.1, .002, .07, .75 + power * .25);
  thump(cue, 180, 70, .13, .6 + power * .3);
  hiss(cue, "highpass", 3200, 2600, .4, .003, .05, .16);
}
export function net(cue: Cue) {
  hiss(cue, "bandpass", 3600, 1700, .7, .03, .42, .5);
  hiss(cue, "bandpass", 2400, 1200, 1.2, .05, .3, .3, .16);
  thump(cue, 120, 60, .16, .35);
}
export function tackle(cue: Cue) { hiss(cue, "bandpass", 1300, 380, .7, .03, .3, .5); thump(cue, 160, 60, .12, .5, .05); }
export function boom(cue: Cue) { thump(cue, 120, 28, .7, .95); hiss(cue, "lowpass", 1800, 120, .4, .005, .6, .7); }
export function charge(cue: Cue) { for (const [i, note] of [330, 495, 660].entries()) thump(cue, note, note * 1.5, .14, .16, i * .05, "triangle"); }
export function tick(cue: Cue, high = false) { thump(cue, high ? 1180 : 740, high ? 1170 : 735, high ? .3 : .11, .22, 0, "triangle"); }

/** A referee's pea whistle: two close pitches chopped by the rattling pea. `blasts` are lengths in seconds. */
export function whistle(cue: Cue, blasts: readonly number[]) {
  let at = cue.at;
  for (const seconds of blasts) {
    const body = cue.ctx.createGain(), rattle = cue.ctx.createOscillator(), depth = cue.ctx.createGain(), envelope = cue.ctx.createGain();
    body.gain.value = .62; depth.gain.value = .38;
    rattle.type = "triangle"; rattle.frequency.value = 41;
    rattle.connect(depth).connect(body.gain);
    envelope.gain.setValueAtTime(.0001, at);
    envelope.gain.exponentialRampToValueAtTime(.2, at + .015);
    envelope.gain.setValueAtTime(.2, at + Math.max(.02, seconds - .05));
    envelope.gain.exponentialRampToValueAtTime(.0001, at + seconds);
    body.connect(envelope).connect(cue.out);
    for (const pitch of [2290, 2415]) {
      const osc = cue.ctx.createOscillator();
      osc.frequency.setValueAtTime(pitch * .9, at);
      osc.frequency.exponentialRampToValueAtTime(pitch, at + .03);
      osc.connect(body); osc.start(at); osc.stop(at + seconds + .02);
    }
    rattle.start(at); rattle.stop(at + seconds + .02);
    at += seconds + .09;
  }
}

/** A creature's own voice: small ones squeak, big ones honk. `size` runs 0 to 1. */
export function voice(cue: Cue, size: number, mood: "cheer" | "ouch") {
  const pitch = 640 * Math.pow(.24, Math.min(1, Math.max(0, size)));
  const notes = mood === "cheer" ? [[0, .13, 1, 1.35], [.17, .42, 1.25, 1.75], [.62, .3, 1.5, 1.1]] : [[0, .16, 1.5, .8]];
  for (const [delay, seconds, from, to] of notes) {
    const at = cue.at + delay, osc = cue.ctx.createOscillator(), wobble = cue.ctx.createOscillator(), depth = cue.ctx.createGain();
    const envelope = gainAt(cue, at, .5, .03, seconds);
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(pitch * from, at);
    osc.frequency.exponentialRampToValueAtTime(pitch * to, at + seconds * .5);
    osc.frequency.exponentialRampToValueAtTime(pitch * to * .82, at + seconds);
    wobble.frequency.value = 17; depth.gain.value = pitch * .03;
    wobble.connect(depth).connect(osc.frequency);
    // Two formants opening from "ee" to "ah" make it a mouth and not a synthesiser.
    for (const [low, high, level] of [[420, 820, 1], [1500, 1250, .5]]) {
      const formant = cue.ctx.createBiquadFilter(), gain = cue.ctx.createGain();
      formant.type = "bandpass"; formant.Q.value = 5; gain.gain.value = level;
      formant.frequency.setValueAtTime(low * (1.25 - size * .4), at);
      formant.frequency.exponentialRampToValueAtTime(high * (1.25 - size * .4), at + seconds * .4);
      osc.connect(formant).connect(gain).connect(envelope);
    }
    osc.start(at); osc.stop(at + seconds + .1); wobble.start(at); wobble.stop(at + seconds + .1);
  }
}

/** Stadium brass for a goal: four rising calls and a held chord. */
export function fanfare(cue: Cue) {
  const notes: [number, number, number][] = [[0, 392, .13], [.15, 523.25, .13], [.3, 659.25, .13], [.45, 783.99, .7], [.45, 659.25, .7], [.45, 523.25, .7], [.45, 261.63, .7]];
  for (const [delay, pitch, seconds] of notes) for (const detune of [-7, 7]) {
    const at = cue.at + delay, osc = cue.ctx.createOscillator(), mellow = cue.ctx.createBiquadFilter();
    osc.type = "sawtooth"; osc.frequency.value = pitch; osc.detune.value = detune;
    mellow.type = "lowpass"; mellow.Q.value = .8;
    mellow.frequency.setValueAtTime(500, at);
    mellow.frequency.exponentialRampToValueAtTime(3000, at + .05);
    mellow.frequency.exponentialRampToValueAtTime(900, at + seconds);
    osc.connect(mellow).connect(gainAt(cue, at, .085, .02, seconds + .12));
    osc.start(at); osc.stop(at + seconds + .25);
  }
}
