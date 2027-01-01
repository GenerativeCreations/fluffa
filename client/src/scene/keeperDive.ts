import * as THREE from "three";

const across = new THREE.Vector3(), chest = new THREE.Vector3(), side = new THREE.Vector3(), basis = new THREE.Matrix4();

/**
 * Lays a goalkeeper out in full flight: head and gloves lead the way they travel, the chest opens towards the camera.
 * `heading` is the direction of travel relative to where the athlete faces, `lens` the bearing of the camera in the same terms, `left` runs from 1 at take-off to 0 on landing.
 */
export function writeKeeperDive(heading: number, left: number, hip: number, rotation: THREE.Quaternion, position: THREE.Vector3, lens = NaN) {
  const flight = Math.min(1, Math.max(0, Number.isFinite(left) ? left : 0)), angle = Number.isFinite(heading) ? heading : 0;
  const climb = .1 + flight * .3;
  across.set(Math.cos(angle) * Math.cos(climb), Math.sin(climb), Math.sin(angle) * Math.cos(climb));
  // Chest to the camera and a little to the sky, so a save shows a face and a shirt instead of a back.
  // The more the dive runs straight at the lens or away from it, the more the belly turns to the grass: on
  // its back the chin-up head would hang upside down. With no camera the chest faces play.
  const bearing = Number.isFinite(lens) ? lens : 0, broadside = Math.abs(Math.sin(bearing - angle));
  chest.set(Math.cos(bearing), 0, Math.sin(bearing));
  chest.addScaledVector(across, -chest.dot(across));
  chest.y = broadside * .35 - (1 - broadside);
  chest.addScaledVector(across, -chest.dot(across));
  chest.normalize();
  side.crossVectors(chest, across);
  rotation.setFromRotationMatrix(basis.makeBasis(chest, across, side));
  position.copy(across).multiplyScalar(-hip * 1.15);
  position.y += .95 + Math.sin(flight * Math.PI) * .5;
}

const gap = new THREE.Vector3(), back = new THREE.Vector3();
/**
 * How far to draw the diving body back so the ball meets the gloves in front of the head instead of covering the face.
 * All in world space: `head` and `ball` are centres, `toLens` points at the camera, `axis` is the direction of the dive and `clear` the room the picture needs between them.
 * The answer fades in as the ball arrives and is written to `out`.
 */
export function clearOfBall(head: THREE.Vector3, ball: THREE.Vector3, toLens: THREE.Vector3, axis: THREE.Vector3, clear: number, out: THREE.Vector3) {
  // Only what the camera sees counts: a ball between the head and the lens hides the eyes however far apart they are.
  gap.subVectors(head, ball); const range = gap.length();
  out.set(0, 0, 0);
  gap.addScaledVector(toLens, -gap.dot(toLens));
  back.copy(axis).multiplyScalar(-1).addScaledVector(toLens, axis.dot(toLens)); back.y = 0;
  if (!(back.lengthSq() > .02) || !(gap.lengthSq() < clear * clear)) return out;
  back.normalize();
  // Moving along the grass covers less ground in the picture the more it points at the lens.
  const along = gap.dot(back), shown = Math.max(.1, 1 - back.dot(toLens) ** 2);
  const slide = (Math.sqrt(Math.max(0, along * along + shown * (clear * clear - gap.lengthSq()))) - along) / shown;
  return out.copy(back).multiplyScalar(Math.min(2.4, Math.max(0, slide)) * (1 - THREE.MathUtils.smoothstep(range, clear * 1.2, clear * 2.4)));
}
