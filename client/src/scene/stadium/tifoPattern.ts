import type { StadiumSpec } from "../../state/stadiums";

export type TifoPattern = NonNullable<StadiumSpec["crowd"]>["tifoPattern"];

/** A large, deliberately simple silhouette stays readable from the opposite stand. */
export function drawTifoPattern(g: CanvasRenderingContext2D, pattern: TifoPattern, home: string, accent: string) {
  g.fillStyle = home; g.fillRect(0, 0, 1024, 256);
  g.fillStyle = accent;
  switch (pattern) {
    case "stripes":
      for (let x = 0; x < 1024; x += 256) g.fillRect(x, 0, 128, 256);
      break;
    case "checker":
      for (let y = 0; y < 4; y++) for (let x = 0; x < 16; x++) if ((x + y) % 2 === 0) g.fillRect(x * 64, y * 64, 64, 64);
      break;
    case "wall":
      for (let y = 0; y < 4; y++) for (let x = 0; x < 8; x++) g.fillRect(x * 144 - (y % 2) * 72, y * 64 + 4, 132, 52);
      break;
    case "fern":
      g.strokeStyle = accent; g.lineWidth = 8;
      g.beginPath(); g.moveTo(230, 215); g.quadraticCurveTo(500, 125, 770, 30); g.stroke();
      for (let leaf = 0; leaf < 11; leaf++) {
        const x = 260 + leaf * 44, y = 204 - leaf * 16, size = 65 - leaf * 3;
        for (const sign of [-1, 1]) {
          g.beginPath(); g.moveTo(x, y);
          g.quadraticCurveTo(x - size * .7, y + sign * size * .7, x - size * .22, y + sign * size);
          g.quadraticCurveTo(x + size * .5, y + sign * size * .4, x + 20, y - 7); g.closePath(); g.fill();
        }
      }
      break;
    default: throw new RangeError(`Unknown tifo pattern: ${pattern}`);
  }
}
