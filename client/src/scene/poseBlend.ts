import * as THREE from "three";

export type PoseKind = "stand" | "run" | "jockey" | "slide" | "dive" | "down" | "cheer" | "emote" | "beaten";

/** Seconds to ease out of one pose and into the next. Lunges are quick, getting up takes a moment. */
export function blendSeconds(from: PoseKind, to: PoseKind) {
  if (to === "slide" || to === "dive") return .09;
  if (to === "down") return .13;
  if (from === "down") return .4;
  if (from === "slide" || from === "dive") return .28;
  return to === "stand" || from === "stand" ? .2 : .15;
}

interface Joint { object: THREE.Object3D; turn: THREE.Quaternion; angles: THREE.Euler; place: THREE.Vector3; shownTurn: THREE.Quaternion; shownPlace: THREE.Vector3 }

/**
 * Cross-fades a whole body between poses. Each frame the animation writes the pose it wants;
 * this keeps what was last on screen and, when the kind of pose changes, eases from there.
 * The wanted pose is put back before the next frame, so the animation never sees the blend. It goes back as
 * the angles that were written: worked out again from the turn, anything past a quarter turn comes back as a
 * different set of angles, and a pose that then changes only one of them leaves the joint upside down.
 */
export function createPoseBlend() {
  const joints: Joint[] = [];
  let kind: PoseKind | null = null, left = 0, total = 0, gone = 1, blended = false;
  return {
    /** Undo last frame's blend. Call before writing the new pose. */
    begin() {
      if (!blended) return;
      for (const joint of joints) { joint.object.rotation.copy(joint.angles); joint.object.position.copy(joint.place); }
      blended = false;
    },
    /** Take the pose just written and show it, or a step towards it. */
    finish(next: PoseKind | null, dt: number, parts: readonly (THREE.Object3D | null)[]) {
      if (next === null) { kind = null; left = 0; return; }
      if (!joints.length || parts.some((part, i) => part !== joints[i]?.object)) {
        // First sight of this body, or its model was swapped: start from the pose itself.
        if (parts.some(part => !part)) return;
        joints.length = 0;
        for (const part of parts) joints.push({ object: part!, turn: part!.quaternion.clone(), angles: part!.rotation.clone(), place: part!.position.clone(), shownTurn: part!.quaternion.clone(), shownPlace: part!.position.clone() });
        kind = next; left = 0;
        return;
      }
      if (kind !== null && kind !== next) {
        left = total = blendSeconds(kind, next);
        gone = 0;
      }
      kind = next;
      left = Math.max(0, left - dt);
      const step = left > 0 ? THREE.MathUtils.smoothstep(1 - left / total, 0, 1) : 1;
      // Each frame covers its share of what is left from wherever the joint is now. Measured from where the blend
      // began, two poses half a turn apart could swap their shorter way round and whip the body across.
      const share = step < 1 ? (step - gone) / (1 - gone) : 1;
      gone = step;
      for (const joint of joints) {
        const { object } = joint;
        if (step < 1) {
          joint.turn.copy(object.quaternion); joint.angles.copy(object.rotation); joint.place.copy(object.position);
          object.quaternion.slerpQuaternions(joint.shownTurn, joint.turn, share);
          object.position.lerpVectors(joint.shownPlace, joint.place, share);
        }
        joint.shownTurn.copy(object.quaternion); joint.shownPlace.copy(object.position);
      }
      blended = step < 1;
    },
  };
}

/** Radians of stride per second. Added up frame by frame, so a change of pace never skips a step. */
export const cadence = (speed: number) => 5.6 + Math.min(speed, 24) * .58;
