// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { beforeEach, expect, test, vi } from 'vitest';
import { keepButtonKeys } from '../extension/src/action-button.ts';
import { drawLanguageControl, removeLanguageControl } from '../extension/src/language-control.ts';
import { TelegramPage } from '../extension/src/page-adapter.ts';
import { DEFAULT_SETTINGS } from '../extension/src/settings.ts';

const { languages } = DEFAULT_SETTINGS;
let page: TelegramPage;
const select = () => document.querySelector<HTMLSelectElement>('.MiddleHeader .tt-language')!;
keepButtonKeys(window);

beforeEach(() => {
  document.body.innerHTML = readFileSync('tests/fixtures/private-chat.html', 'utf8');
  location.hash = '#1000001';
  page = new TelegramPage(document);
});

test('stands before the buttons of the header, offers every language and "off", and has a name', () => {
  drawLanguageControl(page, languages, null, () => {});
  expect(select().nextElementSibling!.classList).toContain('HeaderActions');
  expect([...select().options].map((o) => o.text)).toEqual(['Çeviri kapalı', 'İngilizce', 'Arapça']);
  expect(select().value).toBe('');
  expect(select().getAttribute('aria-label')).toBe('Bu sohbetin çeviri dili');
  expect(select().lang).toBe('tr');
});

test('reports the choice, and null for "off"', () => {
  const choose = vi.fn();
  drawLanguageControl(page, languages, 'en', choose);
  expect(select().value).toBe('en');
  select().value = 'ar'; select().dispatchEvent(new Event('change', { bubbles: true }));
  select().value = ''; select().dispatchEvent(new Event('change', { bubbles: true }));
  expect(choose.mock.calls).toEqual([['ar'], [null]]);
});

test('Telegram sees neither its clicks nor its keys, so Enter on it cannot send the box', () => {
  const telegram = vi.fn();
  for (const type of ['click', 'mousedown', 'pointerdown']) document.querySelector('.MiddleHeader')!.addEventListener(type, telegram);
  document.addEventListener('keydown', telegram, true);
  drawLanguageControl(page, languages, null, () => {});
  select().click(); select().dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  for (const key of ['Enter', 'ArrowDown', 'a', ' ', 'Escape']) {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    select().dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false); // The browser still opens and moves the list.
  }
  expect(telegram).not.toHaveBeenCalled();
  select().dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
  expect(telegram).toHaveBeenCalledTimes(1);
});

test('is left alone while nothing changes, updated when something does, and drawn again when Telegram removed it', () => {
  drawLanguageControl(page, languages, null, () => {});
  const first = select();
  drawLanguageControl(page, languages, null, () => {});
  expect(select()).toBe(first);
  drawLanguageControl(page, languages.slice(0, 1), 'en', () => {});
  expect([...select().options].map((o) => o.value)).toEqual(['', 'en']);
  expect(select().value).toBe('en');
  expect(document.querySelectorAll('.tt-language')).toHaveLength(1);
  select().remove();
  drawLanguageControl(page, languages, 'en', () => {});
  expect(select().value).toBe('en');
  removeLanguageControl(page);
  expect(select()).toBeNull();
});

test('keeps the focus when it is drawn anew', () => {
  drawLanguageControl(page, languages, null, () => {});
  select().focus();
  drawLanguageControl(page, languages, 'ar', () => {});
  expect(document.activeElement).toBe(select());
});

test('the title of the chat is read for the stored assignment', () => {
  expect(page.openChat()).toMatchObject({ id: '1000001', title: 'Test Partner' });
});
