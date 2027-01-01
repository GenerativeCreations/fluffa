import * as THREE from "three";
import type { StadiumSpec, TerrainProps } from "../../state/stadiums";
import { GeometryBatch, hash, TAU, triangleCount } from "./geometry";

type Point = [number, number, number];

function tint(hex: string, seed: number) {
  return `#${new THREE.Color(hex).offsetHSL((hash(seed) - .5) * .035, 0, (hash(seed + 1) - .5) * .09).getHexString()}`;
}

/** Broad mounds meet the ground with a shallow foot, avoiding sphere-equator slab walls. */
function landscapeMound() {
  const positions: number[] = [];
  const profile = [[0, 1], [.32, .9], [.68, .42], [1, 0]];
  const point = (ring: number, i: number) => [Math.cos(i / 12 * TAU) * profile[ring][0], profile[ring][1], Math.sin(i / 12 * TAU) * profile[ring][0]];
  for (let i = 0; i < 12; i++) {
    positions.push(...point(0, i), ...point(1, i + 1), ...point(1, i));
    for (let ring = 1; ring < 3; ring++) positions.push(...point(ring, i), ...point(ring, i + 1), ...point(ring + 1, i + 1), ...point(ring, i), ...point(ring + 1, i + 1), ...point(ring + 1, i));
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3)); geometry.computeVertexNormals();
  return geometry;
}

function prop(batch: GeometryBatch, kind: TerrainProps, x: number, z: number, seed: number, groundY: number) {
  const add = (geometry: THREE.BufferGeometry, color: string, position: Point = [0, 0, 0], scale: Point = [1, 1, 1], rotation: Point = [0, 0, 0]) =>
    batch.add(geometry, color, [position[0], position[1] + groundY, position[2]], scale, rotation);
  const box = (position: Point, scale: Point, color: string) => add(new THREE.BoxGeometry(1, 1, 1), color, position, scale);
  const crownAt = (at: Point, size: Point, color: string, variant: number) => add(variant === 0 ? new THREE.OctahedronGeometry(1) : new THREE.SphereGeometry(1, 5, 3), color, at, size);
  const scale = .78 + hash(seed + 8) * .55;
  const h = (7 + hash(seed + 11) * 6) * scale;
  const turn = hash(seed + 12) * TAU;
  const leaf = tint(kind === "blossoms" ? "#d997b0" : "#51744b", seed);
  const trunk = (height = h, radius = .6) => add(new THREE.CylinderGeometry(radius * .65, radius, height, 4), "#85755c", [x, height / 2, z]);
  switch (kind) {
    case "none": return;
    case "palms": {
      const lean = .13 + hash(seed + 31) * .18;
      const dx = Math.cos(turn) * Math.sin(lean) * h, dz = Math.sin(turn) * Math.sin(lean) * h;
      const top: Point = [x + dx, Math.cos(lean) * h, z + dz];
      const stem = new THREE.CylinderGeometry(.22, .5, h, 5);
      stem.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx, top[1], dz).normalize()));
      add(stem, "#99734b", [x + dx / 2, top[1] / 2, z + dz / 2]);
      for (let j = 0; j < 5; j++) {
        const leafGeometry = new THREE.BufferGeometry();
        leafGeometry.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, 2, .4, .6, 5, -.7, 0, 0, 0, 0, 5, -.7, 0, 2, .4, -.6], 3));
        leafGeometry.computeVertexNormals();
        add(leafGeometry, leaf, top, [scale, scale, scale], [0, turn + j * TAU / 5, 0]);
      }
      return;
    }
    case "pines":
    case "cypress": {
      trunk(h * .65);
      const width = kind === "cypress" ? 1.7 : 4;
      for (let j = 0; j < 2; j++) add(new THREE.ConeGeometry(width * scale * (1 - j * .22), h * .65, 5), leaf, [x, h * (.54 + j * .27), z]);
      return;
    }
    case "acacias":
      trunk(h * .72, .8);
      crownAt( [x, h * .8, z], [6 * scale, 2 * scale, 4 * scale], leaf, seed % 2);
      return;
    case "blossoms":
    case "birch":
      trunk(h * .7, kind === "birch" ? .35 : .65);
      for (let j = 0; j < 3; j++) crownAt( [x + Math.cos(turn + j * 2.1) * 2, h * (.65 + j * .12), z + Math.sin(turn + j * 2.1) * 2], [3 * scale, 3.2 * scale, 3 * scale], leaf, 0);
      if (kind === "birch") box([x, h * .3, z], [.45, h * .5, .45], "#e0dfcc");
      return;
    case "cacti":
      box([x, h * .4, z], [1.3 * scale, h * .8, 1.3 * scale], leaf);
      for (const sign of [-1, 1]) {
        box([x + sign * 1.5 * scale, h * .4, z], [2 * scale, .9 * scale, .9 * scale], leaf);
        box([x + sign * 2 * scale, h * .53, z], [.9 * scale, h * .3, .9 * scale], leaf);
      }
      return;
    case "city":
      box([x, h * .7, z], [5 * scale, h * 1.4, 5 * scale], tint("#78868c", seed));
      box([x, h * 1.4 + .3, z], [5.5 * scale, .6, 5.5 * scale], "#a7a99e");
      return;
    case "dunes":
      add(new THREE.SphereGeometry(1, 6, 3), tint("#c6b17f", seed), [x, -.8, z], [15 * scale, 5 * scale, 9 * scale], [0, turn, 0]);
      return;
    case "tulips":
      for (let j = 0; j < 3; j++) {
        box([x + j * 1.3, .6, z], [.15, 1.2, .15], "#537b45");
        add(new THREE.OctahedronGeometry(.7), ["#dd6c73", "#efb657", "#af83c4"][seed % 3], [x + j * 1.3, 1.5, z], [.7, 1, .7]);
      }
      return;
    case "tundra":
      add(new THREE.OctahedronGeometry(1), tint("#9da8a4", seed), [x, 1.2 * scale, z], [3 * scale, 2 * scale, 2.4 * scale]);
      add(new THREE.CircleGeometry(1, 6), "#dce1d4", [x + 1, .015, z], [5 * scale, 3 * scale, 1], [-Math.PI / 2, 0, turn]);
  }
}

