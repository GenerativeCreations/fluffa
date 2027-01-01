import { test, expect } from 'bun:test';
import {
  isGameplayShortcutTarget,
  isHoldControlKey,
  isPitchExitShortcut,
  isPlainTab,
  selectTestDatabase,
  shouldCancelActionsForFocus,
  tabBelongsToGame,
} from '../src/state/controlPolicy';

test('Tab stays with the game from the countdown until full time, for people who are playing', () => {
  expect([0,1,2,3,4,5].map(phase => tabBelongsToGame(true,phase))).toEqual([false,true,true,true,true,false]);
  expect(tabBelongsToGame(false,2)).toBe(false);
});
test('sprinting never turns Tab into the browser shortcut, and system chords are left alone', () => {
  const press = over => isPlainTab({ key:'Tab', shiftKey:false, ctrlKey:false, metaKey:false, altKey:false, ...over });
  expect(press({})).toBe(true);
  expect(press({ shiftKey:true })).toBe(true);
  for (const chord of ['ctrlKey','metaKey','altKey']) expect(press({ [chord]:true })).toBe(false);
  expect(press({ key:'e' })).toBe(false);
});
test('gameplay shortcuts run only when the page or pitch owns focus', () => {
  expect(isGameplayShortcutTarget('body', '')).toBe(true);
  expect(isGameplayShortcutTarget('main', 'fluffa-game')).toBe(true);
  for (const [tag, id] of [['button', 'kick'], ['input', 'chat'], ['a', 'help'], ['div', 'dialog']]) {
    expect(isGameplayShortcutTarget(tag, id)).toBe(false);
    expect(shouldCancelActionsForFocus(tag, id)).toBe(true);
  }
  expect(shouldCancelActionsForFocus('main', 'fluffa-game')).toBe(false);
});
test('hold controls accept Space or Enter once and expose an Escape route from pitch focus', () => {
  expect(isHoldControlKey(' ')).toBe(true);
  expect(isHoldControlKey('Enter')).toBe(true);
  expect(isHoldControlKey(' ', true)).toBe(false);
  expect(isHoldControlKey('q')).toBe(false);
  expect(isPitchExitShortcut('Escape', true)).toBe(true);
  expect(isPitchExitShortcut('Escape', false)).toBe(false);
});
test('test database override is ignored in production and outside the dedicated local scope', () => {
  const query='?testdb=fluffa-e2e-ui-controls';
  expect(selectTestDatabase('fluffa','ws://127.0.0.1:3001',query,false)).toBe('fluffa-e2e-ui-controls');
  for (const uri of ['ws://127.0.0.1:3000','wss://example.com:3001','ws://localhost.attacker.com:3001','invalid']) {
    expect(selectTestDatabase('fluffa',uri,query,false)).toBe('fluffa');
  }
  expect(selectTestDatabase('fluffa','ws://127.0.0.1:3001',query,true)).toBe('fluffa');
  for (const name of ['fluffa','fluffa-e2e-balance','fluffa-e2e-ui-','fluffa-e2e-ui-foo/bar']) {
    expect(selectTestDatabase('fluffa','ws://localhost:3001','?testdb='+encodeURIComponent(name),false)).toBe('fluffa');
  }
});
