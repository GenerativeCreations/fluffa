import { existsSync } from "node:fs";
import { describe, expect, test } from "bun:test";
import { ANIMALS, animalFor, COUNTRIES } from "../client/src/state/countries";
import { colorGap, keeperKits, matchKits, refereeKit } from "../client/src/state/matchKits";
import { teamCode } from "../client/src/scene/hud/teams";
import { FRONT_CAST, lobbyLineup, showcaseMode } from "../client/src/scene/showcase/poses";
import { athleteName } from "../client/src/scene/hud/names";
import { resolvePhysique } from "../client/src/scene/physique";
import { skullForm, skullGeometry } from "../client/src/scene/skullForms";
import { crestArt } from "../client/src/scene/crestArt";
import { crestId } from "../client/src/state/crestOwner";
import { resolveTemperament } from "../client/src/scene/temperament";
import { resolvePlushProfile } from "../client/src/scene/plushProfiles";
import { followTarget } from "../client/src/scene/match/cameraFollow";
import { pitchGeometry } from "../client/src/state/pitchGeometry";
import { FOREARM, kitPattern, patternGeometry, jerseyGeometry, loft, pawGeometry, shortLegGeometry, shortsGeometry, SLEEVE, sockGeometry, WING } from "../client/src/scene/athleteGeometry";

describe("match kits", () => {
  test("every fixture puts readable, different shirts on both sides, keepers and referee", () => {
    for (let home = 0; home < COUNTRIES.length; home++) for (let away = 0; away < COUNTRIES.length; away++) {
      const label = `${COUNTRIES[home].name} v ${COUNTRIES[away].name}`;
      const kits = matchKits(COUNTRIES[home].kit, COUNTRIES[away].kit, 0);
      // The host always keeps its shirt, shorts and socks; only a second colour that copies the visitors may give way.
      expect({ ...kits[0], accent: "" }, label).toEqual({ ...COUNTRIES[home].kit, accent: "" });
      expect(colorGap(kits[0].jersey, kits[1].jersey), label).toBeGreaterThanOrEqual(210);
      const referee = refereeKit(kits), keepers = keeperKits(kits);
      expect(Math.min(...kits.map(kit => colorGap(kit.jersey, referee.jersey))), `${label} referee`).toBeGreaterThan(100);
      for (const keeper of keepers) for (const kit of kits) expect(colorGap(keeper.jersey, kit.jersey), `${label} keeper`).toBeGreaterThan(100);
      expect(keepers[0].jersey, label).not.toBe(keepers[1].jersey);
    }
  });
  test("the host keeps its first-choice shirt", () => {
    const [croatia, china] = [COUNTRIES[16].kit, COUNTRIES[28].kit];
    expect(matchKits(croatia, china, 1)[1]).toBe(china);
    expect(matchKits(croatia, china, 1)[0].jersey).not.toBe(croatia.jersey);
  });
});

test("scoreboard codes are short and unique across the registry", () => {
  const codes = COUNTRIES.map(country => teamCode(country.name));
  expect(codes.every(code => code.length >= 2 && code.length <= 3)).toBe(true);
  expect(new Set(codes).size).toBe(codes.length);
  expect(teamCode("Real Fluffy Lions")).toBe("RFL");
  expect(teamCode("  ")).toBe("XI");
});

test("the camera keeps the ball and the controlled player in one frame", () => {
  const pitch = pitchGeometry(11);
  for (const [meX, ballX] of [[-10, 12], [40, 2], [-50, -8], [30, -25]]) {
    const view = followTarget(pitch, { x: meX, z: 4 }, { x: ballX, z: -6 });
    expect(Math.abs(ballX - view.x), `ball ${meX}/${ballX}`).toBeLessThan(28 * view.pull);
    expect(Math.abs(meX - view.x), `player ${meX}/${ballX}`).toBeLessThan(28 * view.pull);
  }
  // My keeper at one end, the ball at the other: the ball keeps the better part of the frame.
  const ends = followTarget(pitch, { x: -pitch.halfX + 3, z: 0 }, { x: pitch.halfX - 20, z: 0 });
  expect(pitch.halfX - 20 - ends.x).toBeLessThan(15 * ends.pull);
  // On the near touchline the ball stays clear of the map, even with my own athlete far away upfield.
  for (const meZ of [pitch.halfZ - 2, 0, -pitch.halfZ + 4]) {
    const view = followTarget(pitch, { x: 0, z: meZ }, { x: 0, z: pitch.halfZ - 1 });
    expect(pitch.halfZ - 1 - view.z, `near ball, me ${meZ}`).toBeLessThan(9.1 * view.pull);
  }
  expect(followTarget(pitch, null, { x: 5, z: 3 })).toEqual({ x: 5, z: 3, pull: 1 });
  expect(followTarget(pitch, null, null)).toEqual({ x: 0, z: 0, pull: 1 });
});

