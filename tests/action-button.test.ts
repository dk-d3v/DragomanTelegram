import { JSDOM } from 'jsdom';
import { beforeEach, expect, test, vi } from 'vitest';
import { actionButton, keepButtonKeys } from '../extension/src/action-button.ts';

let window: JSDOM['window'];
let telegram: ReturnType<typeof vi.fn<(event: Event) => void>>;
const press = (target: Element, key: string) => {
  const event = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
};

beforeEach(() => {
  window = new JSDOM('<body><input></body>').window;
  // Telegram Web A takes Enter in a capturing handler on the document, wherever the focus is.
  telegram = vi.fn<(event: Event) => void>((event) => { event.preventDefault(); event.stopPropagation(); });
  window.document.addEventListener('keydown', telegram, true);
  keepButtonKeys(window as unknown as Window);
  window.document.body.append(actionButton(window.document, 'Tekrar dene', () => {}));
});

test.each(['Enter', ' '])('the key "%s" on a button presses it and does not reach Telegram', (key) => {
  const event = press(window.document.querySelector('button')!, key);
  expect(telegram).not.toHaveBeenCalled();
  expect(event.defaultPrevented).toBe(false); // The browser turns the key into a click.
});

test('other keys on a button and keys elsewhere are left to Telegram', () => {
  press(window.document.querySelector('button')!, 'Escape');
  press(window.document.querySelector('input')!, 'Enter');
  expect(telegram).toHaveBeenCalledTimes(2);
});
