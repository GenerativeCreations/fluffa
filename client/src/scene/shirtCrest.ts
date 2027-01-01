import * as THREE from "three";
import type { Kit } from "../state/countries";
import { crestId } from "../state/crestOwner";
import { crestArt, FLAG_BOX } from "./crestArt";

const cache = new Map<string, THREE.CanvasTexture>();

/** The same badge as the scoreboard, embroidered on the chest. The flag appears as soon as its picture has loaded. */
export function shirtCrest(kit: Kit): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const key = `${crestId(kit)}|${kit.jersey}|${kit.shorts}|${kit.accent}`, known = cache.get(key);
  if (known) return known;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const g = canvas.getContext("2d");
  if (!g) return null;
  g.setTransform(2.6, 0, 0, 2.6, 12, 4);
  g.lineJoin = g.lineCap = "round";
  const art = crestArt(kit), shield = new Path2D(art.shield), emblem = new Path2D(art.emblem);
  const draw = (flag?: HTMLImageElement) => {
    g.save();
    g.clip(shield);
    g.fillStyle = kit.jersey; g.fillRect(0, 0, 40, 46);
    if (flag) g.drawImage(flag, FLAG_BOX.x, FLAG_BOX.y, FLAG_BOX.size, FLAG_BOX.size);
    if (!art.flag) {
      g.fillStyle = kit.shorts; g.fill(new Path2D(art.second));
      g.fillStyle = kit.accent; g.fill(new Path2D(art.third));
    }
    g.restore();
    g.strokeStyle = "#141b2b"; g.lineWidth = 5; g.stroke(shield);
    g.strokeStyle = "#ffffff"; g.lineWidth = 2.6; g.stroke(shield);
    if (art.flag) return;
    g.strokeStyle = "#141b2b"; g.lineWidth = 3.6; g.stroke(emblem);
    g.fillStyle = "#ffffff"; g.fill(emblem);
  };
  draw();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  if (art.flag) {
    const flag = new Image();
    flag.onload = () => { draw(flag); texture.needsUpdate = true; };
    flag.src = art.flag;
  }
  cache.set(key, texture);
  return texture;
}
