import assert from "node:assert/strict";
import { test } from "node:test";
import { controlLabel } from "../src/state/controlLabels";
import { ACTIONS, DEFAULT_KEYS, defaultKeys, DEFAULT_PAD, actionKey, bindButton, bindKey, boundTo, keyCode, keyLabel, keyRefusal, moveKeys, padRefusal, readSaved, shapingKeys } from "../src/state/bindings";

const now = (keys = DEFAULT_KEYS) => ({ keys, layout: null });

test("the keys start where they always were", () => {
  const was = { KeyW: "up", ArrowDown: "down", Shift: "sprint", Tab: "switch", Space: "kick", KeyX: "spin", KeyF: "pass", KeyG: "through", KeyV: "lob", KeyE: "dash", KeyC: "slide", KeyQ: "foul", Digit3: "emote3", KeyR: "camera", KeyM: "sound", KeyN: "music" };
  for (const [code, action] of Object.entries(was)) assert.equal(boundTo(DEFAULT_KEYS, code)?.action, action);
  assert.equal(boundTo(DEFAULT_KEYS, "constructor"), null);
});

test("holding Shift does not change which key is let go", () => {
  assert.equal(keyCode({ code: "Digit1", key: "!" }), "Digit1");
  assert.equal(keyCode({ code: "ShiftLeft", key: "Shift" }), keyCode({ code: "ShiftRight", key: "Shift" }));
  assert.equal(keyCode({ code: "", key: "f" }), "KeyF");
  assert.equal(keyCode({ code: "", key: " " }), "Space");
});

test("taking another action's key trades with it, and never leaves one key doing two things", () => {
  const { keys, swapped } = bindKey(DEFAULT_KEYS, "pass", 0, "Space");
  assert.equal(swapped, "kick");
  assert.deepEqual([keys.pass[0], keys.kick[0]], ["Space", "KeyF"]);
  assert.equal(DEFAULT_KEYS.pass[0], "KeyF", "the defaults are left alone");
  const second = bindKey(DEFAULT_KEYS, "pass", 1, "KeyP");
  assert.equal(second.swapped, null);
  assert.deepEqual(second.keys.pass, ["KeyF", "KeyP"]);
  for (const set of [keys, second.keys]) {
    const used = ACTIONS.flatMap(action => set[action]).filter(Boolean);
    assert.equal(new Set(used).size, used.length);
  }
  const arrows = bindKey(DEFAULT_KEYS, "up", 0, "ArrowUp");
  assert.equal(arrows.swapped, null);
  assert.deepEqual(arrows.keys.up, ["ArrowUp", "KeyW"]);
});

test("controller buttons trade places too", () => {
  const { pad, swapped } = bindButton(DEFAULT_PAD, "kick", DEFAULT_PAD.pass);
  assert.equal(swapped, "pass");
  assert.deepEqual([pad.kick, pad.pass], [DEFAULT_PAD.pass, DEFAULT_PAD.kick]);
  for (const button of [9, 12, 15, 16]) assert.ok(padRefusal(button));
  assert.equal(padRefusal(10), null);
});

test("keys the browser needs are turned down", () => {
  for (const code of ["Escape", "MetaRight", "F5", "CapsLock", "Unidentified", ""]) assert.ok(keyRefusal(code, true) && keyRefusal(code, false), code);
  for (const code of ["Tab", "Shift", "Enter", "Space", "Numpad0", "Slash", "IntlBackslash", "ArrowUp", "Alt"]) assert.equal(keyRefusal(code, false), null, code);
  assert.ok(keyRefusal("Control", false), "Ctrl+W would close the tab");
  assert.equal(keyRefusal("Control", true), null, "a Mac does nothing with Control+W");
});

test("choices survive a reload, and damaged ones fall back to the defaults", () => {
  const keys = bindKey(DEFAULT_KEYS, "pass", 0, "KeyP").keys, pad = bindButton(DEFAULT_PAD, "kick", 3).pad;
  assert.deepEqual(readSaved(JSON.stringify({ keys, pad }), false), { keys, pad });
  const fresh = { keys: DEFAULT_KEYS, pad: DEFAULT_PAD };
  for (const text of [null, "", "{", "[]", "7", '{"keys":{},"pad":{}}', JSON.stringify({ keys: { ...keys, kick: ["KeyP", null] }, pad: { ...pad, pass: 9 } }), JSON.stringify({ keys: { ...keys, kick: ["Escape", null] } })])
    assert.deepEqual(readSaved(text, false), fresh, String(text));
});

test("hints show the person's own keys", () => {
  assert.equal(moveKeys(0, now()), "WASD");
  assert.deepEqual(shapingKeys(now()), { spin: "← →", lift: "↑" });
  assert.deepEqual(shapingKeys(now(bindKey(DEFAULT_KEYS, "left", 1, null).keys)), { spin: "X", lift: "V" });
  assert.equal(actionKey("pass", now(bindKey(DEFAULT_KEYS, "pass", 0, "Numpad5").keys)), "Num 5");
  assert.equal(moveKeys(0, { keys: DEFAULT_KEYS, layout: new Map([["KeyW", "z"], ["KeyA", "q"], ["KeyS", "s"], ["KeyD", "d"]]) }), "ZQSD");
  assert.equal(keyLabel("Space", new Map([["Space", " "]])), "Space");
});

test("one-handed spin and lift start on a Mac's Control and Option, and nowhere else", () => {
  assert.deepEqual([defaultKeys(true).addSpin[0], defaultKeys(true).addLift[0]], ["Control", "Alt"]);
  assert.equal(boundTo(defaultKeys(false), "Control"), null);
  assert.deepEqual(shapingKeys(now(defaultKeys(true))).spin, "Ctrl");
  assert.equal(keyLabel("Alt", null, true), "Option");
  assert.equal(readSaved(null, true).keys.addSpin[0], "Control");
});

test("an action added later gets its usual key without disturbing what was chosen", () => {
  const { addSpin: _spin, addLift: _lift, ...older } = bindKey(DEFAULT_KEYS, "pass", 0, "Alt").keys;
  void _spin; void _lift;
  const { keys } = readSaved(JSON.stringify({ keys: older }), true);
  assert.deepEqual([keys.pass[0], keys.addSpin[0], keys.addLift[0]], ["Alt", "Control", null]);
});

test("one lookup names a control on every device", () => {
  assert.equal(controlLabel("pass", "keyboard"), "F");
  assert.equal(controlLabel("kick", "gamepad"), "B");
  assert.equal(controlLabel("spin", "gamepad"), "B + RB");
  assert.equal(controlLabel("through", "touch"), "THROUGH BALL");
  assert.equal(controlLabel("move", "keyboard"), "WASD");
});
