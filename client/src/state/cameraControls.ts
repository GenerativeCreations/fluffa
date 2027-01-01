// Orbitable broadcast camera state, shared between the R3F scene (which reads it each
// frame) and the input handler (which rotates WASD by the current yaw so controls stay
// screen-relative). Plain module — no React.

import * as THREE from "three";

export const CAM_FOV = 30;
export const YAW0 = 0; // main-stand view: goals left and right, like a televised match
export const PITCH0 = 0.33; // ~19°: high enough to read the space between players

const PITCH_MIN = 0.16; // ~9° — pitchside
const PITCH_MAX = 1.28; // ~73° — near top-down
const ZOOM_MIN = 6; // fully out: the whole pitch
const ZOOM_MAX = 30; // fully in: close on the action
const ZOOM0 = 12.8; // about a third of a 5v5 pitch across: team-mates to pass to stay in the picture
const DISTANCE_AT_ZOOM_1 = 585;

/** Zoom keeps its established 6–30 control range; the camera turns it into a distance. */
export function cameraDistance(zoom: number, aspect = 16 / 9) {
  // Portrait phones need more room to keep the same width of play in view.
  return DISTANCE_AT_ZOOM_1 / zoom * Math.max(1, Math.min(1.5, Math.sqrt(1.25 / aspect)));
}

const state = { yaw: YAW0, pitch: PITCH0, zoom: ZOOM0 };

export function getCam() {
  return state;
}

// Set by resetCam(), consumed by the camera rig next frame: snap the follow pivot
// straight onto the target instead of easing, so a drifted view recovers instantly.
let recenter = false;
export function consumeRecenter(): boolean {
  const v = recenter;
  recenter = false;
  return v;
}

/** Drag-orbit: spin yaw a full 360°, tilt pitch within clamps. */
function notifyCameraChange() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event("fluffa-recompute"));
}

export function orbit(dYaw: number, dPitch: number) {
  state.yaw -= dYaw;
  state.pitch = THREE.MathUtils.clamp(state.pitch + dPitch, PITCH_MIN, PITCH_MAX);
  notifyCameraChange();
}

/** Wheel / buttons: zoom within clamps (so you can't zoom out into the void). */
export function zoomBy(delta: number) {
  state.zoom = THREE.MathUtils.clamp(state.zoom + delta, ZOOM_MIN, ZOOM_MAX);
}

export function resetCam() {
  state.yaw = YAW0;
  state.pitch = PITCH0;
  state.zoom = ZOOM0;
  recenter = true;
  notifyCameraChange();
}

/** Unit direction from the follow pivot to the camera for the current yaw/pitch. */
export function camDirection(out: THREE.Vector3): THREE.Vector3 {
  const cp = Math.cos(state.pitch);
  return out.set(Math.sin(state.yaw) * cp, Math.sin(state.pitch), Math.cos(state.yaw) * cp);
}

/**
 * Near plane that slices away whatever stands between the camera and the closest touchline,
 * so the camera can sit inside the main stand without looking through its seats.
 */
export function cutawayNear(distance: number, yaw: number, pitch: number, halfX: number, halfZ: number, pivotX: number, pivotZ: number) {
  const dx = Math.sin(yaw), dz = Math.cos(yaw);
  const reach = Math.abs(dx) * (halfX + 5) + Math.abs(dz) * (halfZ + 5) - pivotX * dx - pivotZ * dz;
  return Math.max(1, distance - reach * Math.cos(pitch) - 5 * Math.sin(pitch));
}
