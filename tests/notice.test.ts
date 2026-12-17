import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { beforeEach, expect, test, vi } from 'vitest';
import { showNotice } from '../extension/src/notice.ts';
import { TelegramPage } from '../extension/src/page-adapter.ts';

const html = readFileSync(new URL('./fixtures/empty-chat.html', import.meta.url), 'utf8');
let dom: JSDOM;
let page: TelegramPage;
const load = (hash: string) => {
  dom = new JSDOM(`<body>${html}</body>`, { url: `https://web.telegram.org/a/${hash}` });
  page = new TelegramPage(dom.window.document);
};
const notices = () => [...dom.window.document.querySelectorAll<HTMLElement>('.tt-notice')];
beforeEach(() => load('#1000001'));

test.each([
  ['#1000001', '1000001'], ['#-1000002', '-1000002'], ['#-1000002_15', '-1000002'], ['#1000001_pinned', '1000001'],
])('the address %s belongs to chat %s', (hash, id) => {
  load(hash);
  expect(page.openChat()).toEqual({ id, view: hash.slice(1), title: 'Test Partner' });
});

test.each(['', '#', '#settings', '#@name'])('the address "%s" names no chat', (hash) => {
  load(hash);
  expect(page.openChat()).toBeNull();
});

test('a notice stands once in the chat, after the panes under the header', () => {
  showNotice(page, { text: 'Uyarı' });
  showNotice(page, { text: 'Uyarı' });
  expect(notices()).toHaveLength(1);
  expect(notices()[0]!.parentElement!.className).toBe('messages-layout');
  expect(notices()[0]).toMatchObject({ textContent: 'Uyarı', lang: 'tr' });
  expect(notices()[0]!.getAttribute('role')).toBe('status');
});

test('the same notice is not built again, so a screen reader says it once', () => {
  showNotice(page, { text: 'Uyarı' });
  const [first] = notices();
  showNotice(page, { text: 'Uyarı' });
  expect(notices()[0]).toBe(first);
  showNotice(page, { text: 'Başka' });
  expect(notices().map((n) => n.textContent)).toEqual(['Başka']);
});

test('the action of a notice runs', () => {
  const run = vi.fn();
  showNotice(page, { text: 'Uyarı', action: { text: 'Yenile', run } });
  notices()[0]!.querySelector('button')!.click();
  expect(run).toHaveBeenCalledOnce();
});

test('a notice that Telegram removed is put back, and null removes it', () => {
  showNotice(page, { text: 'Uyarı' });
  notices()[0]!.remove();
  showNotice(page, { text: 'Uyarı' });
  expect(notices()).toHaveLength(1);
  showNotice(page, null);
  expect(notices()).toHaveLength(0);
});

test('without an open chat the notice stands at the top of the page', () => {
  dom.window.document.querySelector('.messages-layout')!.remove();
  showNotice(page, { text: 'Uyarı' });
  expect(notices()[0]!.parentElement).toBe(dom.window.document.body);
});
