import { chant, groan, murmur, roar } from "./crowd";
import type { Cue } from "./effects";
import { MATCH_TUNE_SECONDS, matchTune, menuTune } from "./music";

/**
 * One audio graph for the whole game. It exists only after a click or key press, because browsers keep
 * pages silent until then, and every call before that (or with sound off) quietly does nothing.
 */
interface Graph {
  ctx: AudioContext; master: GainNode; pitch: GainNode; crowd: GainNode; music: GainNode; matchMusic: GainNode;
  murmur: GainNode; chant: GainNode; swells: Partial<Record<Swell, AudioBuffer>>;
}
export type Swell = "roar" | "groan";
const KEY = "fluffa-sound", MUSIC_KEY = "fluffa-music";
let graph: Graph | null = null, muted: boolean | null = null, tuneless: boolean | null = null, scene: Mix = { menu: true, heat: 0, singing: false, quiet: 0 };
const listeners = new Set<() => void>();

/** What the stands and the jukebox should be doing right now. */
export interface Mix { menu: boolean; /** The ball is live. */ playing?: boolean; /** 0 midfield, 1 ball in front of goal. */ heat: number; singing: boolean; /** 0 to 1: how far the crowd holds its breath. */ quiet: number }

export function soundOn(): boolean {
  if (muted === null) {
    muted = false;
    try { muted = window.localStorage.getItem(KEY) === "off"; } catch {}
  }
  return !muted;
}
/** Music has its own switch, so the crowd and the kicks can stay on without it. */
export function musicOn(): boolean {
  if (tuneless === null) {
    tuneless = false;
    try { tuneless = window.localStorage.getItem(MUSIC_KEY) === "off"; } catch {}
  }
  return !tuneless;
}
export function toggleMusic() {
  tuneless = musicOn();
  try { window.localStorage.setItem(MUSIC_KEY, tuneless ? "off" : "on"); } catch {}
  // Asking for music with everything muted means wanting to hear it.
  if (!tuneless && !soundOn()) toggleSound(); else mixSound(scene);
  listeners.forEach(listener => listener());
}
export function subscribeSound(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
export function toggleSound() {
  muted = soundOn();
  try { window.localStorage.setItem(KEY, muted ? "off" : "on"); } catch {}
  if (!muted) unlockSound();
  graph?.master.gain.setTargetAtTime(muted ? 0 : 1, graph.ctx.currentTime, .05);
  listeners.forEach(listener => listener());
}

/** A small stadium around everything: 1.5 seconds of fading echo. */
function echo(ctx: AudioContext) {
  const buffer = ctx.createBuffer(2, Math.floor(ctx.sampleRate * 1.5), ctx.sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3.2;
  }
  const room = ctx.createConvolver();
  room.buffer = buffer;
  return room;
}

function build(): Graph | null {
  const Context = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Context) return null;
  const ctx = new Context(), node = (gain: number, to: AudioNode) => { const next = ctx.createGain(); next.gain.value = gain; next.connect(to); return next; };
  // Peaks are held down gently, so a roar over a kick never crackles.
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -12; limiter.ratio.value = 8; limiter.attack.value = .004; limiter.release.value = .2;
  limiter.connect(ctx.destination);
  const master = node(soundOn() ? 1 : 0, limiter), pitch = node(.85, master), crowd = node(.9, master), music = node(0, master), matchMusic = node(0, master);
  const room = echo(ctx);
  pitch.connect(node(.16, room)); room.connect(master);
  const next: Graph = { ctx, master, pitch, crowd, music, matchMusic, murmur: node(0, crowd), chant: node(0, crowd), swells: {} };
  const loop = async (make: () => Promise<AudioBuffer>, into: AudioNode, bar = 0) => {
    const source = ctx.createBufferSource();
    source.buffer = await make(); source.loop = true;
    // Loops that share a beat all start on it.
    source.connect(into); source.start(bar ? Math.ceil((ctx.currentTime + .05) / bar) * bar : 0);
  };
  // One after another: mixing the loops must not steal frames from the first kick-off.
  void (async () => {
    try {
      await loop(menuTune, music); await loop(murmur, next.murmur);
      next.swells.roar = await roar(); next.swells.groan = await groan();
      await loop(matchTune, next.matchMusic, MATCH_TUNE_SECONDS); await loop(chant, next.chant, MATCH_TUNE_SECONDS);
    } catch { /* A browser without offline mixing keeps its match sounds and loses only the loops. */ }
  })();
  return next;
}

/** Call from any click, tap or key press. */
export function unlockSound() {
  if (typeof window === "undefined" || !soundOn()) return;
  graph ??= build();
  if (graph?.ctx.state === "suspended") void graph.ctx.resume();
  if (graph) mixSound(scene);
}
/** Nobody wants a stadium in a background tab. */
export function hushSound(hidden: boolean) {
  if (!graph) return;
  if (hidden) void graph.ctx.suspend(); else if (soundOn()) void graph.ctx.resume();
}

const ready = () => graph && graph.ctx.state === "running" && soundOn() ? graph : null;

/** Plays one effect. `pan` runs -1 to 1 across the picture, `near` 1 at the camera to 0 far away. */
export function play(effect: (cue: Cue) => void, { pan = 0, near = 1, level = 1 }: { pan?: number; near?: number; level?: number } = {}) {
  const g = ready();
  if (!g) return;
  const place = g.ctx.createStereoPanner(), gain = g.ctx.createGain();
  place.pan.value = Math.min(1, Math.max(-1, pan)) * .7;
  gain.gain.value = level * (.25 + .75 * Math.min(1, Math.max(0, near)));
  gain.connect(place).connect(g.pitch);
  effect({ ctx: g.ctx, out: gain, at: g.ctx.currentTime + .005 });
  // Effects free themselves; only their shared output needs letting go.
  setTimeout(() => { gain.disconnect(); place.disconnect(); }, 4000);
}

export function swell(kind: Swell, level = 1) {
  const g = ready(), buffer = g?.swells[kind];
  if (!g || !buffer) return;
  const source = g.ctx.createBufferSource(), gain = g.ctx.createGain();
  source.buffer = buffer; source.playbackRate.value = .96 + Math.random() * .08; gain.gain.value = level;
  source.connect(gain).connect(g.crowd);
  source.onended = () => gain.disconnect();
  source.start();
}

export function mixSound(next: Mix) {
  scene = next;
  if (!graph) return;
  const now = graph.ctx.currentTime, set = (node: GainNode, value: number, seconds: number) => node.gain.setTargetAtTime(value, now, seconds);
  set(graph.music, next.menu && musicOn() ? 1.3 : 0, next.menu ? .8 : .5);
  set(graph.matchMusic, next.menu || !next.playing || !musicOn() ? 0 : 1.7 * (1 - next.heat * .4) * (1 - next.quiet * .7), .6);
  set(graph.murmur, next.menu ? 0 : (.5 + next.heat * .75) * (1 - next.quiet * .7), .35);
  set(graph.chant, next.menu || !next.singing ? 0 : .5 * (1 - next.heat * .45) * (1 - next.quiet), 1.1);
}