/** Static clustered props, layered land and settlements; no nation-specific landmarks. */
export function buildRegionalEnvironment(spec: StadiumSpec) {
  const density = spec.terrain.density;
  if (!Number.isInteger(density) || density < 0 || density > 45) throw new Error("Stadium prop density must be an integer from 0 to 45");
  if (![0, 1, 2, 3].includes(spec.terrain.hills ?? 0)) throw new RangeError("Unknown stadium hill layers");
  if (!["none", "palms", "pines", "acacias", "cacti", "cypress", "blossoms", "birch", "city", "dunes", "tulips", "tundra"].includes(spec.terrain.props)) throw new RangeError("Unknown stadium props");
  if (!["none", "hillside", "terraced", "skyline", "village"].includes(spec.terrain.settlement ?? "none")) throw new RangeError("Unknown stadium settlement");
  if (!["none", "bay", "harbour", "river"].includes(spec.terrain.water ?? "none")) throw new RangeError("Unknown stadium water");
  const batch = new GeometryBatch();
  const windowBatch = new GeometryBatch();
  let windowCount = 0;
  const hills = spec.terrain.hills ?? 0;
  const hillSurfaces: THREE.BufferAttribute[] = [];
  const hillColors = ["#537354", "#748b76", "#9aa995"];
  for (let layer = 0; layer < hills; layer++) {
    for (let i = 0; i < 3; i++) {
      const x = -215 + i * 205 + layer * 35, z = -220 - layer * 100;
      // Reserve a clear landmark sightline through the hills, instead of burying shorter silhouettes.
      const landmarkX = spec.landmarkPosition?.[0] ?? (spec.landmark === "sugarloaf" && spec.terrain.water === "bay" ? -235 : 0);
      if (spec.landmark && Math.abs(x - landmarkX) < 110) continue;
      // Keep an open water corridor through the far-left horizon.
      if (spec.terrain.water !== "none" && spec.terrain.water && i === 0) continue;
      const hill = landscapeMound();
      hill.scale(85, 24 + layer * 15 + hash(i + 8) * 15, 60); hill.translate(x, -.3, z);
      hillSurfaces.push(hill.getAttribute("position") as THREE.BufferAttribute);
      batch.add(hill, hillColors[layer]);
    }
  }
  // Sample the actual faceted mesh, not a smooth sphere approximation that leaves houses floating.
  const groundHeight = (x: number, z: number) => {
    let height = 0;
    for (const p of hillSurfaces) for (let i = 0; i < p.count; i += 3) {
      const ux = p.getX(i + 1) - p.getX(i), uz = p.getZ(i + 1) - p.getZ(i);
      const vx = p.getX(i + 2) - p.getX(i), vz = p.getZ(i + 2) - p.getZ(i);
      const determinant = ux * vz - uz * vx;
      if (Math.abs(determinant) < 1e-7) continue;
      const dx = x - p.getX(i), dz = z - p.getZ(i);
      const u = (dx * vz - dz * vx) / determinant, v = (ux * dz - uz * dx) / determinant;
      if (u >= 0 && v >= 0 && u + v <= 1) height = Math.max(height, p.getY(i) + u * (p.getY(i + 1) - p.getY(i)) + v * (p.getY(i + 2) - p.getY(i)));
    }
    return height;
  };
  const clusterCount = Math.max(1, Math.ceil(density / 5));
  for (let i = 0; i < density; i++) {
    const cluster = Math.floor(i / 5);
    const angle = cluster / clusterCount * TAU + .18;
    const scatter = hash(i + 91) * TAU, radius = 5 + hash(i + 82) * 14;
    // Water takes the far-left sector; rotate its grove onto the inland side.
    const dryAngle = spec.terrain.water && spec.terrain.water !== "none" && angle > 3.5 && angle < 5 ? angle - 1.6 : angle;
    const x = Math.cos(dryAngle) * 205 + Math.cos(scatter) * radius;
    const z = Math.sin(dryAngle) * 170 + Math.sin(scatter) * radius;
    const groundY = groundHeight(x, z);
    prop(batch, spec.terrain.props, x, z, i + 17, groundY);
    if (spec.terrain.props === "city") {
      const seed = i + 17, scale = .78 + hash(seed + 8) * .55;
      const h = (7 + hash(seed + 11) * 6) * scale;
      for (const side of [-1, 1]) for (let row = 0; row < 2; row++) {
        windowBatch.box([x, groundY + h * (.42 + row * .52), z + side * (2.5 * scale + .035)], [3.5 * scale, .8, .07], spec.light.night ? "#f3d894" : "#b6c8c6");
        windowCount++;
      }
    }
  }
  const settlement = spec.terrain.settlement ?? "none";
  if (settlement !== "none") {
    const count = settlement === "skyline" ? 12 : 24;
    for (let i = 0; i < count; i++) {
      const row = Math.floor(i / 8), col = i % 8;
      const x = (spec.landmark && spec.landmark !== "sugarloaf" ? -190 : -40) + col * 12 + (row % 2) * 4, z = -195 - row * 13;
      const base = groundHeight(x, z);
      const h = settlement === "skyline" ? 13 + hash(i + 73) * 42 : 4 + hash(i + 74) * 4;
      const width = settlement === "terraced" ? 10.8 : 6 + hash(i + 72) * 3;
      const color = settlement === "hillside" ? ["#c98873", "#d5bd83", "#86a99a", "#ac8794"][i % 4] : settlement === "terraced" ? "#9c7764" : settlement === "skyline" ? "#74868f" : "#c8c1a4";
      // Support hillside buildings with connected terrain, never floating boxes.
      if (base > 0) batch.box([x, base / 2, z], [width + 2, base, 11], "#77856a");
      batch.box([x, base + h / 2, z], [width, h, 8], color);
      if (settlement === "village" || settlement === "terraced") {
        batch.add(new THREE.ConeGeometry(width * .76, 2.8, 4), "#9d7463", [x, base + h + 1.4, z], [1, 1, .8], [0, Math.PI / 4, 0]);
        if (settlement === "terraced") batch.box([x + 2, base + h + 2.4, z], [1, 3, 1], "#785f52");
      }
      for (let j = 0; j < (settlement === "skyline" ? 3 : 1); j++) {
        windowBatch.box([x, base + h * (.3 + j * .22), z + 4.03], [width * .6, .9, .08], spec.light.night ? "#f3d894" : "#b6c8c6");
        windowCount++;
      }
    }
  }
  for (let i = 0; i < 10; i++) {
    const a = i / 10 * TAU;
    batch.add(new THREE.CircleGeometry(1, 7), tint(spec.terrain.ground, i + 311), [Math.cos(a) * 175, -.24, Math.sin(a) * 140], [16 + hash(i + 94) * 12, 10, 1], [-Math.PI / 2, 0, a]);
  }
  if (spec.terrain.roads) for (const sign of [-1, 1]) {
    batch.box([sign * 215, -.15, 15], [135, .05, 10], "#626e6b");
    batch.box([30, -.15, sign * 205], [10, .05, 110], "#626e6b");
  }
  // A thin dry shoreline shares the exact water boundary, joining sea and land at the same height.
  for (const coast of regionalWaterProfile(spec.terrain.water ?? "none").coasts) {
    const vertices: number[] = [];
    for (let i = 0; i < coast.length - 1; i++) {
      const [ax, az] = coast[i], [bx, bz] = coast[i + 1];
      const length = Math.hypot(bx - ax, bz - az);
      const nx = (bz - az) / length * 5, nz = -(bx - ax) / length * 5;
      vertices.push(ax, -.12, az, bx, -.12, bz, bx + nx, -.12, bz + nz,
        ax, -.12, az, bx + nx, -.12, bz + nz, ax + nx, -.12, az + nz);
    }
    const shore = new THREE.BufferGeometry();
    shore.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3)); shore.computeVertexNormals();
    batch.add(shore, spec.archetype === "desert" || spec.archetype === "savanna" ? "#b9aa76" : "#a6b09a");
  }
  const result = { land: batch.finish(), windows: windowCount ? windowBatch.finish() : null };
  const triangles = triangleCount(result.land) + (result.windows ? triangleCount(result.windows) : 0);
  if (triangles > 4000) {
    result.land.dispose(); result.windows?.dispose();
    throw new RangeError(`Regional environment exceeds its 4000 triangle allocation (${triangles}); reduce density or settlement detail`);
  }
  return result;
}