describe("athlete volumes", () => {
  test("are closed, finite, outward-facing and cached", () => {
    const shapes = Object.values(ANIMALS).map(animal => resolvePhysique(animal, resolvePlushProfile(animal)).torso);
    expect(new Set(shapes).size).toBeGreaterThanOrEqual(8);
    for (const geometry of [jerseyGeometry(.64, .92), shortsGeometry(.64, .92), shortLegGeometry(.64, .92), sockGeometry(.74), SLEEVE, FOREARM, WING, pawGeometry(1.2), ...shapes.map(torso => jerseyGeometry(.64, .92, torso))]) {
      const position = geometry.getAttribute("position"), index = geometry.index!;
      expect(Array.from(position.array).every(Number.isFinite)).toBe(true);
      expect(geometry.getAttribute("color").count).toBe(position.count);
      // Signed volume is positive only when every face winds outward.
      let volume = 0;
      for (let i = 0; i < index.count; i += 3) {
        const [a, b, c] = [0, 1, 2].map(n => { const v = index.getX(i + n); return [position.getX(v), position.getY(v), position.getZ(v)]; });
        volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
      }
      expect(volume).toBeGreaterThan(0);
    }
    expect(jerseyGeometry(.64, .92)).toBe(jerseyGeometry(.64, .92));
  });
  test("reject dimensions that cannot make a solid", () => {
    expect(() => jerseyGeometry(0, 1)).toThrow(RangeError);
    expect(() => loft([{ y: 0, x: 1, z: 1 }])).toThrow(RangeError);
  });
});

