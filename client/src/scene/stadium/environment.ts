import * as THREE from "three";
import { GeometryBatch, hash, TAU } from "./geometry";

function leafGeometry() {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([0,0,0, 1.8,.35,.45, 4,-.8,0, 0,0,0, 4,-.8,0, 1.8,.05,-.45],3));
  g.computeVertexNormals();
  return g;
}

export function buildEnvironment() {
  const batch = new GeometryBatch();
  // Successively paler hill silhouettes, kept beyond the bowl and out of the bay.
  const hills: [number,number,number,number,number,string][] = [
    [-270,-40,48,66,39,"#628476"],[-90,-270,36,93,42,"#749786"],[70,-270,43,92,46,"#6c9380"],
    [198,-178,29,65,50,"#658c77"],[-180,132,18,54,40,"#477a56"],
    [-154,20,19,37,55,"#326b48"],[182,12,25,42,62,"#437c4f"],
    [62,-194,31,72,51,"#547b4b"],[-28,-170,22,48,35,"#386e44"],
  ];
  for (const [x,z,h,sx,sz,color] of hills) batch.add(new THREE.SphereGeometry(1,8,4),color,[x,-3,z],[sx,h,sz]);
  // Sugarloaf and Urca emerge from Guanabara water instead of floating over a plain.
  batch.add(new THREE.SphereGeometry(1,10,6),"#64877c",[-195,18,-185],[27,51,25]);
  batch.add(new THREE.SphereGeometry(1,8,5),"#4f7c66",[-154,9,-208],[26,35,26]);
  // A tiny Christ silhouette on a separate inland peak; mountain, plinth and statue connect.
  batch.box([-270,46,-40],[2,4,2],"#d4d4bc");
  batch.box([-270,50,-40],[1,5,1],"#f4e7c9");
  batch.box([-270,51,-40],[6,.8,.8],"#f4e7c9");
  // A colorful settlement cascades down the curved hillside, with irregular lanes between blocks.
  const colors = ["#ef956e","#e8c17a","#70a4a0","#cf8097","#efcfaa","#91ae8b"];
  for (let i=0;i<48;i++) {
    const col=i%8, row=Math.floor(i/8);
    const x=18+col*10+(row%2)*3+(hash(i+20)-.5)*8;
    const z=-153-row*7.4+(hash(i+35)-.5)*5;
    const h=Math.sqrt(Math.max(0,1-((x-62)/72)**2-((z+194)/51)**2))*31-3;
    const size=3.1+hash(i+50)*2.2, height=3+hash(i+80)*3.5;
    batch.box([x,h+height/2,z],[size,height,size*.9],colors[Math.floor(hash(i+101)*colors.length)],[0,(hash(i+132)-.5)*.5,0]);
    if (i%3===0) batch.box([x,h+height+.15,z],[size+.5,.35,size+.5],"#c9bda4");
    batch.box([x,h+height*.65,z+size*.46],[size*.3,.65,.08],"#f4e6c7");
  }
  // Palm groves: distinct clearings between clusters; five varied, leaning palms per grove.
  const clusters: [number,number][] = [[-132,-95],[-58,-147],[118,-127],[163,-20],[64,143],[-124,113]];
  for (let cluster=0;cluster<clusters.length;cluster++) for (let j=0;j<5;j++) {
    const i=cluster*5+j, [cx,cz]=clusters[cluster];
    const a=hash(i+4)*TAU, r=hash(i+33)*13;
    const x=cx+Math.cos(a)*r,z=cz+Math.sin(a)*r;
    const height=8+hash(i+65)*6, lean=.12+hash(i+91)*.2, turn=hash(i+99)*TAU;
    // A tilted trunk meets a crown offset by the same lean (no detached lollipop).
    const dx=Math.cos(turn)*Math.sin(lean)*height,dz=Math.sin(turn)*Math.sin(lean)*height;
    const trunk=new THREE.CylinderGeometry(.22,.55,height,5);
    const axis=new THREE.Vector3(dx,Math.cos(lean)*height,dz).normalize();
    trunk.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),axis));
    batch.add(trunk,"#87623c",[x+dx/2,Math.cos(lean)*height/2,z+dz/2]);
    const top:[number,number,number]=[x+dx,Math.cos(lean)*height,z+dz];
    for (let k=0;k<5;k++) {
      const scale=.85+hash(i*7+k)*.5;
      batch.add(leafGeometry(),k%2 ? "#3f813f":"#276d3e",top,[scale,scale,scale],[0,k/5*TAU+turn,0]);
    }
  }
  // Low-contrast grass/earth clearings break up the flat ground without individual draws.
  for (let i=0;i<12;i++) {
    const a=i/12*TAU, x=Math.cos(a)*(165+hash(i+220)*45), z=Math.sin(a)*(125+hash(i+240)*42);
    batch.add(new THREE.CircleGeometry(1,8),i%3===0 ? "#6f8258" : "#48794d",[x,-.24,z],[15+hash(i+260)*20,11+hash(i+280)*12,1],[-Math.PI/2,0,a]);
  }
  // Facade-to-land transitions: a few stone path spokes and low-saturation ground patches.
  for (const [x,z,rot] of [[160,65,.45],[-155,60,-.45],[70,139,.15]]) batch.box([x,-.09,z],[42,.04,5],"#929b76",[0,rot,0]);
  return batch.finish();
}

export function buildGround() {
  // Extend the foreground beyond every proof/gameplay view; only the distant horizon terminates.
  const shape=new THREE.Shape();
  [[-1200,600],[600,-1200],[1200,1200],[-1200,1200]].forEach(([x,z],i)=>i?shape.lineTo(x,-z):shape.moveTo(x,-z));
  shape.closePath();
  const g=new THREE.ShapeGeometry(shape);g.rotateX(-Math.PI/2);g.translate(0,-.3,0);return g;
}

export function buildWater() {
  const shape=new THREE.Shape();
  [[-360,-240],[-240,-360],[20,-360],[-40,-220],[-100,-155],[-240,-82],[-390,-110]].forEach(([x,z],i)=>i?shape.lineTo(x,-z):shape.moveTo(x,-z));
  shape.closePath();
  const g=new THREE.ShapeGeometry(shape);
  g.rotateX(-Math.PI/2);
  g.translate(0,-.13,0);
  return g;
}

/** Plain dome; the sky material paints everything on it. */
export function buildSky() {
  return new THREE.SphereGeometry(1100,24,12);
}
