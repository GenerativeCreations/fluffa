import { getSeason, type Season } from "@/state/season";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { PitchGeometry } from "@/state/pitchGeometry";
import { FULL_NAME } from "@/state/brand";
import { BOWL, SQUARENESS } from "../stadium/geometry";
import { stadiumFit } from "../stadium/stadiumFit";

export interface LedLook { home: string; accent: string; name: string }
export const FONT_STACK = '"Arial Black", system-ui, sans-serif';
export const LED_HEIGHT = 1.5;
/** World length that one full texture loop of sponsors covers. */
const LOOP = 112;
const SETBACK = { side: 3.4, end: 5 };

function wall(from: [number, number], to: [number, number]) {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const angle = -Math.atan2(to[1] - from[1], to[0] - from[0]);
  const face = new THREE.PlaneGeometry(length, LED_HEIGHT);
  const uv = face.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * length / LOOP);
  const frame = new THREE.BoxGeometry(length + .2, LED_HEIGHT + .16, .3);
  frame.translate(0, 0, -.18);
  for (const part of [face, frame]) {
    part.rotateX(-.1);
    part.rotateY(angle);
    part.translate((from[0] + to[0]) / 2, LED_HEIGHT / 2 + .12, (from[1] + to[1]) / 2);
  }
  return { face, frame };
}

/** Four inward-facing walls, wound so their fronts look at the pitch. */
export function buildLedBoards(pitch: PitchGeometry) {
  const x = pitch.halfX + SETBACK.end, z = pitch.halfZ + SETBACK.side;
  // Stands curve in across the corners, so the boards turn with them in short chords. The gantry
  // side stays open: its boards would only show their backs across the bottom of the picture.
  const [fitX, , fitZ] = stadiumFit(pitch), a = BOWL.x * fitX - 2.5, b = BOWL.z * fitZ - 2.5;
  const across = (value: number, own: number, other: number) => value < own ? other * (1 - (value / own) ** SQUARENESS) ** (1 / SQUARENESS) : 0;
  const side = Math.min(x, across(z, b, a)), end = Math.min(z, across(x, a, b));
  const walls = [wall([-side, -z], [side, -z]), wall([x, -end], [x, end]), wall([-x, end], [-x, -end])];
  if (side < x) for (let i = 0; i < 4; i++) {
    const turn = (step: number): [number, number] => { const px = side + (x - side) * step / 4; return [px, i === 3 && step === 4 ? -end : -across(px, a, b)]; };
    const p = turn(i), q = turn(i + 1);
    walls.push(wall(p, q), wall([-q[0], q[1]], [-p[0], p[1]]));
  }
  const face = mergeGeometries(walls.map(item => item.face))!, frame = mergeGeometries(walls.map(item => item.frame))!;
  walls.forEach(item => { item.face.dispose(); item.frame.dispose(); });
  return { face, frame };
}

type Panel = { text: string; background: string; color: string; mark: "paw" | "berry" | "acorn" | "drop" | "leaf" | "star" };

/** Advertising sets the boards rotate through, eight panels each. */
export const LED_SETS = 3;
/** Invented forest businesses and tournament in-jokes; none refers to a real sponsor. */
export function ledPanels({ home, accent, name }: LedLook, season: Season | null = null): Panel[] {
  const nation: Panel = { text: name.toUpperCase(), background: home, color: contrast(home), mark: "star" };
  const away: Panel = { text: name.toUpperCase(), background: accent, color: contrast(accent), mark: "star" };
  const cup: Panel = { text: FULL_NAME.toUpperCase(), background: "#14213d", color: "#ffd23f", mark: "paw" };
  const panels: Panel[] = [
    cup, nation,
    { text: "BERRY FIZZ", background: "#d6246e", color: "#fff4fa", mark: "berry" },
    { text: "ACORN & SONS", background: "#7a4a1e", color: "#ffe9c4", mark: "acorn" },
    { text: "FAIR PLAY, SOFT PAWS", background: "#0e8f6e", color: "#eafff6", mark: "paw" },
    { text: "DEWDROP WATER", background: "#1479d6", color: "#eef8ff", mark: "drop" },
    away,
    { text: "MEADOW AIR", background: "#f2f5ec", color: "#2b7a3d", mark: "leaf" },

    cup,
    { text: "NAP TIME SAVINGS BANK", background: "#4b2f83", color: "#f4ecff", mark: "star" },
    { text: "VERY ADORABLE REPLAY", background: "#0f1a2c", color: "#7dffb0", mark: "paw" },
    nation,
    { text: "WHO'S A GOOD KEEPER?", background: "#ff7a1a", color: "#fff7ea", mark: "paw" },
    { text: "LEAF IT TO US MOVERS", background: "#2b7a3d", color: "#f1ffe9", mark: "leaf" },
    { text: "NO DIVING, EXCEPT OTTERS", background: "#0b6fa8", color: "#eaf8ff", mark: "drop" },
    { text: "BURY IT TODAY: ACORN & SONS", background: "#7a4a1e", color: "#ffe9c4", mark: "acorn" },

    { text: "OFFICIAL SNACK OF SNACKS", background: "#ffd23f", color: "#14213d", mark: "berry" },
    { text: "FUR REAL SHAMPOO", background: "#c22f6b", color: "#fff1f7", mark: "drop" },
    cup,
    { text: "PLEASE DO NOT CHEW THE BALL", background: "#c4282d", color: "#fff5ee", mark: "paw" },
    away,
    { text: "HIBERNATION HOLIDAYS", background: "#1c4f63", color: "#e8fbff", mark: "leaf" },
    { text: "BELLY RUBS AT HALF-TIME", background: "#0e8f6e", color: "#eafff6", mark: "paw" },
    { text: "WALKIES FOOTWEAR", background: "#f2f5ec", color: "#1b2b52", mark: "star" },
  ];
  // A holiday takes over one sponsor in each of the first two sets.
  season?.boards.forEach((board, index) => { panels[4 + index * 8] = { ...board, mark: "star" }; });
  return panels;
}

