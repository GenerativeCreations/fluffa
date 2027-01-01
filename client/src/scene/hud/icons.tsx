import type { ReactNode } from "react";

const INK = "#141b2b";
const face = <><circle cx="8.6" cy="11" r="1.35" fill={INK} stroke="none" /><circle cx="15.4" cy="11" r="1.35" fill={INK} stroke="none" /></>;

/** Fluffa's own icon set: chunky fills with one ink outline, drawn on a 24 unit grid. */
const ICONS = {
  paw: <g fill="#ffd93b"><path d="M12 11.2c3.2 0 6 3 6 6 0 2-1.4 3.2-3.2 3.2-1.2 0-1.8-.5-2.8-.5s-1.6.5-2.8.5C7.4 20.4 6 19.2 6 17.2c0-3 2.8-6 6-6Z" /><ellipse cx="4.7" cy="11.2" rx="1.9" ry="2.5" transform="rotate(-24 4.7 11.2)" /><ellipse cx="9.1" cy="6.4" rx="2" ry="2.8" transform="rotate(-8 9.1 6.4)" /><ellipse cx="14.9" cy="6.4" rx="2" ry="2.8" transform="rotate(8 14.9 6.4)" /><ellipse cx="19.3" cy="11.2" rx="1.9" ry="2.5" transform="rotate(24 19.3 11.2)" /></g>,
  ball: <><circle cx="12" cy="12" r="9" fill="#fff" /><path d="M12 7.8 16 10.7 14.5 15.4H9.5L8 10.7Z" fill="#1c2c54" /><path d="M12 7.8V3M16 10.7l4.6-1.5M14.5 15.4l2.9 3.9M9.5 15.4l-2.9 3.9M8 10.7 3.4 9.2" fill="none" /></>,
  boot: <><path d="M4 5.5h6.5v4.2l7.2 2.6c2 .7 3.3 2 3.3 4.2H4Z" fill="#ff7a30" /><path d="M4 16.5h17v2H4Z" fill="#fff" /><path d="M11.5 10.2l-1.3 2M14.2 11.2l-1.3 2" fill="none" stroke="#fff" /></>,
  impact: <><path d="m12 2 2.3 5.2 5.6-1.7-2.4 5.2L22 13.5l-5.2 1.2.4 5.7-4.5-3.3L8.4 21l-.2-5.7L2.5 14.4l4.2-3.6L3.9 5.9l5.7 1Z" fill="#ff5a3c" /><path d="m12 8 1.2 2.7 2.8.3-2.1 1.9.6 2.8-2.5-1.4-2.5 1.4.6-2.8L8 11l2.8-.3Z" fill="#ffd93b" stroke="none" /></>,
  bomb: <><circle cx="10.5" cy="14" r="7" fill="#3a4a6e" /><path d="M14.5 7.5 17 5" fill="none" /><path d="m18.5 1.5.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7Z" fill="#ffd93b" strokeWidth="1" /><path d="M6.8 12.2c.4-1.6 1.5-2.6 3-2.9" fill="none" stroke="#fff" /></>,
  star: <path d="m12 2.5 2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.3l-5.9 3.2 1.2-6.5L2.5 9.4l6.6-.9Z" fill="#ffd93b" />,
  glove: <path d="M6.5 21v-4.5L4 12.5c-.8-1.5 1-2.7 2.1-1.5l1.4 1.5V5.2c0-1.7 2.3-1.7 2.3 0V3.9c0-1.7 2.4-1.7 2.4 0v1c0-1.6 2.4-1.6 2.4 0v1.6c0-1.5 2.3-1.5 2.3 0V15c0 1.3-.5 2.2-1.2 3.2V21Z" fill="#4fd0e8" />,
  flag: <><path d="M6 21V3" fill="none" strokeWidth="2.4" /><path d="M6 3.5h12.5l-3.3 4 3.3 4H6Z" fill="#ff5a3c" /></>,
  post: <><path d="M3.5 20V5h17v15" fill="none" stroke={INK} strokeWidth="4.4" /><path d="M3.5 20V5h17v15" fill="none" stroke="#fff" strokeWidth="2" /><path d="M8 7.5V18M12 7.5V18M16 7.5V18M6 10.5h12M6 14.5h12" fill="none" strokeWidth="1" stroke="#aeb9cc" /></>,
  wind: <path d="M3 9h11a3 3 0 1 0-3-3M3 13h15a3 3 0 1 1-3 3M3 17h7" fill="none" stroke="#8fd3ff" strokeWidth="2.2" />,
  yellow: <rect x="6.5" y="3" width="11" height="17" rx="2" fill="#ffd21f" transform="rotate(9 12 12)" />,
  red: <rect x="6.5" y="3" width="11" height="17" rx="2" fill="#f0332c" transform="rotate(9 12 12)" />,
  thumb: <><path d="M9 10.5 12.3 3c2 0 3 1.5 2.6 3.5l-.6 3H19c1.5 0 2.4 1.2 2 2.7l-1.5 6.3c-.3 1.2-1.2 2-2.5 2H9Z" fill="#ffd93b" /><path d="M3.5 10.5H9v10H3.5Z" fill="#4d8dff" /></>,
  party: <><path d="M4 21 8.5 8.5l7 7Z" fill="#ffd93b" /><path d="m6.3 14.8 3 3M7.6 11.2l5.3 5.3" stroke="#ff4f8b" strokeWidth="1.7" fill="none" /><path d="M13 8c0-2.5 1-3.5 3-4M16.5 11c2-1.2 3.5-1 4.5 0" fill="none" stroke="#35c46a" strokeWidth="2" /><circle cx="19.5" cy="6.5" r="1.5" fill="#4d8dff" strokeWidth="1" /><circle cx="10" cy="4.5" r="1.4" fill="#ff5a3c" strokeWidth="1" /><circle cx="19.5" cy="15.5" r="1.3" fill="#ff4f8b" strokeWidth="1" /></>,
  angry: <><path d="M4.5 8 4 3l5 2.2a10 10 0 0 1 6 0L20 3l-.5 5c2 3 2.2 6.6.2 9.3-3.5 4.7-11.9 4.7-15.4 0C2.3 14.6 2.5 11 4.5 8Z" fill="#ff5a3c" /><path d="m6.5 8.3 4 1.9M17.5 8.3l-4 1.9" fill="none" strokeWidth="1.9" /><circle cx="8.8" cy="12" r="1.3" fill={INK} stroke="none" /><circle cx="15.2" cy="12" r="1.3" fill={INK} stroke="none" /><path d="M9 17c1.5-1.7 4.5-1.7 6 0" fill="none" strokeWidth="1.9" /></>,
  flame: <><path d="M12 2c1 3.5 6.5 6 6.5 12a6.5 6.5 0 0 1-13 0c0-3 1.5-4.5 2.5-6 .5 1.5 1 2 2 2.5C10 7.5 10.5 4.5 12 2Z" fill="#ff6a2b" /><path d="M12.2 11.5c.6 2 2.8 2.8 2.8 5.2a3 3 0 0 1-6 0c0-2.2 2.3-2.9 3.2-5.2Z" fill="#ffd93b" stroke="none" /></>,
  happy: <><circle cx="12" cy="12.5" r="8.5" fill="#ffd93b" />{face}<path d="M8 14.5c1.5 3.5 6.5 3.5 8 0Z" fill="#fff" /></>,
  crown: <path d="M3.5 7.5 8 11.5 12 5l4 6.5 4.5-4L19 18.5H5Z" fill="#ffd93b" />,
  trophy: <><path d="M6.5 5H3.5c0 4 1.5 6 4 6.3M17.5 5h3c0 4-1.5 6-4 6.3" fill="none" strokeWidth="2" /><path d="M6.5 3h11v5.5a5.5 5.5 0 0 1-11 0Z" fill="#ffd93b" /><path d="M10.5 14h3v3.5h-3Z" fill="#e8b41c" /><path d="M7.5 17.5h9V21h-9Z" fill="#4d8dff" /></>,
  person: <><path d="M3.5 21c0-5 3.5-7.5 8.5-7.5s8.5 2.5 8.5 7.5Z" fill="#fff" /><circle cx="12" cy="7.5" r="4.8" fill="#fff" /></>,
  chat: <><path d="M3 5.5h18v11.5H12l-5 4v-4H3Z" fill="#fff" /><circle cx="8" cy="11.3" r="1.3" fill={INK} stroke="none" /><circle cx="12" cy="11.3" r="1.3" fill={INK} stroke="none" /><circle cx="16" cy="11.3" r="1.3" fill={INK} stroke="none" /></>,
  eye: <><path d="M2 12c4.5-7.5 15.5-7.5 20 0-4.5 7.5-15.5 7.5-20 0Z" fill="#fff" /><circle cx="12" cy="12" r="3.6" fill="#4d8dff" /><circle cx="12" cy="12" r="1.4" fill={INK} stroke="none" /></>,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof ICONS;

/** Decorative by default; the surrounding control carries the accessible name. */
export function Icon({ name, size = 20, className }: { name: IconName; size?: number; className?: string }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" className={`shrink-0 ${className ?? ""}`} stroke={INK} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round">{ICONS[name]}</svg>;
}

/** Emote ids sent to the server, 1 to 5. */
export const EMOTE_ICONS: readonly (IconName | null)[] = [null, "thumb", "ball", "party", "angry", "flame"];
