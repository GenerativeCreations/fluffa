import * as THREE from "three";

/**
 * Painted spectator busts. Red carries shirt tint, green carries fur tint and blue adds
 * neutral light, so one small texture dresses every nation's crowd. Rows are poses: watching, cheering,
 * holding a scarf overhead, punching the air and clapping.
 */
export const ATLAS = { columns: 8, rows: 5, width: 128, height: 160 } as const;
type Ears = "round" | "pointy" | "long" | "none" | "horn" | "tuft" | "side" | "crest";
const SPECIES: { ears: Ears; face: "muzzle" | "beak" | "flat" | "trunk" }[] = [
  { ears: "round", face: "muzzle" }, { ears: "pointy", face: "muzzle" }, { ears: "long", face: "flat" }, { ears: "none", face: "beak" },
  { ears: "horn", face: "muzzle" }, { ears: "tuft", face: "beak" }, { ears: "side", face: "trunk" }, { ears: "crest", face: "beak" },
];
const FUR = "rgb(0,225,0)", FUR_SHADE = "rgb(0,160,0)", INNER = "rgb(0,130,70)", LIGHT = "rgb(0,90,150)", INK = "rgb(0,12,14)", WHITE = "rgb(0,0,255)", SHIRT = "rgb(232,0,0)", SHIRT_SHADE = "rgb(165,0,0)";

