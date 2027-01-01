import { describe, test, expect } from 'bun:test';
import * as THREE from 'three';
import { ellipseProfile, BOWL, buildBowl, triangleCount } from '../src/scene/stadium/geometry';
import { buildEnvironment, buildGround, buildSky, buildWater } from '../src/scene/stadium/environment';
import { buildCrowd, buildFlags } from '../src/scene/stadium/crowdGeometry';
import { measureStadium } from '../src/scene/stadium/Stadium';
import { buildNationalDetails } from '../src/scene/stadium/nationalDetailGeometry';
import { sampleBowlPath, layoutBowlTiers } from '../src/scene/stadium/bowlGeometry';
import { stadiumSpec } from '../src/state/stadiums';

const generated = () => [buildBowl(),buildEnvironment(),buildSky(),buildWater(),buildCrowd('#ffcc00','#168533','#cc0000',['#b58350']).geometry,buildFlags()];
describe('Brazil procedural stadium', () => {
  test('continuous ellipse closes its last bay onto the first exactly', () => {
    const g=ellipseProfile([[0,1],[3,4]],16),p=g.attributes.position;
    expect(triangleCount(g)).toBe(32);
    for(let axis=0;axis<3;axis++) {
      expect(p.array[(p.count-1)*3+axis]).toBe(p.array[axis]);
      expect(p.array[(p.count-2)*3+axis]).toBe(p.array[3+axis]);
    }
    g.dispose();
  });
  test('pitch corners and goal depths stay within the inner bowl ellipse', () => {
    for(const [x,z] of [[80,50],[87,9],[-80,-50],[-87,-9]]) expect(x*x/BOWL.x**2+z*z/BOWL.z**2).toBeLessThan(1);
  });
  test('all procedural attributes and bounds are finite', () => {
    for(const g of generated()) {
      for(const attr of Object.values(g.attributes)) expect(Array.from(attr.array).every(Number.isFinite)).toBe(true);
      g.computeBoundingSphere();expect(Number.isFinite(g.boundingSphere.radius)).toBe(true);g.dispose();
    }
  // This exhaustive attribute walk takes about 9s when concurrent builds contend for the CPU.
  }, 15_000);
  test('entire stadium budget includes all 1024 replacement spectators and flags', () => {
    const geometries=generated();
    const spec=stadiumSpec(0);
    geometries.push(buildNationalDetails(spec.details,sampleBowlPath('oval'),layoutBowlTiers(spec.bowl)));
    const group=new THREE.Group();
    for(const [i,g] of geometries.entries()) { const m=new THREE.Mesh(g,new THREE.MeshBasicMaterial());m.name=`part${i}`;group.add(m); }
    // Actual simple primitives used by Stadium: ground,
    // 18 water glint quads merged into one call, and a two-triangle tifo.
    for(const [i,g] of [buildGround(),new THREE.PlaneGeometry(1,1,18,1),new THREE.PlaneGeometry()].entries()) {
      const m=new THREE.Mesh(g,new THREE.MeshBasicMaterial());m.name=`simple${i}`;group.add(m);
    }
    const metrics=measureStadium(group);
    expect(metrics.triangles).toBeLessThanOrEqual(15000);expect(metrics.calls).toBeLessThanOrEqual(25);
    expect(triangleCount(geometries[4])).toBe(1024*6);
    group.traverse(o=>{if(o instanceof THREE.Mesh){o.geometry.dispose();o.material.dispose();}});
  });
  test('metric counts transparent double-sided extra pass and instances', () => {
    const g=new THREE.PlaneGeometry(),m=new THREE.MeshBasicMaterial({transparent:true,side:THREE.DoubleSide});
    const mesh=new THREE.InstancedMesh(g,m,10);
    expect(measureStadium(mesh).triangles).toBe(40);expect(measureStadium(mesh).calls).toBe(2);
    m.forceSinglePass=true;expect(measureStadium(mesh).triangles).toBe(20);expect(measureStadium(mesh).calls).toBe(1);
    g.dispose();m.dispose();
  });
});
