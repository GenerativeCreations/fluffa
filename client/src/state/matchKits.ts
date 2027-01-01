import type { Kit } from "./countries";
import { keepCrest } from "./crestOwner";

const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
/** Perceived gap between two shirt colours, 0 (same) to roughly 760. */
export function colorGap(a: string, b: string) {
  const [r1, g1, b1] = rgb(a), [r2, g2, b2] = rgb(b), mean = (r1 + r2) / 2;
  return Math.sqrt((2 + mean / 256) * (r1 - r2) ** 2 + 4 * (g1 - g2) ** 2 + (2 + (255 - mean) / 256) * (b1 - b2) ** 2);
}
const CLASH = 210;
const TURF = "#4c9a3c";

/** The visitors' change strip: their own second colour if it works, otherwise plain white or navy. */
export function changeKit(kit: Kit, against: Kit): Kit {
  const clear = (color: string) => colorGap(color, against.jersey) >= CLASH && colorGap(color, TURF) >= 150;
  const jersey = [kit.accent, kit.shorts, "#f7f8fa", "#16233f"].find(clear) ?? "#f7f8fa";
  return keepCrest(kit, { jersey, shorts: jersey === kit.shorts ? kit.jersey : kit.shorts, sock: jersey, accent: kit.jersey });
}

/** A shade off the shirt itself: enough to keep a pattern visible, too little to read as a second colour. */
function tonal(hex: string) {
  const [r, g, b] = rgb(hex), to = r * .3 + g * .59 + b * .11 > 128 ? 0 : 255;
  return `#${[r, g, b].map(channel => Math.round(channel + (to - channel) * .16).toString(16).padStart(2, "0")).join("")}`;
}
/** Hoops and stripes in the opponents' shirt colour hide who is who, so that second colour gives way. */
function trimApart(kit: Kit, against: Kit): Kit {
  if (colorGap(kit.accent, against.jersey) >= CLASH) return kit;
  const accent = [kit.sock, kit.shorts].find(color => [kit.jersey, against.jersey, against.accent].every(other => colorGap(color, other) >= CLASH)) ?? tonal(kit.jersey);
  return keepCrest(kit, { ...kit, accent });
}

/** First-choice kits unless the shirts clash; then the visiting side changes. */
export function matchKits(kit0: Kit, kit1: Kit, host: number): [Kit, Kit] {
  const [shirt0, shirt1] = colorGap(kit0.jersey, kit1.jersey) >= CLASH ? [kit0, kit1]
    : host === 1 ? [changeKit(kit0, kit1), kit1] : [kit0, changeKit(kit1, kit0)];
  return [trimApart(shirt0, shirt1), trimApart(shirt1, shirt0)];
}

/** Match officials switch shirts too when a side plays in yellow. */
export function refereeKit(kits: readonly [Kit, Kit]): Kit {
  const jersey = ["#f6e04a", "#39d0ff", "#ff6fae", "#1b1f28"].find(color => kits.every(kit => colorGap(color, kit.jersey) >= CLASH)) ?? "#1b1f28";
  return { jersey, shorts: "#1b1f28", sock: "#1b1f28", accent: jersey === "#1b1f28" ? "#ffffff" : "#1b1f28" };
}

const KEEPERS = ["#ff8a1f", "#b45cf0", "#28d3c3", "#ff5fa8", "#c6f135", "#3d4658"];
/** Goalkeepers stand apart from both outfield shirts, the referee and each other. */
export function keeperKits(kits: readonly [Kit, Kit]): [Kit, Kit] {
  const taken = [kits[0].jersey, kits[1].jersey, refereeKit(kits).jersey, TURF];
  return kits.map((kit) => {
    const jersey = [...KEEPERS].sort((a, b) => Math.min(...taken.map(c => colorGap(b, c))) - Math.min(...taken.map(c => colorGap(a, c))))[0];
    taken.push(jersey);
    return keepCrest(kit, { jersey, shorts: "#1d2434", sock: jersey, accent: kit.accent });
  }) as [Kit, Kit];
}
