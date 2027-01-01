import assert from "node:assert/strict";
import { test } from "node:test";
import { InputState } from "../src/state/inputState";
import { PAD, choosePad, nextInDirection, padLabel, padMake, readLook, readPad } from "../src/state/gamepad";

const pad = (x: number, y: number, held: number[] = []) => ({
  axes: [x, y], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: held.includes(i), value: held.includes(i) ? 1 : 0 })),
});

test("a resting thumb never moves a player and a full push is full speed", () => {
  assert.deepEqual([readPad(pad(.12, -.1)).x, readPad(pad(.12, -.1)).y], [0, 0]);
  assert.ok(Math.abs(Math.hypot(readPad(pad(.7, .7)).x, readPad(pad(.7, .7)).y) - 1) < 1e-9);
  const gentle = readPad(pad(.4, 0)).x;
  assert.ok(gentle > .1 && gentle < .5, "a light push walks");
});

test("the d-pad steers too, at the same speed on the diagonal", () => {
  const { x, y } = readPad(pad(0, 0, [PAD.up, PAD.right]));
  assert.ok(x > 0 && y < 0 && Math.abs(Math.hypot(x, y) - 1) < 1e-9);
});

test("half-pulled triggers count and missing axes are harmless", () => {
  const half = { axes: [], buttons: Array.from({ length: 8 }, (_, i) => ({ pressed: false, value: i === PAD.sprint ? .6 : 0 })) };
  assert.ok(readPad(half).down.has(PAD.sprint));
  assert.equal(readPad(half).x, 0);
});

test("a controller shares the pitch with the keyboard without either erasing the other", () => {
  const input = new InputState();
  input.set("keyboard", { x: 1, z: 0, sprint: false });
  assert.equal(input.set("gamepad", { x: 0, z: 0, sprint: true }).x, 1);
  assert.equal(input.movement().sprint, true);
});

const device = (index: number, over: object = {}) => ({ index, connected: true, mapping: "standard", ...pad(0, 0), ...over });

const held = (...sets: number[][]) => new Map(sets.map((buttons, index) => [index, new Set(buttons)] as const));

test("the controller whose button was last pressed is the one that plays", () => {
  const first = device(0), second = device(1);
  assert.equal(choosePad([first, second], null, held()), first);
  const pressed = device(1, pad(0, 0, [PAD.pass]));
  assert.equal(choosePad([first, pressed], 0, held([], [])), pressed);
  assert.equal(choosePad([first, second], 1, held([], [PAD.pass])), second, "it stays after the button is let go");
  assert.equal(choosePad([first, null], 1, held([], [])), first, "and the other takes over when it is unplugged");
});

test("a wheel or adapter with something stuck neither moves the player nor takes over", () => {
  const stuck = device(0, { mapping: "", ...pad(-1, -1, [2]) }), real = device(1);
  assert.equal(choosePad([stuck], null, held([2])), null);
  assert.equal(choosePad([stuck, real], null, held()), real);
  assert.equal(choosePad([stuck, real], 1, held([2], [])), real);
  assert.equal(choosePad([device(0, { mapping: "", ...pad(0, 0, [2, 3]) }), real], 1, held([2], []))?.index, 0, "pressing one of its buttons says it is wanted");
});

test("buttons go by the names printed on that make of controller", () => {
  assert.equal(padLabel(0, padMake("Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e)")), "A");
  assert.equal(padLabel(0, padMake("DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)")), "✕");
  assert.equal(padLabel(0, padMake("Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)")), "B");
  assert.equal(padLabel(0, "xbox", false), "Button 1");
});

test("the camera stick rests in the middle and is only read where its axes are known", () => {
  const look = { ...device(0), axes: [0, 0, 1, 0] };
  assert.ok(Math.abs(readLook(look).x - 1) < 1e-9);
  assert.equal(readLook({ ...look, axes: [0, 0, .1, .1] }).x, 0);
  assert.equal(readLook({ ...look, mapping: "" }).x, 0);
});

test("a menu moves to the nearest control the way the stick is pushed", () => {
  const box = (left: number, top: number, width = 100, height = 40) => ({ left, top, right: left + width, bottom: top + height });
  const here = box(0, 0), boxes = [box(120, 0), box(0, 60), box(300, 50), box(0, 200)];
  assert.equal(nextInDirection(here, boxes, 1, 0), 0);
  assert.equal(nextInDirection(here, boxes, 0, 1), 1);
  assert.equal(nextInDirection(here, boxes, 0, -1), -1);
});