function drawFan(g: CanvasRenderingContext2D, x: number, y: number, index: number, pose: number) {
  const cheering = pose > 0;
  const { ears, face } = SPECIES[index];
  const oval = (cx: number, cy: number, rx: number, ry: number, fill: string, turn = 0) => {
    g.fillStyle = fill; g.beginPath(); g.ellipse(x + cx, y + cy, rx, ry, turn, 0, Math.PI * 2); g.fill();
  };
  const poly = (points: number[], fill: string) => {
    g.fillStyle = fill; g.beginPath();
    for (let i = 0; i < points.length; i += 2) g.lineTo(x + points[i], y + points[i + 1]);
    g.fill();
  };
  // Short sleeve, bare furry forearm: one colour from hip to paw turns a cheering fan into a cup.
  const raised = (fromX: number, fromY: number, toX: number, toY: number) => {
    const cuffX = fromX + (toX - fromX) * .42, cuffY = fromY + (toY - fromY) * .42;
    g.lineCap = "round"; g.lineWidth = 15; g.strokeStyle = FUR_SHADE;
    g.beginPath(); g.moveTo(x + cuffX, y + cuffY); g.lineTo(x + toX, y + toY); g.stroke();
    g.lineCap = "butt"; g.lineWidth = 22; g.strokeStyle = SHIRT_SHADE;
    g.beginPath(); g.moveTo(x + fromX, y + fromY); g.lineTo(x + cuffX, y + cuffY); g.stroke();
  };
  // Arms sit behind the body when raised, in front when folded over a scarf.
  if (pose === 3) for (const [s, hx, hy] of [[1, 46, 34], [-1, 47, 112]]) {
    raised(64 + s * 30, 112, 64 + s * hx, hy + 12);
    if (s < 0) { oval(64 + s * hx, hy, 13, 14, FUR); continue; }
    // The giant foam paw no stadium can do without.
    oval(64 + s * hx, hy - 2, 17, 18, SHIRT); oval(64 + s * hx, hy + 3, 9, 8, WHITE);
    for (const toe of [-1, 0, 1]) { oval(64 + s * hx + toe * 11, hy - 19 + Math.abs(toe) * 4, 6.5, 8, SHIRT); oval(64 + s * hx + toe * 10, hy - 17 + Math.abs(toe) * 4, 3, 4, WHITE); }
  }
  if (pose === 1 || pose === 2) for (const s of [-1, 1]) {
    raised(64 + s * 30, 116, 64 + s * 50, 62);
    if (pose === 1) oval(64 + s * 52, 52, 12, 13, FUR);
  }
  const chest = g.createLinearGradient(x + 26, 0, x + 102, 0);
  chest.addColorStop(0, "rgb(214,0,0)"); chest.addColorStop(.35, "rgb(255,0,10)"); chest.addColorStop(1, "rgb(150,0,0)");
  g.fillStyle = chest; g.beginPath(); g.roundRect(x + 26, y + 92, 76, 80, 28); g.fill();
  if (pose === 4) {
    for (const s of [-1, 1]) { g.lineCap = "round"; g.lineWidth = 17; g.strokeStyle = SHIRT_SHADE; g.beginPath(); g.moveTo(x + 64 + s * 34, y + 118); g.lineTo(x + 64 + s * 20, y + 142); g.stroke(); }
    oval(58, 128, 11, 14, FUR, .3); oval(70, 128, 11, 14, FUR_SHADE, -.3);
  }
  if (!cheering) {
    for (const s of [-1, 1]) { oval(64 + s * 37, 126, 12, 25, SHIRT_SHADE, s * -.25); oval(64 + s * 30, 146, 10, 9, FUR); }
    poly([44, 98, 84, 98, 80, 112, 48, 112], WHITE);
  }
  for (const s of [-1, 1]) {
    if (ears === "round") { oval(64 + s * 30, 30, 15, 15, FUR); oval(64 + s * 30, 31, 8, 8, INNER); }
    if (ears === "pointy") { poly([64 + s * 12, 30, 64 + s * 32, 2, 64 + s * 41, 44], FUR); poly([64 + s * 20, 30, 64 + s * 31, 13, 64 + s * 36, 40], INNER); }
    if (ears === "long") { oval(64 + s * 17, 17, 10, 27, FUR, s * .16); oval(64 + s * 17, 18, 5, 19, INNER, s * .16); }
    if (ears === "horn") { oval(64 + s * 40, 42, 15, 8, FUR, s * .3); poly([64 + s * 14, 28, 64 + s * 34, 4, 64 + s * 28, 32], LIGHT); }
    if (ears === "side") { oval(64 + s * 42, 56, 21, 26, FUR_SHADE); oval(64 + s * 43, 57, 13, 18, INNER); }
    if (ears === "tuft") poly([64 + s * 14, 30, 64 + s * 36, 10, 64 + s * 34, 40], FUR_SHADE);
  }
  if (ears === "crest") for (const [dx, h] of [[-10, 14], [0, 4], [10, 12]]) oval(64 + dx, h + 12, 7, 15, FUR_SHADE, dx * .03);
  const ball = g.createRadialGradient(x + 52, y + 46, 6, x + 64, y + 62, 44);
  ball.addColorStop(0, "rgb(0,255,24)"); ball.addColorStop(.55, FUR); ball.addColorStop(1, "rgb(0,138,0)");
  g.fillStyle = ball; g.beginPath(); g.ellipse(x + 64, y + 62, 39, 37, 0, 0, Math.PI * 2); g.fill();
  oval(64, 84, 27, 12, FUR_SHADE);
  // Nobody stares straight ahead in step: heads turn towards the play by different amounts.
  g.save(); g.translate([-7, 5, 0, 8, -4, 7, 0, -8][index], [0, 2, -2, 1, 3, 0, 2, -1][index]);
  if (face === "muzzle") { oval(64, 74, 20, 14, LIGHT); oval(64, 66, 7, 5, INK); if (cheering) oval(64, 80, 9, 7, INK); }
  if (face === "flat") { oval(64, 74, 15, 11, LIGHT); oval(64, 69, 5, 4, INK); }
  if (face === "beak") { poly([50, 64, 78, 64, 64, 86], "rgb(120,40,20)"); poly([50, 64, 78, 64, 64, 72], "rgb(170,70,30)"); }
  if (face === "trunk") { g.lineCap = "round"; g.lineWidth = 15; g.strokeStyle = FUR_SHADE; g.beginPath(); g.moveTo(x + 64, y + 68); g.quadraticCurveTo(x + 62, y + 96, x + 76, y + 98); g.stroke(); }
  for (const s of [-1, 1]) {
    if (cheering) { g.lineWidth = 5; g.strokeStyle = INK; g.beginPath(); g.arc(x + 64 + s * 17, y + 57, 7, Math.PI, 0); g.stroke(); }
    else { oval(64 + s * 17, 55, 9, 11, INK); oval(64 + s * 17 - 2.5, 51, 3.4, 4, WHITE); }
  }
  g.restore();
  // Club colours painted on some cheeks.
  if (index % 3 === 1) for (const s of [-1, 1]) oval(64 + s * 28, 72, 7, 4.5, SHIRT, s * -.3);
  // A few dress up: too many hats hide the ears that make a stand of animals.
  const hat = pose !== 0 ? -1 : [0, -1, -1, -1, 1, -1, -1, 2][index];
  if (hat === 0) {
    g.fillStyle = SHIRT; g.beginPath(); g.ellipse(x + 64, y + 33, 35, 24, 0, Math.PI, 0); g.fill();
    g.fillStyle = WHITE; g.beginPath(); g.roundRect(x + 27, y + 27, 74, 10, 5); g.fill();
    oval(64, 9, 8, 8, WHITE);
  }
  if (hat === 1) {
    g.fillStyle = SHIRT; g.beginPath(); g.ellipse(x + 64, y + 36, 31, 22, 0, Math.PI, 0); g.fill();
    g.fillStyle = SHIRT_SHADE; g.beginPath(); g.ellipse(x + 70, y + 37, 36, 7, .06, 0, Math.PI * 2); g.fill();
    oval(64, 25, 8, 7, WHITE);
  }
  if (hat === 2) {
    poly([40, 36, 46, 10, 82, 10, 88, 36], SHIRT); poly([42, 28, 44, 20, 84, 20, 86, 28], WHITE);
    oval(64, 37, 40, 7, SHIRT_SHADE);
  }
  if (pose === 2) {
    g.save(); g.translate(x + 64, y + 34); g.rotate(-.05);
    for (let band = 0; band < 7; band++) { g.fillStyle = band % 2 ? WHITE : SHIRT; g.fillRect(-59 + band * 17, -13, 17, 23); }
    g.fillStyle = "rgba(0,0,0,.25)"; g.fillRect(-59, 5, 118, 5);
    g.restore();
    for (const s of [-1, 1]) oval(64 + s * 50, 37, 10, 11, FUR);
  }
}

export function spectatorAtlas() {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = ATLAS.columns * ATLAS.width;
  canvas.height = ATLAS.rows * ATLAS.height;
  const g = canvas.getContext("2d");
  if (!g) return null;
  for (let row = 0; row < ATLAS.rows; row++) for (let column = 0; column < ATLAS.columns; column++) {
    g.save();
    g.beginPath(); g.rect(column * ATLAS.width, row * ATLAS.height, ATLAS.width, ATLAS.height); g.clip();
    drawFan(g, column * ATLAS.width, row * ATLAS.height, column, row);
    g.restore();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.anisotropy = 4;
  return texture; // tint masks, so no colour-space conversion
}
