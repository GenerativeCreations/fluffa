import { expect, test } from "bun:test";
import * as THREE from "three";
import { STADIUM_ARCHETYPES } from "../src/state/stadiumArchetypes";
import { buildBowlKit } from "../src/scene/stadium/bowlGeometry";
import { buildRegionalEnvironment, buildRegionalWater } from "../src/scene/stadium/regionalEnvironment";
import { buildRegionalCrowd, buildRegionalFlags } from "../src/scene/stadium/regionalCrowdGeometry";
import { buildAmbientKit } from "../src/scene/stadium/AmbientFX";
import { buildApron, buildBoardTrim, buildWaterGlints } from "../src/scene/stadium/stadiumDecor";
import { buildLandmark, LANDMARK_KINDS } from "../src/scene/stadium/landmarks";
import { buildSky } from "../src/scene/stadium/environment";
import { measureStadium } from "../src/scene/stadium/metrics";

function release(group) {
  group.traverse(object => {
    object.geometry?.dispose();
    if (Array.isArray(object.material)) object.material.forEach(material => material.dispose());
    else object.material?.dispose();
  });
}

test("every complete shared stadium with any landmark fits the revised 15k triangle / 25 call budget", () => {
  const results = [];
  for (const [name, spec] of Object.entries(STADIUM_ARCHETYPES)) {
    const group = new THREE.Group();
    const add = geometry => { if (geometry) group.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial())); };
    const bowl = buildBowlKit(spec.bowl, spec.light.night);
    const environment = buildRegionalEnvironment(spec);
    const water = buildRegionalWater(spec.terrain.water ?? "none");
    [bowl.opaque, bowl.nightEmissive, environment.land, environment.windows, water,
      buildApron(bowl.path, bowl.layout), buildBoardTrim(spec.bowl.boardTrim, spec.crowd.home, spec.crowd.accent),
      buildSky(), new THREE.PlaneGeometry(2400, 2400), new THREE.PlaneGeometry(35, 6),
      buildRegionalCrowd(spec.crowd, bowl.path, bowl.layout, "#80a8d0", ["#b59470"]).geometry,
      buildRegionalFlags(spec.crowd, bowl.path, bowl.layout),
    ].forEach(add);
    if (water) add(buildWaterGlints(water));
    const ambient = buildAmbientKit(spec.weather, spec.mist, spec.light.night);
    for (const item of ambient.layers) {
      if (item.primitive === "points") group.add(new THREE.Points(item.geometry, new THREE.PointsMaterial()));
      else if (item.primitive === "lines") group.add(new THREE.LineSegments(item.geometry, new THREE.LineBasicMaterial()));
      else add(item.geometry);
    }
    let peak = 0;
    for (const landmark of LANDMARK_KINDS) {
      const mesh = new THREE.Mesh(buildLandmark(landmark, spec.light.night), new THREE.MeshBasicMaterial());
      group.add(mesh);
      const metrics = measureStadium(group);
      expect(metrics.triangles, `${name}/${landmark}`).toBeLessThanOrEqual(15000);
      expect(metrics.calls, `${name}/${landmark}`).toBeLessThanOrEqual(25);
      peak = Math.max(peak, metrics.triangles);
      group.remove(mesh); release(mesh);
    }
    results.push({ name, peakTriangles: peak, callsWithLandmark: measureStadium(group).calls + 1 });
    release(group);
  }
  console.log(JSON.stringify(results));
});

test("glints stay inside actual water polygons and board patterns have finite, distinct geometry", () => {
  for (const kind of ["bay", "harbour", "river"]) {
    const water = buildRegionalWater(kind), glints = buildWaterGlints(water);
    const p = water.getAttribute("position"), index = water.index;
    const triangles = (index?.count ?? p.count) / 3;
    const q = glints.getAttribute("position");
    let contained = true;
    for (let i = 0; i < q.count; i++) {
      let inside = false;
      for (let t = 0; t < triangles && !inside; t++) {
        const ids = [0, 1, 2].map(j => index ? index.getX(t * 3 + j) : t * 3 + j);
        const signs = ids.map((a, j) => {
          const b = ids[(j + 1) % 3];
          return (p.getX(b) - p.getX(a)) * (q.getZ(i) - p.getZ(a)) - (p.getZ(b) - p.getZ(a)) * (q.getX(i) - p.getX(a));
        });
        inside = signs.every(s => s >= -.01) || signs.every(s => s <= .01);
      }
      contained &&= inside && Number.isFinite(q.getX(i)) && q.getY(i) > -.13;
    }
    expect(contained, kind).toBe(true);
    water.dispose(); glints.dispose();
  }
  const sizes = new Set();
  for (const kind of ["solid", "checker", "kente", "papel-picado"]) {
    const geometry = buildBoardTrim(kind, "#d7ba53", "#60946e");
    const position = geometry.getAttribute("position");
    sizes.add(position.count);
    expect(Array.from(position.array).every(Number.isFinite)).toBe(true);
    expect(position.count / 3).toBeLessThan(2000);
    geometry.dispose();
  }
  expect(sizes.size).toBe(4);
});

test("submission metrics include points/lines, respect hidden ancestors, groups, draw ranges, and zero instances", () => {
  const group = new THREE.Group();
  const geometry = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(new Array(36).fill(0), 3));
  geometry.setDrawRange(2, 6);
  group.add(new THREE.Points(geometry, new THREE.PointsMaterial()));
  group.add(new THREE.LineSegments(geometry, new THREE.LineBasicMaterial()));
  const hidden = new THREE.Group(); hidden.visible = false;
  hidden.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial())); group.add(hidden);
  const grouped = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(new Array(36).fill(0), 3));
  grouped.addGroup(0, 6, 0); grouped.addGroup(6, 6, 1);
  grouped.setDrawRange(3, 6);
  group.add(new THREE.Mesh(grouped, [new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial()]));
  const empty = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 3); empty.count = 0; group.add(empty);
  expect(measureStadium(group)).toMatchObject({ triangles: 2, calls: 4, points: 6, lines: 3, meshes: 1 });
  release(group);
});
