import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "../client/node_modules/three";
import { pitchGeometry, PITCH_VERSION } from "../client/src/state/pitchGeometry";
import { pitchFramingBounds, clampPitchFollow } from "../client/src/state/pitchFraming";
import { useGameStore } from "../client/src/state/gameStore";
import { drawMinimap } from "../client/src/scene/minimapDrawing";
import { buildPitchBoards } from "../client/src/scene/stadium/geometry";
import { buildBoardTrim } from "../client/src/scene/stadium/stadiumDecor";

const sizes = [5,7,11];
test("generated browser geometry agrees with executed Rust for every supported version; fallible Rust rejects every other byte pair", () => {
  const checked=Bun.spawnSync([process.execPath,"scripts/generate-pitch-geometry.ts","--check"],{cwd:fileURLToPath(new URL("..",import.meta.url))});
  expect(checked.exitCode).toBe(0);
  const dir=mkdtempSync(join(tmpdir(),"fluffa-pitch-"));
  try {
    const module=fileURLToPath(new URL("../server/src/pitch_geometry.rs",import.meta.url));
    const source=join(dir,"main.rs"), binary=join(dir,"pitch");
    writeFileSync(source,`#[path = ${JSON.stringify(module)}] mod pitch;\nfn main(){for size in 0..=u8::MAX{for v in 0..=u8::MAX{let supported=matches!(size,5|7|11)&&matches!(v,0|1);assert_eq!(pitch::try_pitch_geometry(size,v).is_some(),supported);}}for size in [5,7,11]{for v in [0,1]{let p=pitch::pitch_geometry(size,v);assert_eq!(Some(p),pitch::try_pitch_geometry(size,v));println!("{} {} {} {}",size,v,p.half_x,p.half_z);}}}`);
    const compiled=Bun.spawnSync([process.env.FLUFFA_RUSTC ?? "rustc",source,"-o",binary]);
    expect(compiled.stderr.toString()).toBe("");
    expect(compiled.exitCode).toBe(0);
    const run=Bun.spawnSync([binary]);expect(run.exitCode).toBe(0);
    for(const row of run.stdout.toString().trim().split("\n")) {
      const [size,version,x,z]=row.split(" ").map(Number);
      const geometry=pitchGeometry(size,version);
      expect([geometry.halfX,geometry.halfZ]).toEqual([x,z]);
    }
  } finally {rmSync(dir,{recursive:true,force:true});}
  for(const size of sizes) expect(pitchFramingBounds(pitchGeometry(size,0))).toMatchObject({width:160,depth:100});
  expect(sizes.map(size=>pitchFramingBounds(pitchGeometry(size)).width)).toEqual([108,128,160]);
  expect(()=>pitchGeometry(6)).toThrow();expect(()=>pitchGeometry(5,2)).toThrow();
}, 30_000);

test("minimap projects actual field corners and center identically for each format/version", () => {
  for(const size of sizes) for(const version of [0,PITCH_VERSION]) {
    const pitch=pitchGeometry(size,version), arcs:number[][]=[];
    const ctx={clearRect(){},fillRect(){},strokeRect(){},beginPath(){},moveTo(){},lineTo(){},stroke(){},fill(){},arc(...a:number[]){arcs.push(a);}} as unknown as CanvasRenderingContext2D;
    const sample=(key:string)=>({x:key==="p:1"?-pitch.halfX:key==="p:2"?pitch.halfX:0,
      z:key==="p:1"?-pitch.halfZ:key==="p:2"?pitch.halfZ:0,y:0,facing:0});
    const result=drawMinimap(ctx,168,108,[{id:1,team:0},{id:2,team:1}],1,sample,pitch);
    expect(arcs.map(a=>a.slice(0,2))).toEqual([[4,4],[164,104],[84,54]]);
    expect(result).toEqual({drawnPlayerIds:[1,2],controlledMarkers:1,ballMarkers:1});
  }
});

test("Brazil cuboids follow field edges while retaining approved dimensions and side palette", () => {
  for(const size of sizes) for(const version of [0,1]) {
    const pitch=pitchGeometry(size,version),g=buildPitchBoards(pitch);g.computeBoundingBox();
    expect(g.boundingBox!.max.x).toBeCloseTo(pitch.halfX+2+.225,4);
    expect(g.boundingBox!.max.z).toBeCloseTo(pitch.halfZ+2+.225,4);
    expect(g.boundingBox!.min.y).toBeCloseTo(0,5);expect(g.boundingBox!.max.y).toBeCloseTo(1.3,5);
    const p=g.getAttribute("position"), c=g.getAttribute("color");
    for(let i=0;i<p.count;i++) {
      const longSide=Math.abs(p.getZ(i))>pitch.halfZ+1;
      const expected=new THREE.Color(longSide?"#eebd30":"#147150");
      expect(c.getX(i)).toBeCloseTo(expected.r,5);expect(c.getY(i)).toBeCloseTo(expected.g,5);expect(c.getZ(i)).toBeCloseTo(expected.b,5);
    }
    g.dispose();
    const trim=buildBoardTrim("solid","#fff","#000",pitch);trim.computeBoundingBox();
    expect(trim.boundingBox!.max.x).toBeCloseTo(pitch.halfX+2,4);
    expect(trim.boundingBox!.max.z).toBeCloseTo(pitch.halfZ+2,4);trim.dispose();
  }
});

test("camera follow limits and store resets honor the replicated version", () => {
  for(const size of sizes) for(const version of [0,1]) {
    const pitch=pitchGeometry(size,version);
    expect(clampPitchFollow(pitch,1000,-1000)).toEqual({x:pitch.halfX,z:-pitch.halfZ});
    expect(clampPitchFollow(pitch,10,-10)).toEqual({x:10,z:-10});
  }
  for(const reset of ["resetMatchWorld","resetConnection","resetWorld"] as const) {
    useGameStore.setState({teamSize:7,geometryVersion:0});useGameStore.getState()[reset]();
    expect(useGameStore.getState().geometryVersion).toBe(PITCH_VERSION);
  }
});
