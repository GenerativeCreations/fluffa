// Practice and Scrimmage: what there is to learn, in teaching order, and what to press for it.
import { controlLabel, type Device } from "./controlLabels";

export const PRACTICE = 0, SCRIMMAGE = 1;
export type TrainingMode = typeof PRACTICE | typeof SCRIMMAGE;

/** One person's solo match. `done` has a bit per lesson, set by the server from what the athlete really did. */
export interface Training { matchId: string; owner: string; mode: TrainingMode; done: number }

export type LessonId = "move" | "sprint" | "pass" | "kick" | "super" | "spin" | "lift" | "through" | "lob" | "dash" | "switch" | "slide" | "foul";
export interface Lesson { id: LessonId; name: string; how: string; /** Nothing happens without the ball. */ ball?: boolean }

/** The position in this list is the bit number in server/src/training.rs. */
export const LESSONS: readonly Lesson[] = [
  { id: "move", name: "Move", how: "Run around and get a feel for it." },
  { id: "sprint", name: "Sprint", how: "Hold it while you run. It uses up the energy bar on your name card." },
  { id: "pass", name: "Pass", how: "Face a team-mate and pass. You take over whoever gets it.", ball: true },
  { id: "kick", name: "Shoot", how: "Run at their goal and shoot.", ball: true },
  { id: "super", name: "Super shot", how: "Hold the kick until the bar is nearly full, then let go.", ball: true },
  { id: "spin", name: "Spin", how: "Add it while you hold a kick, and the shot bends.", ball: true },
  { id: "lift", name: "Lift", how: "Add it while you hold a kick, and the shot rises.", ball: true },
  { id: "through", name: "Through ball", how: "Send it ahead of a team-mate for them to run onto.", ball: true },
  { id: "lob", name: "Lob", how: "Chip it over everybody's heads.", ball: true },
  { id: "dash", name: "Dash", how: "A burst of speed. With the ball, you knock it ahead and chase." },
  { id: "switch", name: "Switch player", how: "Jump to the team-mate nearest the ball." },
  { id: "slide", name: "Slide", how: "Slide in to win the ball from an opponent." },
  { id: "foul", name: "Foul", how: "Get close to an opponent, hold, and let go to shove them. In a real match the referee may be looking." },
];
export const ALL_LESSONS = 2 ** LESSONS.length - 1;

export const learned = (done: number, at: number) => (done & (1 << at)) !== 0;
export const countLearned = (done: number) => LESSONS.filter((_, at) => learned(done, at)).length;
/** The first lesson still to do, or -1 once there are none. */
export const nextLesson = (done: number) => LESSONS.findIndex((_, at) => !learned(done, at));

/** What to press, with the keys and buttons as the person has set them. Spin and lift are a kick with something added. */
export function lessonKeys(lesson: LessonId, device: Device): string[] {
  const keys = controlLabel(lesson === "super" ? "kick" : lesson, device);
  if (lesson === "move") return device === "keyboard" ? keys.split(" ") : [keys];
  if (lesson === "slide" && device === "gamepad") return [`${keys} off the ball`];
  const held = lesson === "super" || lesson === "foul" || lesson === "spin" || lesson === "lift" || (lesson === "sprint" && device === "touch");
  return (held ? `Hold ${keys}` : keys).split(" + ");
}

const MODE = "mode";
/** `/play?mode=practice` or `/play?mode=scrimmage`. An invitation to a match always wins over it. */
export function trainingFromSearch(search: string): TrainingMode | null {
  const query = new URLSearchParams(search), mode = query.get(MODE);
  if (query.has("match")) return null;
  return mode === "practice" ? PRACTICE : mode === "scrimmage" ? SCRIMMAGE : null;
}
export function withoutTraining(href: string): string {
  const url = new URL(href);
  url.searchParams.delete(MODE);
  return url.toString();
}
