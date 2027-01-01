import { drawTifoPattern } from "./tifoPattern";
import type { BannerMotif } from "../../state/stadiums";

/** Simple canvas silhouettes, intentionally bold enough for a stadium-wide banner. */
export function drawBannerMotif(g: CanvasRenderingContext2D, motif: BannerMotif, home: string, accent: string) {
  const colors = motif.colors ?? [home, accent, "#f1dfab"];
  const base = colors[0] ?? home, ink = colors[1] ?? accent, third = colors[2] ?? "#f1dfab";
  g.save();
  g.fillStyle = base; g.fillRect(0, 0, 1024, 256);
  g.fillStyle = ink; g.strokeStyle = ink; g.lineWidth = 10;
  const polygon = (points: [number, number][]) => {
    g.beginPath(); points.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); g.fill();
  };
  const circle = (x: number, y: number, r: number) => { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); };
  const star = (x: number, y: number, radius: number) => polygon(Array.from({ length: 10 }, (_, i) => {
    const angle = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? radius * .42 : radius;
    return [x + Math.cos(angle) * r, y + Math.sin(angle) * r];
  }));
  switch (motif.kind) {
    case "tricolor":
      if (motif.orientation === "horizontal") { g.fillRect(0, 256 / 3, 1024, 256 / 3); g.fillStyle = third; g.fillRect(0, 512 / 3, 1024, 256 / 3); }
      else { g.fillRect(341, 0, 342, 256); g.fillStyle = third; g.fillRect(683, 0, 341, 256); }
      break;
    case "halves":
      g.fillRect(0, 128, 1024, 128);
      break;
    case "swiss-cross":
      g.fillRect(430, 69, 164, 56); g.fillRect(484, 16, 56, 162);
      break;
    case "fern":
      drawTifoPattern(g, "fern", base, ink);
      break;
    case "sun":
      circle(512, 98, 66);
      break;
    case "stars-stripes":
      for (let row = 0; row < 7; row++) g.fillRect(0, row * 38, 1024, 19);
      g.fillStyle = third; g.fillRect(0, 0, 330, 180); g.fillStyle = "#fff5de";
      for (let row = 0; row < 3; row++) for (let col = 0; col < 5; col++) star(38 + col * 62, 30 + row * 56, 16);
      break;
    case "papel-picado":
      for (let i = 0; i < 8; i++) {
        const x = i * 128;
        g.fillStyle = i % 2 ? ink : third;
        polygon([[x + 8, 5], [x + 120, 5], [x + 120, 125], [x + 95, 154], [x + 64, 128], [x + 33, 154], [x + 8, 125]]);
        g.fillStyle = base; polygon([[x + 64, 32], [x + 90, 65], [x + 64, 98], [x + 38, 65]]);
      }
      break;
    case "maple":
      polygon([[512, 10], [535, 57], [552, 42], [550, 85], [584, 65], [580, 91], [612, 90], [570, 132], [578, 152], [519, 142], [519, 181], [505, 181], [505, 142], [446, 152], [454, 132], [412, 90], [444, 91], [440, 65], [474, 85], [472, 42], [489, 57]]);
      break;
    case "rainbow":
      for (let i = 0; i < colors.length; i++) { g.fillStyle = colors[i]; g.fillRect(i * 1024 / colors.length, 0, 1024 / colors.length + 1, 256); }
      break;
    case "crescent":
      circle(470, 94, 72); g.fillStyle = base; circle(498, 78, 63); g.fillStyle = ink; star(596, 90, 44);
      break;
    case "star":
      star(512, 94, 88);
      break;
    case "dragon":
      polygon([[359, 160], [384, 107], [427, 91], [416, 36], [468, 71], [500, 14], [526, 74], [589, 71], [605, 39], [647, 35], [673, 57], [646, 76], [687, 99], [636, 102], [617, 130], [551, 133], [536, 176], [506, 176], [505, 138], [455, 128], [428, 172], [397, 172], [411, 132], [376, 144]]);
      g.fillStyle = third; circle(635, 57, 5);
      break;
    case "wheel":
      g.fillStyle = ink; g.fillRect(-64, 64, 1152, 64); g.fillStyle = third; g.fillRect(-64, 128, 1152, 128);
      g.strokeStyle = colors[3] ?? "#000080"; g.lineWidth = 7; g.beginPath(); g.arc(512, 96, 71, 0, Math.PI * 2); g.stroke();
      for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; g.beginPath(); g.moveTo(512, 96); g.lineTo(512 + Math.cos(a) * 68, 96 + Math.sin(a) * 68); g.stroke(); }
      break;
    case "cross":
      g.fillRect(0, 71, 1024, 52); g.fillRect(306, 0, 70, 256);
      if (motif.colors && motif.colors.length > 2) { g.fillStyle = third; g.fillRect(0, 85, 1024, 24); g.fillRect(326, 0, 30, 256); }
      break;
    case "diagonal":
      polygon([[0, 0], [170, 0], [1024, 166], [1024, 256], [854, 256], [0, 90]]);
      break;
    case "wings":
      for (const sign of [-1, 1]) {
        polygon([[512, 140], [512 + sign * 260, 28], [512 + sign * 232, 94], [512 + sign * 184, 88], [512 + sign * 159, 130], [512 + sign * 120, 117], [512 + sign * 85, 155]]);
      }
      polygon([[488, 73], [527, 64], [551, 87], [525, 91], [534, 154], [512, 177], [490, 154]]);
      break;
    case "pharaoh":
      polygon([[444, 53], [474, 20], [550, 20], [580, 53], [612, 173], [553, 158], [512, 176], [471, 158], [412, 173]]);
      g.fillStyle = third; polygon([[475, 58], [549, 58], [541, 137], [512, 158], [483, 137]]);
      g.strokeStyle = base; g.lineWidth = 6;
      for (const sign of [-1, 1]) for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(512 + sign * (66 + i * 5), 66 + i * 24); g.lineTo(512 + sign * (40 + i * 3), 66 + i * 24); g.stroke(); }
      break;
    case "elephant":
      circle(512, 76, 54); circle(446, 87, 43); circle(578, 87, 43);
      g.fillRect(493, 90, 38, 67); circle(523, 155, 29);
      g.fillStyle = base; circle(535, 144, 17); circle(491, 73, 6); circle(533, 73, 6);
      break;
    case "clap":
      for (const sign of [-1, 1]) {
        g.save(); g.translate(512 + sign * 37, 118); g.rotate(sign * .4);
        g.fillRect(-25, -25, 50, 70);
        for (let finger = 0; finger < 4; finger++) { g.fillRect(-25 + finger * 13, -75 + Math.abs(finger - 1.5) * 7, 11, 55); }
        g.restore();
      }
      for (const sign of [-1, 1]) { g.beginPath(); g.moveTo(512 + sign * 72, 38); g.lineTo(512 + sign * 100, 14); g.stroke(); }
      break;
    case "wave":
      for (let row = 0; row < 3; row++) {
        g.strokeStyle = colors[1 + row % Math.max(1, colors.length - 1)] ?? ink;
        g.beginPath(); g.moveTo(0, 35 + row * 54);
        for (let i = 0; i < 8; i++) g.quadraticCurveTo(i * 128 + 64, (i % 2 ? 65 : 5) + row * 54, (i + 1) * 128, 35 + row * 54);
        g.stroke();
      }
      break;
    default: throw new RangeError(`Unknown banner motif: ${motif.kind}`);
  }
  g.restore();
}
