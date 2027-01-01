import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { useGameStore } from '../src/state/gameStore';

const initial = useGameStore.getState();
const sides = () => {
  const s = useGameStore.getState();
  return {
    team0Country: s.team0Country, team1Country: s.team1Country,
    team0Custom: s.team0Custom, team1Custom: s.team1Custom,
    team0Kit: s.team0Kit, team1Kit: s.team1Kit,
    team0Animals: [...s.team0Animals], team1Animals: [...s.team1Animals],
    host: s.host, teamSize: s.teamSize, geometryVersion: s.geometryVersion,
    team0Formation: s.team0Formation, team1Formation: s.team1Formation,
    team0Name: s.team0Name, team1Name: s.team1Name,
  };
};
afterEach(() => useGameStore.setState(initial, true));

test('fresh arrays with identical values emit no side update or selector invalidation', () => {
  useGameStore.getState().setSides({ ...sides(), team0Animals: [1, 2, 3], team1Animals: [4, 5, 6] });
  const before = useGameStore.getState();
  let notifications = 0;
  const unsubscribe = useGameStore.subscribe(() => notifications++);
  try {
    for (let i = 0; i < 30; i++) useGameStore.getState().setSides(sides());
    assert.equal(useGameStore.getState(), before);
    assert.equal(useGameStore.getState().team0Animals, before.team0Animals);
    assert.equal(useGameStore.getState().team1Animals, before.team1Animals);
    assert.equal(notifications, 0);
  } finally { unsubscribe(); }
});

test('ordered content and length changes invalidate only the changed side selector', () => {
  useGameStore.getState().setSides({ ...sides(), team0Animals: [1, 2, 3], team1Animals: [4, 5, 6] });
  let side0 = 0, side1 = 0;
  const unsubscribe = useGameStore.subscribe((next, previous) => {
    if (next.team0Animals !== previous.team0Animals) side0++;
    if (next.team1Animals !== previous.team1Animals) side1++;
  });
  try {
    const before = useGameStore.getState();
    useGameStore.getState().setSides({ ...sides(), team0Animals: [3, 2, 1] });
    assert.deepEqual(useGameStore.getState().team0Animals, [3, 2, 1]);
    assert.equal(useGameStore.getState().team1Animals, before.team1Animals);
    useGameStore.getState().setSides({ ...sides(), team0Animals: [3, 2, 7] });
    useGameStore.getState().setSides({ ...sides(), team1Animals: [4, 5] });
    assert.deepEqual([side0, side1], [2, 1]);
  } finally { unsubscribe(); }
});

test('every scalar side setting remains observable while unchanged roster identities persist', () => {
  const updates = {
    team0Country: 1, team1Country: 2, team0Custom: true, team1Custom: true,
    team0Kit: 3, team1Kit: 4, host: 2, teamSize: 11, geometryVersion: 0,
    team0Formation: 1, team1Formation: 2, team0Name: 'First', team1Name: 'Second',
  };
  const arrays = [useGameStore.getState().team0Animals, useGameStore.getState().team1Animals];
  let notifications = 0;
  const unsubscribe = useGameStore.subscribe(() => notifications++);
  try {
    for (const [key, value] of Object.entries(updates)) {
      useGameStore.getState().setSides({ ...sides(), [key]: value });
      assert.equal(useGameStore.getState()[key as keyof typeof initial], value);
    }
    assert.equal(notifications, Object.keys(updates).length);
    assert.equal(useGameStore.getState().team0Animals, arrays[0]);
    assert.equal(useGameStore.getState().team1Animals, arrays[1]);
  } finally { unsubscribe(); }
});
