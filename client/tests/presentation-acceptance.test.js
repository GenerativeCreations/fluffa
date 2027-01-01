import { describe, expect, test } from "bun:test";
import { resolveArtLabCast } from "../src/scene/artLabCast";
import { drawMinimap } from "../src/scene/minimapDrawing";

describe("explicit character studio selection", () => {
  test("unknown single animals and empty inputs cannot masquerade as the reference five", () => {
    for (const query of ["animal=crocodile", "animal=", "cast=crocodile", "cast="]) {
      const cast = resolveArtLabCast(new URLSearchParams(query));
      expect(cast.keys).toEqual([]);
      expect(cast.invalid).toHaveLength(1);
    }
    expect(resolveArtLabCast(new URLSearchParams()).keys).toEqual(["capybara", "fox", "toucan", "elephant", "penguin"]);
  });
  test("mixed invalid cast and oversized valid cast retain honest inputs and order", () => {
    const cast = resolveArtLabCast(new URLSearchParams("cast=fox,crocodile,toucan,seal"));
    expect(cast.requested).toEqual(["fox", "crocodile", "toucan", "seal"]);
    expect(cast.keys).toEqual(["fox", "toucan", "seal"]);
    expect(cast.invalid).toEqual(["crocodile"]);
    const oversized = resolveArtLabCast(new URLSearchParams(`cast=${Array(24).fill("fox").join(",")}`));
    expect(oversized.keys).toHaveLength(22);
    expect(oversized.truncated).toBe(true);
    expect(oversized.validCount).toBe(24);
  });
  test("single-animal population is finite and bounded", () => {
    for (const [value, expected] of [["Infinity", 1], ["NaN", 1], ["-4", 1], ["5.8", 5], ["1000000", 22]]) {
      expect(resolveArtLabCast(new URLSearchParams(`animal=fox&count=${value}`)).keys).toHaveLength(expected);
    }
  });
});

function canvasRecorder() {
  const arcs = [];
  const strokes = [];
  const ctx = {
    fillStyle: "", strokeStyle: "", lineWidth: 1,
    clearRect() {}, fillRect() {}, strokeRect() {}, beginPath() {}, moveTo() {}, lineTo() {},
    arc(x, y, radius) { arcs.push({ x, y, radius, color: this.fillStyle }); },
    fill() {}, stroke() { strokes.push(this.strokeStyle); },
  };
  return { ctx, arcs, strokes };
}

describe("actual minimap draw population", () => {
  const roster = Array.from({ length: 22 }, (_, i) => ({ id: i + 1, team: i < 11 ? 0 : 1 }));
  test("full elevens draw 22 players, the ball and exactly one controlled marker", () => {
    const { ctx, arcs, strokes } = canvasRecorder();
    const sample = () => ({ x: 0, z: 0, y: 0, facing: 0 });
    const drawn = drawMinimap(ctx, 150, 94, roster, 12, sample);
    expect(drawn.drawnPlayerIds).toEqual(roster.map(player => player.id));
    expect(drawn.controlledMarkers).toBe(1);
    expect(drawn.ballMarkers).toBe(1);
    expect(arcs).toHaveLength(23);
    expect(arcs.filter(arc => arc.color === "#e2683c")).toHaveLength(11);
    expect(arcs.filter(arc => arc.color === "#3f7fd6")).toHaveLength(11);
    expect(arcs[11]).toEqual({ x: 75, y: 47, radius: 5.2, color: "#3f7fd6" });
    expect(arcs[22]).toEqual({ x: 75, y: 47, radius: 3.2, color: "#ffffff" });
    expect(strokes.filter(color => color === "#ffe23a")).toHaveLength(1);
  });
  test("other people wear a white halo, computers are not", () => {
    const { ctx, strokes } = canvasRecorder();
    const sample = (key) => key === "ball" ? null : { x: 0, z: 0, y: 0, facing: 0 };
    drawMinimap(ctx, 150, 94, roster.map(p => ({ ...p, isBot: ![3, 12, 20].includes(p.id) })), 12, sample);
    expect(strokes.filter(color => color === "#ffffff")).toHaveLength(2);
    expect(strokes.filter(color => color === "#ffe23a")).toHaveLength(1);
  });
  test("missing snapshots never count as rendered markers and pitch corners remain inset", () => {
    const { ctx, arcs } = canvasRecorder();
    const sample = (key) => key === "p:1" ? { x: -80, z: -50, y: 0, facing: 0 }
      : key === "p:22" ? { x: 80, z: 50, y: 0, facing: 0 } : null;
    const drawn = drawMinimap(ctx, 150, 94, roster, 12, sample);
    expect(drawn).toEqual({ drawnPlayerIds: [1, 22], controlledMarkers: 0, ballMarkers: 0 });
    expect(arcs.map(({ x, y }) => [x, y])).toEqual([[4, 4], [146, 90]]);
    expect(drawMinimap(ctx, 150, 94, [], null, () => null).drawnPlayerIds).toEqual([]);
  });
});
