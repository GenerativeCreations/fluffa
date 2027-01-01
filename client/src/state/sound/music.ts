/** The game's own music, made in the browser: original loops for plucked strings, bass and hand percussion. */
import { noiseBuffer } from "./effects";

const RATE = 32000, BPM = 116, STEP = 60 / BPM / 4, BARS = 8;
const midi = (note: number) => 440 * 2 ** ((note - 69) / 12);
/** Root, third, fifth and sixth of each bar, as MIDI notes around middle C. */
const CHORDS = [[60, 64, 67, 69], [57, 60, 64, 67], [65, 69, 72, 74], [67, 71, 74, 76], [60, 64, 67, 69], [64, 67, 71, 74], [65, 69, 72, 74], [67, 71, 74, 77]];
/** Sixteenth steps from the start of a bar, with notes; two bars answer the two before. */
const TUNE: [number, number][][] = [
  [[0, 79], [3, 76], [6, 79], [8, 81], [11, 79], [14, 76]], [[0, 76], [3, 72], [6, 74], [8, 76]],
  [[0, 77], [3, 74], [6, 77], [8, 81], [11, 79], [14, 77]], [[0, 74], [4, 79], [8, 83], [12, 79]],
  [[0, 79], [3, 76], [6, 79], [8, 84], [11, 81], [14, 79]], [[0, 79], [3, 76], [6, 74], [8, 71], [12, 74]],
  [[0, 77], [2, 79], [4, 81], [8, 84], [11, 81], [14, 77]], [[0, 79], [3, 77], [6, 74], [8, 72]],
];

type Pluck = (at: number, note: number, level: number, length: number, pan: number, bright: number) => void;
type Tap = (at: number, frequency: number, length: number, level: number, pan?: number) => void;

/** Mixes one loop of the given length. */
async function band(seconds: number, compose: (pluck: Pluck, tap: Tap) => void): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, Math.ceil((seconds + 1.5) * RATE), RATE);
  const pluck: Pluck = (at, note, level, length, pan, bright) => {
    const place = ctx.createStereoPanner(), gain = ctx.createGain();
    place.pan.value = pan;
    gain.gain.setValueAtTime(.0001, at); gain.gain.exponentialRampToValueAtTime(level, at + .005); gain.gain.exponentialRampToValueAtTime(.0001, at + length);
    gain.connect(place).connect(ctx.destination);
    // A struck bar: the fundamental plus a short, high knock.
    for (const [ratio, share, life] of [[1, 1, 1], [2, .28 * bright, .6], [3.98, .22 * bright, .22]]) {
      const osc = ctx.createOscillator(), partial = ctx.createGain();
      osc.type = ratio === 1 ? "triangle" : "sine"; osc.frequency.value = midi(note) * ratio;
      partial.gain.setValueAtTime(share, at); partial.gain.exponentialRampToValueAtTime(.0001, at + length * life);
      osc.connect(partial).connect(gain); osc.start(at); osc.stop(at + length + .02);
    }
  };
  const tap: Tap = (at, frequency, length, level, pan = 0) => {
    const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain(), place = ctx.createStereoPanner();
    source.buffer = noiseBuffer(ctx); filter.type = "bandpass"; filter.frequency.value = frequency; filter.Q.value = 1; place.pan.value = pan;
    gain.gain.setValueAtTime(level, at); gain.gain.exponentialRampToValueAtTime(.0001, at + length);
    source.connect(filter).connect(gain).connect(place).connect(ctx.destination); source.start(at, (at * 3.7) % 1.6); source.stop(at + length + .02);
  };
  compose(pluck, tap);
  const mixed = await ctx.startRendering(), length = Math.floor(seconds * RATE), loop = new AudioBuffer({ length, numberOfChannels: 2, sampleRate: RATE });
  // Notes still ringing at the end carry on over the first beat.
  for (let channel = 0; channel < 2; channel++) {
    const from = mixed.getChannelData(channel), to = loop.getChannelData(channel);
    for (let i = 0; i < length; i++) to[i] = from[i] + (from[length + i] ?? 0);
  }
  return loop;
}

/** Front page and lobby: bouncy and bright. */
export const menuTune = () => band(BARS * 16 * STEP, (pluck, tap) => {
  CHORDS.forEach((chord, bar) => {
    const at = bar * 16 * STEP;
    for (const [step, length] of [[0, .32], [6, .2], [8, .3], [14, .18]]) pluck(at + step * STEP, chord[0] - 24, .34, length, 0, .2);
    // Off-beat strums, low string first.
    for (const step of [2, 6, 10, 14]) chord.forEach((note, i) => pluck(at + step * STEP + i * .009, note, .07, .22, -.35, .8));
    for (const [step, note] of TUNE[bar]) pluck(at + step * STEP, note, .17, .5, .25, 1);
    for (let step = 0; step < 16; step += 2) tap(at + step * STEP, 6500, .04, step % 4 ? .07 : .035, .5);
    for (const step of [4, 12]) for (const late of [0, .011, .024]) tap(at + step * STEP + late, 1500, .09, .12, -.1);
  });
});

/** A minor, like the song the stands sing, and just as long, so the crowd sings along in time. */
const MATCH_CHORDS = [[57, 60, 64], [53, 57, 60], [55, 59, 62], [48, 52, 55], [57, 60, 64], [55, 59, 62], [53, 57, 60], [57, 60, 64]];
/** Short calls with room left for the match. */
const CALLS: [number, number][][] = [
  [[0, 76], [3, 72], [6, 74]], [[8, 72], [11, 69]], [[0, 74], [3, 71], [6, 74], [10, 76]], [],
  [[0, 76], [3, 79], [6, 76]], [[8, 74], [11, 71]], [[0, 72], [3, 74], [6, 76], [10, 72]], [[0, 69]],
];
export const MATCH_TUNE_SECONDS = 16;
const MATCH_STEP = MATCH_TUNE_SECONDS / BARS / 16;

/** During play: a quick hand-drum groove that stays under the kicks and the whistle. */
export const matchTune = () => band(MATCH_TUNE_SECONDS, (pluck, tap) => MATCH_CHORDS.forEach((chord, bar) => {
  const at = (step: number) => (bar * 16 + step) * MATCH_STEP, root = chord[0] - (chord[0] > 52 ? 24 : 12);
  for (const [step, up] of [[0, 0], [3, 0], [6, 7], [8, 0], [11, 0], [14, 7]]) pluck(at(step), root + up, .3, .24, 0, .25);
  for (const step of [2, 5, 10, 13]) chord.forEach((note, i) => pluck(at(step) + i * .006, note + 12, .05, .16, -.4, .7));
  for (const [step, note] of CALLS[bar]) pluck(at(step), note, .13, .42, .3, 1);
  for (let step = 0; step < 16; step++) tap(at(step), 7000, .03, step % 4 === 2 ? .07 : .03, .55);
  for (const [step, tone] of [[0, 190], [4, 260], [7, 190], [10, 260], [12, 190], [15, 300]]) tap(at(step), tone, .13, .3, -.15);
  for (const step of [4, 12]) for (const late of [0, .012]) tap(at(step) + late, 1500, .08, .08, .1);
}));
