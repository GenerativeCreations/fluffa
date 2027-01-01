/** Loops and swells for thousands of throats, mixed down once so playing them costs nothing. */
import { noiseBuffer } from "./effects";

const RATE = 24000;
type Random = () => number;
function seeded(seed: number): Random {
  return () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return (seed >>> 0) / 4294967296; };
}
/** Mouth shapes as formant pairs. */
const VOWELS = { ah: [760, 1220], oh: [470, 860], oo: [330, 700] } as const;

function choir(ctx: OfflineAudioContext, vowel: keyof typeof VOWELS, level: number, opensTo?: keyof typeof VOWELS, over = 1) {
  const input = ctx.createGain(), soft = ctx.createBiquadFilter();
  // Distance takes the buzz off thousands of voices.
  soft.type = "lowpass"; soft.frequency.value = 2300; soft.Q.value = .3; soft.connect(ctx.destination);
  VOWELS[vowel].forEach((frequency, i) => {
    const filter = ctx.createBiquadFilter(), gain = ctx.createGain();
    filter.type = "bandpass"; filter.Q.value = 3.2;
    filter.frequency.setValueAtTime(frequency, 0);
    if (opensTo) filter.frequency.linearRampToValueAtTime(VOWELS[opensTo][i], over);
    gain.gain.value = level * (i ? .55 : 1);
    input.connect(filter).connect(gain).connect(soft);
  });
  return input;
}
function hush(ctx: OfflineAudioContext, frequency: number, level: (gain: AudioParam) => void, seconds: number) {
  for (const side of [-1, 1]) {
    const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain(), pan = ctx.createStereoPanner();
    source.buffer = noiseBuffer(ctx); source.loop = true; source.playbackRate.value = side < 0 ? 1 : .93;
    filter.type = "bandpass"; filter.frequency.value = frequency; filter.Q.value = .55;
    pan.pan.value = side * .7;
    level(gain.gain);
    source.connect(filter).connect(gain).connect(pan).connect(ctx.destination);
    source.start(0, side < 0 ? 0 : .7); source.stop(seconds);
  }
}
/** Folds the tail over the start, so the loop has no seam. */
function seamless(buffer: AudioBuffer, seconds: number): AudioBuffer {
  const length = Math.floor(seconds * buffer.sampleRate), tail = buffer.length - length;
  const looped = new AudioBuffer({ length, numberOfChannels: buffer.numberOfChannels, sampleRate: buffer.sampleRate });
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const from = buffer.getChannelData(channel), to = looped.getChannelData(channel);
    for (let i = 0; i < length; i++) {
      const fade = i < tail ? i / tail : 1;
      to[i] = i < tail ? from[i] * Math.sqrt(fade) + from[length + i] * Math.sqrt(1 - fade) : from[i];
    }
  }
  return looped;
}
async function render(seconds: number, build: (ctx: OfflineAudioContext, random: Random) => void, seed: number) {
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * RATE), RATE);
  build(ctx, seeded(seed));
  return ctx.startRendering();
}
function throat(ctx: OfflineAudioContext, random: Random, into: AudioNode, pitch: number) {
  const osc = ctx.createOscillator(), gain = ctx.createGain(), pan = ctx.createStereoPanner();
  osc.type = "sawtooth"; osc.frequency.value = pitch; osc.detune.value = (random() - .5) * 50;
  pan.pan.value = random() * 1.8 - .9; gain.gain.value = 0;
  osc.connect(gain).connect(pan).connect(into);
  return { osc, gain };
}

/** Thousands of conversations at once, never a word of any of them. */
export async function murmur() {
  const seconds = 8, tail = 1.2;
  return seamless(await render(seconds + tail, (ctx, random) => {
    const into = [choir(ctx, "ah", .085), choir(ctx, "oh", .1), choir(ctx, "oo", .085)];
    for (let i = 0; i < 54; i++) {
      const { osc, gain } = throat(ctx, random, into[i % 3], 105 + random() ** 1.6 * 260);
      for (let t = random() * .4; t < seconds + tail;) {
        const word = .1 + random() * .28;
        gain.gain.setTargetAtTime(random() < .25 ? 0 : .3 + random() * .7, t, .03);
        osc.frequency.setTargetAtTime(osc.frequency.value * (.85 + random() * .35), t, .06);
        t += word;
      }
      osc.start(0); osc.stop(seconds + tail);
    }
    hush(ctx, 620, gain => { gain.value = .065; }, seconds + tail);
    hush(ctx, 1700, gain => { gain.value = .035; }, seconds + tail);
  }, 7), seconds);
}