describe("athlete bodies", () => {
  const every = Object.values(ANIMALS).map(animal => ({ animal, body: resolvePhysique(animal, resolvePlushProfile(animal)), face: resolveTemperament(animal, resolvePlushProfile(animal)) }));
  test("the registry uses a wide spread of silhouettes with playable proportions", () => {
    expect(new Set(every.map(({ body }) => body.kind)).size).toBeGreaterThanOrEqual(8);
    for (const { animal, body } of every) {
      expect(body.scale, animal.name).toBeGreaterThan(.8);
      expect(body.scale, animal.name).toBeLessThan(1.25);
      expect(body.neck, animal.name).toBeGreaterThanOrEqual(0);
    }
  });
  test("skulls differ between families and every lobe is finite", () => {
    const forms = every.map(({ animal }) => skullForm(animal.name, resolvePlushProfile(animal)));
    expect(new Set(forms.map(form => form.key)).size).toBeGreaterThanOrEqual(12);
    for (const form of forms) for (const factor of form.scale) { expect(factor).toBeGreaterThan(.7); expect(factor).toBeLessThan(1.3); }
    for (const form of forms) {
      const geometry = skullGeometry(form);
      if (geometry) expect(Array.from(geometry.getAttribute("position").array).every(Number.isFinite)).toBe(true);
      else expect(form.key).toBe("plain");
    }
  });
  test("a national team never shares one face", () => {
    for (let team = 0; team < COUNTRIES.length; team++) {
      const faces = COUNTRIES[team].lineup.map((_, slot) => { const def = animalFor(team, slot); return JSON.stringify(resolveTemperament(def, resolvePlushProfile(def))); });
      expect(new Set(faces).size, COUNTRIES[team].name).toBeGreaterThanOrEqual(4);
    }
    for (const { animal, face } of every) expect(face.iris, animal.name).toMatch(/^#[0-9a-f]{6}$/);
  });
  test("shirt patterns are stable per kit and build finite geometry", () => {
    const patterns = new Set(COUNTRIES.map(country => kitPattern(country.kit)));
    expect(patterns.size).toBeGreaterThanOrEqual(4);
    for (const pattern of patterns) {
      if (pattern === "plain") continue;
      const position = patternGeometry(.3, .4, pattern).getAttribute("position");
      expect(position.count).toBeGreaterThan(0);
      expect(Array.from(position.array).every(Number.isFinite)).toBe(true);
    }
  });
});

test("computer athletes are named after their animal and people keep their own name", () => {
  const sides = { team0Custom: false, team1Custom: false, team0Country: 0, team1Country: 9, team0Animals: [], team1Animals: [] };
  expect(athleteName(sides, 0, "CPU 2")).toBe(animalFor(0, 1).name);
  expect(athleteName(sides, 1, "CPU 1")).toBe(animalFor(9, 0).name);
  expect(athleteName(sides, 1, "Player One")).toBe("Player One");
});

describe("national crests", () => {
  test("every nation wears its own flag, which is there to load, and custom clubs share the paw", () => {
    const flags = COUNTRIES.map(({ kit }) => crestArt(kit).flag);
    expect(new Set(flags).size).toBe(COUNTRIES.length);
    for (const flag of flags) expect(existsSync(`${import.meta.dir}/../client/public${flag}`)).toBe(true);
    expect(crestArt(COUNTRIES.find(({ name }) => name === "Japan")!.kit).flag).toBe("/flags/jp.webp");
    expect(crestId({ ...COUNTRIES[0].kit })).toBe(-1);
    expect(crestArt({ ...COUNTRIES[0].kit }).flag).toBeNull();
  });
  test("change strips and keeper shirts keep the nation's badge", () => {
    for (let away = 0; away < COUNTRIES.length; away++) {
      const kits = matchKits(COUNTRIES[0].kit, COUNTRIES[away].kit, 0);
      expect(kits.map(crestId)).toEqual([0, away]);
      expect(keeperKits(kits).map(crestId)).toEqual([0, away]);
    }
  });
});

describe("menu line-ups", () => {
  test("the arena is dressed for the front page and lobby, never for live play", () => {
    expect(showcaseMode(null, "idle", 2)).toBe("front");
    expect(showcaseMode("0", "ready", 0)).toBe("lobby");
    expect(showcaseMode("0", "loading", 0)).toBeNull();
    for (let phase = 1; phase <= 5; phase++) expect(showcaseMode("0", "ready", phase)).toBeNull();
  });
  test("both teams stand apart on their own side and you are always in the picture", () => {
    const squad = (country: number) => ({ custom: false, country, animals: [], kit: COUNTRIES[country].kit });
    for (const size of [5, 7, 11]) {
      const poses = lobbyLineup([squad(0), squad(9)], size, { team: 1, slot: size - 1 });
      expect(poses).toHaveLength(10);
      expect(poses.slice(0, 5).every(pose => pose.x < 0) && poses.slice(5).every(pose => pose.x > 0)).toBe(true);
      expect(poses.slice(5).map(pose => pose.number)).toContain(size);
      expect(new Set(poses.slice(5).map(pose => pose.number)).size).toBe(5);
    }
  });
  test("the front-page cast resolves to real animals", () => {
    for (const [nation, animal] of FRONT_CAST) { expect(ANIMALS[animal]).toBeDefined(); expect(COUNTRIES[nation]).toBeDefined(); }
  });
});

describe("layered fur", () => {
  test("stacks the part behind its own skin so a tier can stop after any layer", async () => {
    const { layerFur, trimFur, FUR_SHELLS, SHELLS_FOR } = await import("../client/src/scene/fur");
    const THREE = await import("../client/node_modules/three");
    const part = new THREE.SphereGeometry(1, 6, 4), corners = part.index!.count, vertices = part.getAttribute("position").count;
    const fur = layerFur(part);
    expect(fur.getAttribute("position").count).toBe(vertices * (FUR_SHELLS + 1));
    expect(Array.from(fur.index!.array.slice(0, corners))).toEqual(Array.from(part.index!.array));
    expect(fur.getAttribute("furLayer").getX(vertices * FUR_SHELLS)).toBe(FUR_SHELLS);
    trimFur(fur, SHELLS_FOR.low);
    expect(fur.drawRange.count).toBe(corners);
    trimFur(fur, SHELLS_FOR.high);
    expect(fur.drawRange.count).toBe(fur.index!.count);
  });
  test("mammals, birds and bare-skinned animals get different coverings", async () => {
    const { coveringFor, PELT, FEATHER, HIDE } = await import("../client/src/scene/toyShading");
    expect([coveringFor("fox"), coveringFor("penguin"), coveringFor("reptile")]).toEqual([PELT, FEATHER, HIDE]);
  });
  test("a point without a surface direction cannot turn into an invalid colour", async () => {
    // One such pixel used to spread through the bloom and black out whole frames on Apple graphics.
    const THREE = await import("../client/node_modules/three");
    const { applyToyShading, PELT, FEATHER, HIDE, CLOTH } = await import("../client/src/scene/toyShading");
    for (const roughness of [PELT, FEATHER, HIDE, CLOTH]) {
      const material = new THREE.MeshStandardMaterial({ roughness });
      applyToyShading(material as never);
      const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
      material.onBeforeCompile(shader as never, null as never);
      expect(shader.fragmentShader).toContain("if (facingBits < 0x2edbe6ffu || facingBits >= 0x7f800000u) normal = normalize(vViewPosition);");
      expect(shader.fragmentShader).toContain("if (bentLength > 1e-20) normal = bent * inversesqrt(bentLength);");
      expect(shader.fragmentShader).not.toMatch(/normalize\(\s*abs\(det\)/);
    }
  });
});

describe("match-day dressing", () => {
  test("nobody in the stands sits in front of the banner", async () => {
    const { buildSpectators, MAX_SPECTATORS } = await import("../client/src/scene/stadium/spectatorGeometry");
    const { sampleBowlPath, layoutBowlTiers } = await import("../client/src/scene/stadium/bowlGeometry");
    const { stadiumSpec } = await import("../client/src/state/stadiums");
    const spec = stadiumSpec(0), banner = { position: [0, 13.6, -94] as const, rotationY: 0, width: 40, height: 8 };
    const args = [spec.crowd!, sampleBowlPath("oval"), layoutBowlTiers(spec.bowl), "#ffffff", ["#885522"], 1] as const;
    const blocking = (geometry: { getAttribute(name: string): { count: number; getX(i: number): number; getY(i: number): number; getZ(i: number): number } }) => {
      const center = geometry.getAttribute("center");
      return Array.from({ length: center.count }, (_, i) => i).filter(i => Math.abs(center.getX(i)) < 20 && center.getZ(i) > -94 && center.getZ(i) < 0 && center.getY(i) + 1.5 > 9.6 && center.getY(i) < 17.6).length;
    };
    expect(blocking(buildSpectators(...args).geometry)).toBeGreaterThan(0);
    const cleared = buildSpectators(...args, banner);
    expect(blocking(cleared.geometry)).toBe(0);
    expect(cleared.count).toBeGreaterThan(2000);
    expect(cleared.count).toBeLessThanOrEqual(MAX_SPECTATORS);
  });
});

describe("slow machines", () => {
  test("only processor-drawn pictures are recognised as software", async () => {
    const { isSoftwareRenderer } = await import("../client/src/state/quality");
    expect(isSoftwareRenderer("ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)")).toBe(true);
    expect(isSoftwareRenderer("ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)")).toBe(false);
  });
  test("a run of stalled frames steps the picture down, one-off hitches do not", async () => {
    const { SlowFrameMonitor } = await import("../client/src/state/quality");
    const hitchy = new SlowFrameMonitor();
    expect(Array.from({ length: 60 }, (_, i) => hitchy.sample(i % 4 ? .016 : .6)).some(Boolean)).toBe(false);
    const stalled = new SlowFrameMonitor();
    expect(Array.from({ length: 8 }, () => stalled.sample(.7)).filter(Boolean)).toHaveLength(1);
  });
});

describe("goal celebrations", () => {
  test("team-mates side by side celebrate differently and scorers get a big one", async () => {
    const { HERO, HERO_WINGS, routineFor, ROUTINES } = await import("../client/src/scene/celebrationRoutine");
    expect(new Set(Array.from({ length: 6 }, (_, id) => routineFor(id, false))).size).toBe(ROUTINES.length);
    for (let id = 0; id < 20; id++) expect(HERO).toContain(routineFor(id, true));
    for (let id = 0; id < 20; id++) expect(HERO_WINGS).toContain(routineFor(id, true, true));
    expect(HERO).toContain(routineFor(Number.NaN, true));
  });
  test("every routine stays on or above the grass, bends joints the right way and leaves nothing behind", async () => {
    const { createCelebrationRoutine, ROUTINES, SOLOS, writeCelebrationRoutine } = await import("../client/src/scene/celebrationRoutine");
    const pose = createCelebrationRoutine();
    for (const name of [...ROUTINES, ...SOLOS, "lift"] as const) for (const wide of [false, true]) for (let t = 0; t < 8; t += .05) {
      writeCelebrationRoutine(name, t, wide, pose);
      const label = `${name} ${t.toFixed(2)}`;
      expect(Object.values(pose).every(Number.isFinite), label).toBe(true);
      expect(pose.hop, label).toBeGreaterThanOrEqual(0);
      expect(pose.hop, label).toBeLessThan(1);
      expect(Math.max(pose.kneeL, pose.kneeR), label).toBeLessThanOrEqual(1e-9);
      expect(Math.max(pose.outL, pose.outR), label).toBeLessThan(Math.PI);
      if (name !== "knee-slide") expect(pose.kneel, label).toBe(0);
    }
  });
});

describe("running styles", () => {
  test("every athlete and official has one, wings waddle and neighbours differ", async () => {
    const { gaitFor, GAITS } = await import("../client/src/scene/gait");
    for (const id of [-7, -2, -1, 0, 1, 2, 500, Number.NaN]) for (const wide of [false, true]) expect(GAITS[gaitFor(id, wide)], `id ${id}`).toBeDefined();
    expect(gaitFor(4, true)).toBe(1);
    expect(new Set([10, 11, 12].map(id => gaitFor(id, false))).size).toBe(3);
  });
});

describe("goalkeeper dive", () => {
  test("hands lead the way in every direction, above the grass, and odd input stays finite", async () => {
    const THREE = await import("../client/node_modules/three");
    const { writeKeeperDive } = await import("../client/src/scene/keeperDive");
    const rotation = new THREE.Quaternion(), position = new THREE.Vector3(), up = new THREE.Vector3();
    for (let heading = -Math.PI; heading <= Math.PI; heading += .2) for (const left of [1, .5, 0]) {
      writeKeeperDive(heading, left, .74, rotation, position);
      up.set(0, 1, 0).applyQuaternion(rotation);
      expect(up.x * Math.cos(heading) + up.z * Math.sin(heading), `heading ${heading}`).toBeGreaterThan(.9);
      expect(up.y).toBeGreaterThan(0);
      expect(position.y).toBeGreaterThan(.4);
      expect(rotation.length()).toBeCloseTo(1, 5);
    }
    writeKeeperDive(Number.NaN, Number.NaN, .74, rotation, position);
    expect([rotation.x, rotation.y, rotation.z, rotation.w, position.x, position.y, position.z].every(Number.isFinite)).toBe(true);
  });
  test("the body gives way until the camera sees the ball beside the face, even when one vector is reused", async () => {
    const THREE = await import("../client/node_modules/three");
    const { clearOfBall } = await import("../client/src/scene/keeperDive");
    const head = new THREE.Vector3(10, 1, 4), lens = new THREE.Vector3(0, .6, .8), axis = new THREE.Vector3(-1, .2, 0).normalize();
    for (const [x, y, z] of [[9.6, 1.2, 4.2], [10.2, 1.5, 4.8], [10, 1, 4]]) {
      const at = new THREE.Vector3(x, y, z), ball = at.clone();
      clearOfBall(head, at, lens, axis, 1.4, at);
      const seen = head.clone().add(at).sub(ball);
      seen.addScaledVector(lens, -seen.dot(lens));
      expect(seen.length()).toBeCloseTo(1.4, 4);
      expect(at.x).toBeGreaterThan(0);
      expect(at.y).toBe(0);
    }
    expect(clearOfBall(head, new THREE.Vector3(2, 1, 4), lens, axis, 1.4, new THREE.Vector3()).length()).toBe(0);
    expect(clearOfBall(head, new THREE.Vector3(9.8, 1, 4), axis, axis, 1.4, new THREE.Vector3()).toArray().every(Number.isFinite)).toBe(true);
  });
});

describe("reaction to a save", () => {
  test("takes a beat, peaks, and always lets go", async () => {
    const { saveMood } = await import("../client/src/scene/match/strike");
    for (let id = 0; id < 8; id++) {
      expect(saveMood(60, id)).toBe(0);
      expect(saveMood(600, id)).toBe(1);
      expect(saveMood(1600, id)).toBe(0);
    }
    expect(saveMood(Number.NaN, 1)).toBe(0);
    expect(saveMood(1e12, 1)).toBe(0);
  });
});

describe("trophy lift", () => {
  const player = (id: number, team: number, slot: number, goals = 0) => ({ id, team, slot, goals });
  const roster = [player(1, 0, 0), player(2, 0, 1), player(3, 0, 2, 1), player(4, 1, 0), player(5, 1, 1, 2), player(6, 1, 2)];
  test("goes to the winners' top scorer, and only once the match is won", async () => {
    const { champion } = await import("../client/src/scene/match/champion");
    expect(champion(5, 1, 0, roster)?.id).toBe(3);
    expect(champion(5, 0, 2, roster)?.id).toBe(5);
    expect(champion(5, 2, 2, roster)).toBeNull();
    for (const phase of [0, 1, 2, 3, 4]) expect(champion(phase, 3, 0, roster), `phase ${phase}`).toBeNull();
  });
  test("prefers an outfielder over the keeper unless the keeper scored or stands alone", async () => {
    const { champion } = await import("../client/src/scene/match/champion");
    expect(champion(5, 1, 0, [player(1, 0, 0), player(2, 0, 1), player(3, 0, 2)])?.id).toBe(2);
    expect(champion(5, 1, 0, [player(1, 0, 0, 1), player(2, 0, 1)])?.id).toBe(1);
    expect(champion(5, 1, 0, [player(1, 0, 0)])?.id).toBe(1);
    expect(champion(5, 1, 0, [player(4, 1, 0)])).toBeNull();
  });
});

describe("pitch surroundings", () => {
  test("stands and boards leave every pitch corner clear", async () => {
    const { buildLedBoards } = await import("../client/src/scene/match/ledBoards");
    const { BOWL, ovalPoint } = await import("../client/src/scene/stadium/geometry");
    const { stadiumFit } = await import("../client/src/scene/stadium/stadiumFit");
    for (const size of [5, 7, 11]) {
      const pitch = pitchGeometry(size), [fitX, , fitZ] = stadiumFit(pitch);
      const outside = (x: number, z: number, by: number) => Math.abs(x) > pitch.halfX + by || Math.abs(z) > pitch.halfZ + by;
      for (let i = 0; i < 256; i++) {
        const [x, z] = ovalPoint(i / 256 * Math.PI * 2);
        expect(outside(x * fitX, z * fitZ, 3), `${size} stand ${i}`).toBe(true);
      }
      expect(BOWL.x * fitX).toBeGreaterThan(pitch.halfX);
      const boards = buildLedBoards(pitch).face.getAttribute("position");
      for (let i = 0; i < boards.count; i++) expect(outside(boards.getX(i), boards.getZ(i), .8), `${size} board ${i}`).toBe(true);
    }
  });
  test("advertising rolls through every set and rests on each", async () => {
    const { LED_SETS, ledOffset, ledPanels } = await import("../client/src/scene/match/ledBoards");
    expect(ledPanels({ home: "#ffffff", accent: "#000000", name: "Brazil" }).length % LED_SETS).toBe(0);
    const resting = new Set(Array.from({ length: LED_SETS }, (_, i) => ledOffset(i * 9 + 5).toFixed(3)));
    expect(resting.size).toBe(LED_SETS);
    expect(ledOffset(5)).toBeCloseTo(ledOffset(LED_SETS * 9 + 5));
  });
});