export function contrast(color: string) {
  const { r, g, b } = new THREE.Color(color);
  return r * .2126 + g * .7152 + b * .0722 > .32 ? "#14202c" : "#ffffff";
}

function drawMark(g: CanvasRenderingContext2D, mark: Panel["mark"], x: number, y: number, s: number) {
  const dot = (dx: number, dy: number, rx: number, ry = rx) => { g.beginPath(); g.ellipse(x + dx * s, y + dy * s, rx * s, ry * s, 0, 0, Math.PI * 2); g.fill(); };
  if (mark === "paw") { dot(0, .22, .3, .25); dot(-.34, -.1, .12, .16); dot(-.12, -.3, .12, .17); dot(.12, -.3, .12, .17); dot(.34, -.1, .12, .16); }
  else if (mark === "berry") { dot(-.2, .1, .24); dot(.2, .1, .24); dot(0, -.2, .24); }
  else if (mark === "acorn") { dot(0, .12, .24, .3); g.fillRect(x - .32 * s, y - .28 * s, .64 * s, .2 * s); g.fillRect(x - .04 * s, y - .44 * s, .08 * s, .18 * s); }
  else if (mark === "drop") { g.beginPath(); g.moveTo(x, y - .44 * s); g.quadraticCurveTo(x + .44 * s, y + .1 * s, x, y + .4 * s); g.quadraticCurveTo(x - .44 * s, y + .1 * s, x, y - .44 * s); g.fill(); }
  else if (mark === "leaf") { g.beginPath(); g.moveTo(x - .4 * s, y + .34 * s); g.quadraticCurveTo(x - .36 * s, y - .4 * s, x + .4 * s, y - .38 * s); g.quadraticCurveTo(x + .36 * s, y + .36 * s, x - .4 * s, y + .34 * s); g.fill(); }
  else { g.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = (i % 2 ? .18 : .42) * s; g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } g.fill(); }
}

export function ledTexture(look: LedLook) {
  if (typeof document === "undefined") return null;
  const panels = ledPanels(look, getSeason()), width = 512, height = 64, across = panels.length / LED_SETS;
  const canvas = document.createElement("canvas");
  canvas.width = width * across;
  canvas.height = height * LED_SETS;
  const g = canvas.getContext("2d");
  if (!g) return null;
  panels.forEach((panel, index) => {
    const x = index % across * width, y = Math.floor(index / across) * height;
    g.save();
    g.beginPath(); g.rect(x, y, width, height); g.clip();
    g.fillStyle = panel.background;
    g.fillRect(x, y, width, height);
    g.fillStyle = "rgba(255,255,255,.09)";
    g.beginPath(); g.moveTo(x + 330, y); g.lineTo(x + 400, y); g.lineTo(x + 350, y + height); g.lineTo(x + 280, y + height); g.fill();
    g.fillStyle = panel.color;
    g.textAlign = "left"; g.textBaseline = "middle";
    let size = 42;
    g.font = `italic 900 ${size}px ${FONT_STACK}`;
    while (g.measureText(panel.text).width > width - 104 && size > 20) { size -= 2; g.font = `italic 900 ${size}px ${FONT_STACK}`; }
    const left = x + (width - g.measureText(panel.text).width - 54) / 2;
    drawMark(g, panel.mark, left + 22, y + height / 2, 46);
    g.fillText(panel.text, left + 54, y + height / 2 + 3);
    g.restore();
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.y = 1 / LED_SETS;
  texture.offset.y = ledOffset(0);
  texture.anisotropy = 8;
  return texture;
}

const HOLD_SECONDS = 9, ROLL_SECONDS = .7;
/** Vertical texture offset at a moment: hold one advertising set, then roll up to the next. */
export function ledOffset(seconds: number) {
  const turn = Math.max(0, seconds) / HOLD_SECONDS, set = Math.floor(turn);
  const roll = Math.min(1, (turn - set) * HOLD_SECONDS / ROLL_SECONDS), eased = roll * roll * (3 - 2 * roll);
  const shown = set === 0 ? 0 : set - 1 + eased;
  // Canvas rows run downwards while texture rows run upwards.
  return ((LED_SETS - 1 - shown) / LED_SETS % 1 + 1) % 1;
}
