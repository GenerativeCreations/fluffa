import * as THREE from "three";
import { BOWL, TAU, UPPER_START, UPPER_Y, hash } from "./geometry";

/** Six-triangle animal silhouettes; all spectators, including ears, count toward the stadium budget. */
export function buildCrowd(home: string, accent: string, away: string, furs: string[]) {
  const positions:number[]=[],centers:number[]=[],colors:number[]=[],angles:number[]=[],ultras:number[]=[];
  let count=0;
  const quad=[-.55,0, .55,0, .55,1, -.55,0, .55,1, -.55,1];
  const head=[-.48,1, .48,1, .48,1.85, -.48,1, .48,1.85, -.48,1.85];
  const ears=[-.45,1.8, -.4,2.3, -.1,1.8, .1,1.8, .4,2.3, .45,1.8];
  for(let tier=0;tier<2;tier++) for(let row=0;row<BOWL.rows;row++) for(let seat=0;seat<128;seat++) {
    const angle=(seat+.5)/128*TAU;
    const radial=(tier?UPPER_START:0)+(row+.48)*BOWL.rowDepth;
    const y=(tier?UPPER_Y:BOWL.base)+row*BOWL.rise;
    const x=(BOWL.x+radial)*Math.cos(angle),z=(BOWL.z+radial)*Math.sin(angle);
    const section=Math.floor(seat/8),isAway=section===1 || section===2,isUltras=seat>=72&&seat<120;
    const shirt=new THREE.Color(isAway?away:(section%4===0 || (isUltras&&row%2===0)?accent:home));
    const fur=new THREE.Color(furs[(seat+row)%furs.length]);
    const size=.85+hash(seat*3+row+11)*.3;
    for(const [vertices,color] of [[quad,shirt],[head,fur],[ears,fur]] as const) for(let v=0;v<vertices.length;v+=2) {
      positions.push(vertices[v]*size,vertices[v+1]*size,0);
      centers.push(x,y+.1,z);colors.push(color.r,color.g,color.b);angles.push(angle);ultras.push(isUltras?1:0);
    }
    count++;
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute("position",new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute("center",new THREE.Float32BufferAttribute(centers,3));
  geometry.setAttribute("color",new THREE.Float32BufferAttribute(colors,3));
  geometry.setAttribute("angle",new THREE.Float32BufferAttribute(angles,1));
  geometry.setAttribute("ultras",new THREE.Float32BufferAttribute(ultras,1));
  return {geometry,count};
}

export function buildFlags() {
  const positions:number[]=[],colors:number[]=[],centers:number[]=[],angles:number[]=[];
  const tri=(coords:number[],color:string,center:number[],angle:number)=>{
    const c=new THREE.Color(color);
    for(let i=0;i<coords.length;i+=2){positions.push(coords[i],coords[i+1],0);colors.push(c.r,c.g,c.b);centers.push(...center);angles.push(angle);}
  };
  for(let i=0;i<32;i++) {
    const angle=i/32*TAU;
    const radial=UPPER_START+BOWL.rows*BOWL.rowDepth+3;
    const center=[(BOWL.x+radial)*Math.cos(angle),UPPER_Y+BOWL.rows*BOWL.rise+6,(BOWL.z+radial)*Math.sin(angle)];
    tri([0,0,4,0,4,2.6,0,0,4,2.6,0,2.6],"#178b50",center,angle);
    tri([.45,1.3,2,.25,3.55,1.3,.45,1.3,3.55,1.3,2,2.35],"#f5cf3c",center,angle);
    // Blue center diamond intentionally keeps the far-away flag to six triangles.
    tri([1.3,1.3,2,.7,2.7,1.3,1.3,1.3,2.7,1.3,2,1.9],"#315c9a",center,angle);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute("position",new THREE.Float32BufferAttribute(positions,3));g.setAttribute("center",new THREE.Float32BufferAttribute(centers,3));g.setAttribute("color",new THREE.Float32BufferAttribute(colors,3));g.setAttribute("angle",new THREE.Float32BufferAttribute(angles,1));
  return g;
}
