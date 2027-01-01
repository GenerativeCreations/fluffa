import { afterEach, describe, expect, test } from 'bun:test';
import { beginCharge, endCharge, heldShape, resetCharges, shapeCharge } from '../src/state/charge';
import { autoSpin, curlPath, lead } from '../src/state/curl';

const from = (goalX, depth, z, targetZ) => {
  const x = goalX - Math.sign(goalX) * depth;
  return { x, z, goalX, facing: Math.atan2(targetZ - z, goalX - x) };
};
const end = (path, count) => [path[count * 2 - 2], path[count * 2 - 1]];

describe('curled shots', () => {
  test('the line ends on the goal line at the point aimed at, whichever way it bends', () => {
    for (const goalX of [55, -55]) for (const spin of [-1, -.5, .5, 1]) for (const [depth, z] of [[15, 0], [25, 12], [38, -9]]) {
      const path = new Float32Array(200), count = curlPath(from(goalX, depth, z, 6.5), spin, path), [x, across] = end(path, count);
      expect(Math.abs(x - goalX)).toBeLessThan(.2);
      expect(Math.abs(across - 6.5)).toBeLessThan(1);
    }
  });
  test('a shot down the middle goes round the keeper into the open corner', () => {
    for (const goalX of [55, -55]) for (const keeperZ of [4, -4]) {
      const shot = from(goalX, 20, 0, 0), path = new Float32Array(200), spin = autoSpin(shot, keeperZ);
      const [, across] = end(path, curlPath(shot, spin, path));
      expect(Math.sign(across)).toBe(-Math.sign(keeperZ));
      expect(Math.abs(Math.abs(across) - 7)).toBeLessThan(1);
      // It sets off wider than it finishes: round the keeper, not at them.
      let widest = 0;
      for (let i = 0; i < 100; i++) widest = Math.max(widest, Math.abs(path[i * 2 + 1]) - 7 * Math.min(1, Math.abs(path[i * 2] - shot.x) / 20));
      expect(widest).toBeGreaterThan(.5);
    }
  });
  test('an aimed corner is respected', () => {
    for (const goalX of [55, -55]) for (const corner of [6.5, -6.5])
      expect(autoSpin(from(goalX, 22, 3, corner), corner)).toBe(-Math.sign(corner) * Math.sign(goalX));
  });
  test('no spin never turns', () => { expect(lead(0, 40)).toBe(0); });
});

describe('spin on the held kick', () => {
  afterEach(resetCharges);
  test('a plain kick carries none, and spin never outlives the kick it was loaded on', () => {
    const plain = { side: 0, lift: false };
    expect(heldShape()).toBeNull();
    shapeCharge({ side: 'auto', lift: true });
    expect(heldShape()).toBeNull();
    beginCharge(); expect(heldShape()).toEqual(plain);
    shapeCharge({ side: .6 }); expect(heldShape()).toEqual({ side: .6, lift: false });
    shapeCharge({ side: 0 }); expect(heldShape()).toEqual(plain);
    endCharge(); expect(heldShape()).toBeNull();
    beginCharge('auto', true); expect(heldShape()).toEqual({ side: 'auto', lift: true });
    resetCharges(); expect(heldShape()).toBeNull();
    beginCharge(); expect(heldShape()).toEqual(plain);
  });
});
