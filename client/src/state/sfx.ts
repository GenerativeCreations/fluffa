// Sounds for things the server announces. Everything seen on the pitch (kicks, saves, bounces,
// the net, the crowd) is heard through scene/match/MatchSound, in step with the picture.
import { boom, charge, fanfare, swing, tackle, whistle } from "./sound/effects";
import { play, swell, unlockSound } from "./sound/engine";

export const resumeAudio = unlockSound;
/** Your own leg answers the button at once; the ball is heard when the boot arrives. */
export const sfxKick = () => play(swing);
export const sfxSuper = () => play(charge);
export const sfxKaboom = () => play(boom);
export const sfxTackle = () => play(tackle, { near: .7 });
export const sfxHattrick = () => play(fanfare);
export const sfxFoul = () => { play(cue => whistle(cue, [.32]), { near: .8 }); swell("groan", .5); };
export const sfxRestart = () => play(cue => whistle(cue, [.13]), { near: .5, level: .7 });
export const sfxNearMiss = () => swell("groan", .9);
