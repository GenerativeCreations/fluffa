import { expect, test } from 'bun:test';
import { constrainChatViewport, naturalChatBounds } from '../src/scene/chatViewport';
import { openModalDialog } from '../src/scene/modalDialog';

const panel = { left: 116, top: 76, right: 712, bottom: 182 };
test('landscape keyboard overlap constrains natural layout, then clears when restored', () => {
  const keyboard = { left: 0, top: 0, width: 844, height: 150 };
  expect(constrainChatViewport(keyboard, panel)).toEqual(keyboard);
  // Evaluate natural CSS bounds on every event, rather than corrected bounds.
  expect(constrainChatViewport(keyboard, panel)).toEqual(keyboard);
  expect(constrainChatViewport({ left: 0, top: 0, width: 844, height: 390 }, panel)).toBeNull();
  // Same result when the browser also resizes innerHeight to150; no detection
  // of a difference between layout and visual viewport is required.
  expect(constrainChatViewport({ ...keyboard }, panel)).toEqual(keyboard);
});
test('pinch zoom and panning use both visual viewport offsets; fitting panels remain untouched', () => {
  const zoomed = { left: 180, top: 60, width: 420, height: 220 };
  expect(constrainChatViewport(zoomed, panel)).toEqual(zoomed);
  expect(constrainChatViewport(zoomed,
    { left: 200, top: 80, right: 580, bottom: 200 })).toBeNull();
  expect(constrainChatViewport({ left: 0, top: 0, width: 844, height: 300 }, panel)).toBeNull();
  expect(constrainChatViewport({ ...zoomed, width: NaN }, panel)).toBeNull();
  expect(constrainChatViewport({ ...zoomed, height: 0 }, panel)).toBeNull();
});
function modalFixture() {
  const events = [];
  const document = { activeElement: null };
  const opener = { isConnected: true, focus(options) { events.push(['opener', options]); document.activeElement = opener; } };
  document.activeElement = opener;
  const dialog = { ownerDocument: document, open: false,
    showModal() { events.push(['modal']); this.open = true; },
    close() { events.push(['close']); this.open = false; document.activeElement = null; } };
  const closeButton = { focus(options) { events.push(['initial', options]); document.activeElement = closeButton; }, closest() { return dialog.open ? dialog : null; } };
  opener.closest = () => null;
  return { dialog, closeButton, opener, document, events };
}
test('modal lifecycle invokes native modal scope and restores a surviving opener without scrolling', () => {
  const f = modalFixture();
  const cleanup = openModalDialog(f.dialog, f.closeButton);
  expect(f.events).toEqual([['modal'], ['initial', { preventScroll: true }]]);
  cleanup();
  expect(f.events.slice(2)).toEqual([['close'], ['opener', { preventScroll: true }]]);
});
test('modal cleanup does not focus a removed opener or steal a newer modal', () => {
  const removed = modalFixture(); const done = openModalDialog(removed.dialog, removed.closeButton);
  removed.opener.isConnected = false; done();
  expect(removed.events.at(-1)).toEqual(['close']);
  const newer = modalFixture(); const end = openModalDialog(newer.dialog, newer.closeButton);
  newer.document.activeElement = { closest() { return { open: true }; } };
  end(); expect(newer.events.at(-1)).toEqual(['close']);
  expect(newer.events.some(([name]) => name === 'opener')).toBe(false);
});

test('natural measurement restores corrected geometry even when layout observation fails', () => {
  const attrs = new Map([['style', 'top:12px;width:400px;--fluffa-chat-bottom:216px'], ['data-visual-viewport-constrained', 'true']]);
  const removed = [];
  const element = {
    hasAttribute: name => attrs.has(name), getAttribute: name => attrs.get(name) ?? null,
    setAttribute: (name, value) => attrs.set(name, value), removeAttribute: name => attrs.delete(name),
    style: { removeProperty: name => removed.push(name) },
    getBoundingClientRect() {
      expect(attrs.has('data-visual-viewport-constrained')).toBe(false);
      throw new Error('layout failed');
    },
  };
  expect(() => naturalChatBounds(element)).toThrow('layout failed');
  expect(attrs.get('style')).toBe('top:12px;width:400px;--fluffa-chat-bottom:216px');
  expect(attrs.get('data-visual-viewport-constrained')).toBe('true');
  expect(removed).not.toContain('--fluffa-chat-bottom');
});