/** A goal: a gasp of a start, everybody at once, then a long happy tail. */
export function roar() {
  return render(6.5, (ctx, random) => {
    const into = [choir(ctx, "oh", .1, "ah", .5), choir(ctx, "ah", .11)];
    for (let i = 0; i < 70; i++) {
      const start = .02 + random() ** 2 * .5, pitch = 170 + random() * 330, { osc, gain } = throat(ctx, random, into[i % 2], pitch);
      osc.frequency.setValueAtTime(pitch * .75, start);
      osc.frequency.linearRampToValueAtTime(pitch * (1.1 + random() * .3), start + .35);
      osc.frequency.linearRampToValueAtTime(pitch * .8, 6);
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(.6 + random() * .4, start + .16);
      gain.gain.setTargetAtTime(0, 1.6 + random() * 1.6, .8 + random() * .5);
      osc.start(start); osc.stop(6.5);
    }
    const swell = (peak: number) => (gain: AudioParam) => {
      gain.setValueAtTime(0, 0); gain.linearRampToValueAtTime(peak, .3); gain.setTargetAtTime(peak * .6, .8, .8); gain.setTargetAtTime(0, 3, .9);
    };
    hush(ctx, 900, swell(.5), 6.5); hush(ctx, 2400, swell(.2), 6.5);
  }, 19);
}

/** So close: one long falling "ohhh". */
export function groan() {
  return render(2.6, (ctx, random) => {
    const into = choir(ctx, "oh", .13, "oo", 1.8);
    for (let i = 0; i < 48; i++) {
      const start = .02 + random() * .16, pitch = 130 + random() * 190, { osc, gain } = throat(ctx, random, into, pitch);
      osc.frequency.setValueAtTime(pitch, start);
      osc.frequency.linearRampToValueAtTime(pitch * 1.22, start + .22);
      osc.frequency.exponentialRampToValueAtTime(pitch * .7, start + 1.8);
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(.8, start + .13);
      gain.gain.setTargetAtTime(0, .9 + random() * .3, .35);
      osc.start(start); osc.stop(2.6);
    }
    hush(ctx, 560, gain => { gain.setValueAtTime(0, 0); gain.linearRampToValueAtTime(.24, .2); gain.setTargetAtTime(0, .8, .4); }, 2.6);
  }, 31);
}

/** One home end singing: our own eight-bar tune on "oh", a bass drum and clapping. */
export async function chant() {
  const beat = .5, bars = 8, seconds = beat * 4 * bars;
  // Scale steps of A minor pentatonic with lengths in beats; -1 rests.
  const scale = [220, 261.63, 293.66, 329.63, 392];
  const tune: [number, number][] = [[0, 1], [0, 1], [2, 1.5], [1, .5], [0, 2], [-1, 2], [2, 1], [2, 1], [3, 1.5], [2, .5], [1, 2], [-1, 2],
    [3, 1], [3, 1], [4, 1.5], [3, .5], [2, 1], [1, 1], [2, 2], [0, 1], [1, 1], [2, .5], [1, 1.5], [0, 3], [-1, 1]];
  return seamless(await render(seconds + .4, (ctx, random) => {
    const into = choir(ctx, "oh", .11);
    for (let i = 0; i < 32; i++) {
      const octave = [.5, .5, 1, 1, 1, 2][i % 6], late = random() * .07, { osc, gain } = throat(ctx, random, into, scale[0] * octave);
      let at = 0;
      for (const [step, beats] of tune) {
        if (step >= 0) {
          osc.frequency.setTargetAtTime(scale[step] * octave, at + late, .025);
          gain.gain.setTargetAtTime(.75, at + late, .035);
        }
        gain.gain.setTargetAtTime(0, at + beats * beat * (step < 0 ? 0 : .8) + late, .05);
        at += beats * beat;
      }
      osc.start(0); osc.stop(seconds + .4);
    }
    const clap = (at: number, level: number) => {
      for (let hand = 0; hand < 12; hand++) {
        const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain(), pan = ctx.createStereoPanner(), start = Math.max(0, at + random() * .05);
        source.buffer = noiseBuffer(ctx); filter.type = "bandpass"; filter.frequency.value = 1000 + random() * 900; filter.Q.value = 1.6; pan.pan.value = random() * 1.8 - .9;
        gain.gain.setValueAtTime(level * (.5 + random() * .5), start); gain.gain.exponentialRampToValueAtTime(.0001, start + .06);
        source.connect(filter).connect(gain).connect(pan).connect(ctx.destination);
        source.start(start, random() * 1.5); source.stop(start + .08);
      }
    };
    const drum = (at: number, level: number) => {
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.frequency.setValueAtTime(110, at); osc.frequency.exponentialRampToValueAtTime(48, at + .16);
      gain.gain.setValueAtTime(level, at); gain.gain.exponentialRampToValueAtTime(.0001, at + .3);
      osc.connect(gain).connect(ctx.destination); osc.start(at); osc.stop(at + .32);
    };
    for (let bar = 0; bar < bars; bar++) {
      const at = bar * beat * 4;
      for (const step of [0, 1.5, 2]) drum(at + step * beat, .4);
      for (const step of bar % 2 ? [1, 2, 2.5, 3] : [1, 3]) clap(at + step * beat, .2);
    }
  }, 43), seconds);
}
