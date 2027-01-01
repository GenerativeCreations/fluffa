import { sampleEntity } from "./interpolation";

type MarkerPlayer = { id: number; team: number; isBot?: boolean };
import { pitchGeometry } from "../state/pitchGeometry";
import type { PitchGeometry } from "../state/pitchGeometry";

/** Counts describe markers actually drawn, including missing world snapshots. */
export function drawMinimap(ctx: CanvasRenderingContext2D, width: number, height: number, roster: readonly MarkerPlayer[], myId: number | null, sample = sampleEntity, geometry: PitchGeometry = pitchGeometry(11), colors: readonly [string, string] = ["#e2683c", "#3f7fd6"]) {
  const {halfX:HX,halfZ:HZ} = geometry;
  const W = width;
  const H = height;
  ctx.clearRect(0, 0, W, H);
  // The same mown stripes as the pitch.
  for (let band = 0; band < 8; band++) {
    ctx.fillStyle = band % 2 ? "rgba(58,140,66,0.94)" : "rgba(46,120,58,0.94)";
    ctx.fillRect(band * W / 8, 0, W / 8 + .5, H);
  }
  ctx.strokeStyle = "rgba(255,255,255,0.75)";
  ctx.lineWidth = 1.2;
  ctx.strokeRect(3, 3, W - 6, H - 6);
  // Penalty areas, to scale.
  const deep = 18 / (2 * HX) * (W - 8), tall = 48 / (2 * HZ) * (H - 8);
  ctx.strokeRect(3, (H - tall) / 2, deep, tall);
  ctx.strokeRect(W - 3 - deep, (H - tall) / 2, deep, tall);
  ctx.beginPath();
  ctx.moveTo(W / 2, 2);
  ctx.lineTo(W / 2, H - 2);
  ctx.stroke();
  const toX = (x: number) => ((x + HX) / (2 * HX)) * (W - 8) + 4;
  const toY = (z: number) => ((z + HZ) / (2 * HZ)) * (H - 8) + 4;
  const drawnPlayerIds: number[] = [];
  let controlledMarkers = 0;
  for (const p of roster) {
    const pose = sample(`p:${p.id}`);
    if (!pose) continue;
    drawnPlayerIds.push(p.id);
    const mine = p.id === myId, x = toX(pose.x), y = toY(pose.z), size = mine ? 5.2 : 4;
    const edge = mine ? "#ffe23a" : "#10182a";
    // A nose shows which way everybody faces.
    ctx.fillStyle = edge;
    ctx.beginPath();
    const nose = size + 4, dx = Math.cos(pose.facing), dy = Math.sin(pose.facing);
    ctx.moveTo(x + dx * nose, y + dy * nose);
    ctx.lineTo(x - dy * size * .9, y + dx * size * .9);
    ctx.lineTo(x + dy * size * .9, y - dx * size * .9);
    ctx.fill();
    ctx.fillStyle = colors[p.team === 0 ? 0 : 1];
    ctx.beginPath();
    ctx.arc(x, y, size, 0, Math.PI * 2);
    ctx.fill();
    if (mine) controlledMarkers++;
    ctx.strokeStyle = edge;
    ctx.lineWidth = mine ? 2.2 : 1.4;
    ctx.stroke();
    // Other people wear a white halo outside the navy edge, so it shows on a white shirt too.
    if (!mine && p.isBot === false) {
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(x, y, size + 1.5, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  const ball = sample("ball");
  if (ball) {
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(toX(ball.x), toY(ball.z), 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#10182a";
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }
  return { drawnPlayerIds, controlledMarkers, ballMarkers: ball ? 1 : 0 };
}