type WaterKind = NonNullable<StadiumSpec["terrain"]["water"]>;
type CoastPoint = [number, number];

/** Open sea extends beyond the view; the only visible boundary is an irregular, grounded shore. */
export function regionalWaterProfile(kind: WaterKind): { outline: CoastPoint[]; coasts: CoastPoint[][] } {
  if (!["none", "bay", "harbour", "river"].includes(kind)) throw new RangeError(`Unknown stadium water: ${kind}`);
  if (kind === "none") return { outline: [], coasts: [] };
  if (kind === "river") {
    const north: CoastPoint[] = [], south: CoastPoint[] = [];
    for (let i = 0; i <= 24; i++) {
      const x = -1600 + i * 3200 / 24, center = -275 + Math.sin(i * .8) * 24;
      north.push([x, center - 20]); south.unshift([x, center + 20]);
    }
    return { outline: [...north, ...south], coasts: [north, south] };
  }
  const coast: CoastPoint[] = kind === "harbour"
    ? [[1600, -175], [900, -200], [540, -180], [360, -195], [270, -225], [210, -265],
      [160, -290], [120, -340], [65, -375], [0, -395], [-55, -382], [-100, -345],
      [-130, -295], [-185, -255], [-245, -220], [-330, -207], [-420, -230], [-530, -210], [-900, -190], [-1600, -180]]
    : [[-145, -1600], [-160, -900], [-170, -520], [-145, -390], [-155, -305], [-143, -270],
      [-166, -239], [-208, -214], [-237, -185], [-276, -168], [-320, -157], [-365, -164],
      [-400, -150], [-438, -161], [-510, -137], [-650, -143], [-900, -115], [-1600, -100]];
  return { outline: kind === "harbour" ? [[-1600, -1600], [1600, -1600], ...coast] : [[-1600, -1600], ...coast], coasts: [coast] };
}

/** Water stays outside the pitch and bowl; harbour shores leave a dry landmark promontory. */
export function buildRegionalWater(kind: WaterKind) {
  const { outline } = regionalWaterProfile(kind);
  if (!outline.length) return null;
  const shape = new THREE.Shape();
  outline.forEach(([x, z], index) => index ? shape.lineTo(x, -z) : shape.moveTo(x, -z));
  shape.closePath();
  const geometry = new THREE.ShapeGeometry(shape);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, -.13, 0);
  return geometry;
}
