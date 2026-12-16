// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { actionButton, keepButtonKeys } from '../extension/src/action-button.ts';
import { ComposeView } from '../extension/src/compose-view.ts';
import { OutgoingInterceptor } from '../extension/src/outgoing-interceptor.ts';
import { TelegramPage } from '../extension/src/page-adapter.ts';
import type { HostResponse } from '../shared/protocol.ts';
import { FakeEditor, installClipboard } from './fake-editor.ts';

installClipboard();
keepButtonKeys(window);
let editor: FakeEditor;
let interceptor: OutgoingInterceptor;
let requests: { text: string; signal: AbortSignal }[];
let answer: (response: HostResponse) => void;
let enabled: boolean;
let wrongKey: boolean | null;

const ok = (text: string): HostResponse => ({ id: 'x', type: 'result', ms: 1, items: [{ key: 'box', text }] });
const status = () => document.querySelector('.tt-compose')?.textContent ?? '';
const locked = () => document.querySelector('.Composer')!.hasAttribute('data-tt-locked');
const pause = (ms = 250) => new Promise((resolve) => setTimeout(resolve, ms));

beforeEach(() => {
  document.body.className = '';
  document.body.innerHTML = readFileSync('tests/fixtures/private-chat.html', 'utf8') + '<input id="search">';
  location.hash = '#1000001';
  const page = new TelegramPage(document);
  editor = new FakeEditor();
  requests = []; enabled = true; wrongKey = null;
  interceptor = new OutgoingInterceptor({
    window, page, view: new ComposeView(page),
    isOn: () => enabled,
    translate: (text, signal) => {
      requests.push({ text, signal });
      return new Promise((resolve) => { answer = resolve; });
    },
    onSendKey: (isEnter) => { wrongKey = !isEnter; },
    answerLimitMs: 300,
  });
  interceptor.attach();
});
afterEach(() => {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); // Ends a run that is still waiting.
  interceptor.detach();
  editor.stop();
});

test('Enter translates the text and sends the translation once', async () => {
  editor.set('Merhaba');
  expect(editor.press('Enter').defaultPrevented).toBe(true);
  expect(editor.keys).toEqual([]);
  expect(requests.map((r) => r.text)).toEqual(['Merhaba']);
  expect(locked()).toBe(true);
  expect(status()).toContain('Çevriliyor');
  answer(ok('Hello')); await pause();
  expect(editor.sent).toEqual(['Hello']);
  expect(locked()).toBe(false);
  expect(status()).toBe('');
});

test('Enter with the focus outside the box is caught too, because Telegram would send the Turkish text', async () => {
  editor.set('Merhaba');
  editor.box.blur();
  editor.press('Enter', {}, document.querySelector('#message-102')!);
  expect(editor.sent).toEqual([]);
  answer(ok('Hello')); await pause();
  expect(editor.sent).toEqual(['Hello']);
});

test.each([
  ['in another field', () => document.querySelector('#search')!, () => {}],
  ['while a dialog is open', () => document.body, () => document.body.classList.add('has-open-dialog')],
])('Enter %s is left alone', (_name, target, prepare) => {
  editor.set('Merhaba');
  prepare();
  editor.press('Enter', {}, target());
  expect(editor.keys).toEqual(['Enter']);
  expect(requests).toEqual([]);
});

test('Enter on a button of the extension presses the button only', () => {
  editor.set('Merhaba');
  const button = actionButton(document, 'Tekrar dene', () => {});
  document.body.append(button);
  editor.press('Enter', {}, button);
  expect(requests).toEqual([]);
  expect(editor.keys).toEqual([]);
});

test('Enter in an empty box stays with Telegram', () => {
  editor.press('Enter');
  expect(requests).toEqual([]);
  expect(editor.keys).toEqual(['Enter']);
});

test('Shift+Enter, Ctrl+Enter, other keys and text composition stay with Telegram', () => {
  editor.set('Merhaba');
  editor.press('Enter', { shiftKey: true }); editor.press('a'); editor.press('Enter', { isComposing: true });
  editor.press('Enter', { ctrlKey: true });
  expect(editor.keys).toEqual(['Shift+Enter', 'a', 'Enter', 'Ctrl+Enter']);
  expect(requests).toEqual([]);
});

test.each([
  ['the box is enlarged', () => document.querySelector('.composer-wrapper')!.classList.add('rich-input-expanded')],
  ['a sent message is being edited', () => { editor.state = 'edit'; editor.set('Merhaba'); }],
  ['a message is being scheduled', () => { editor.state = 'schedule'; editor.set('Merhaba'); }],
  ['the chat is not translated', () => { enabled = false; }],
])('Enter stays with Telegram when %s', (_name, prepare) => {
  editor.set('Merhaba');
  prepare();
  editor.press('Enter');
  expect(editor.keys).toEqual(['Enter']);
  expect(requests).toEqual([]);
});

const openList = () => document.querySelector('.Composer')!.insertAdjacentHTML('beforeend',
  '<div class="rich-editor-tooltips-host is-suggestion"><div><div><div class="composer-tooltip"><div class="EmojiButton"></div></div></div></div></div>');

test('Enter that picks from an open list stays with Telegram', () => {
  editor.set('selam :smil'); openList(); editor.listTakesEnter = true;
  editor.press('Enter');
  expect(editor.keys).toEqual(['Enter']);
  expect(requests).toEqual([]);
});

test('Enter that the open list does not take is caught before Telegram sends the Turkish text', async () => {
  editor.set('Merhaba'); openList();
  editor.press('Enter');
  expect(editor.sent).toEqual([]);
  expect(requests.map((r) => r.text)).toEqual(['Merhaba']);
  answer(ok('Hello')); await pause();
  expect(editor.sent).toEqual(['Hello']);
});

test('Enter right after the first letters, when the button still offers a voice message, is caught', () => {
  editor.set('Merhaba');
  editor.button.className = 'Button record main-button';
  editor.button.setAttribute('aria-label', 'Record voice message');
  editor.press('Enter');
  expect(editor.sent).toEqual([]);
  expect(requests).toHaveLength(1);
});

test('when Telegram sends with Ctrl+Enter, nothing is caught and the owner is told', () => {
  editor.sendKey = 'Ctrl+Enter'; editor.set('Merhaba');
  editor.press('Enter');
  expect(editor.keys).toEqual(['Enter']);
  expect(wrongKey).toBe(true);
  editor.sendKey = 'Enter'; editor.set('Merhaba');
  editor.press('Enter');
  expect(wrongKey).toBe(false);
});

test('a text without a letter has nothing to translate and stays with Telegram', () => {
  editor.setHtml('<p>100 <img alt="👍"></p>');
  editor.press('Enter');
  expect(editor.keys).toEqual(['Enter']);
  expect(requests).toEqual([]);
});

test('a box with a mention is not sent and says why', async () => {
  editor.setHtml('<p>Selam <span>Ann</span></p>');
  editor.press('Enter'); await pause(50);
  expect(requests).toEqual([]);
  expect(editor.sent).toEqual([]);
  expect(status()).toContain('etiket');
});

test('while locked, typing, pasting, a second Enter and the send button have no effect', async () => {
  editor.set('Merhaba');
  editor.press('Enter');
  expect(editor.press('x').defaultPrevented).toBe(true);
  editor.press('Enter'); editor.press('Enter', { ctrlKey: true }); editor.press('Enter', {}, document.body);
  const transfer = new DataTransfer(); transfer.setData('text/html', '<p>zzz</p>');
  editor.box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
  const input = new InputEvent('beforeinput', { bubbles: true, cancelable: true });
  editor.box.dispatchEvent(input);
  editor.button.click();
  await pause(50);
  expect(input.defaultPrevented).toBe(true);
  expect(editor.text).toBe('Merhaba');
  expect(editor.sent).toEqual([]);
  expect(requests).toHaveLength(1);
});

test('Escape cancels: nothing is sent, the Turkish text stays and Telegram does not close the chat', async () => {
  editor.set('Merhaba');
  editor.press('Enter');
  editor.press('Escape', {}, document.body);
  expect(editor.keys).toEqual([]);
  expect(requests[0]!.signal.aborted).toBe(true);
  expect(locked()).toBe(false);
  answer(ok('Hello')); await pause();
  expect(editor.sent).toEqual([]);
  expect(editor.text).toBe('Merhaba');
  expect(status()).toBe('');
});

test('after a cancel the next Enter works and the late answer is ignored', async () => {
  editor.set('Merhaba');
  editor.press('Enter'); const late = answer;
  editor.press('Escape'); editor.press('Enter');
  late(ok('LATE')); await pause(50);
  expect(editor.sent).toEqual([]);
  answer(ok('Hello')); await pause();
  expect(editor.sent).toEqual(['Hello']);
});

test('Escape and Enter come too late once the translation is being written: one message goes out', async () => {
  editor.set('Merhaba');
  editor.press('Enter');
  answer(ok('Hello'));
  while (editor.text !== 'Hello') await pause(1);
  editor.press('Escape'); editor.press('Enter');
  expect(locked()).toBe(true);
  await pause();
  expect(editor.sent).toEqual(['Hello']);
  expect(requests).toHaveLength(1);
});

test('a failed translation sends nothing and says why until the owner goes on', async () => {
  editor.set('Merhaba');
  editor.press('Enter');
  answer({ id: 'x', type: 'error', code: 'HOST_UNREACHABLE', message: '' }); await pause(50);
  expect(editor.sent).toEqual([]);
  expect(editor.text).toBe('Merhaba');
  expect(locked()).toBe(false);
  expect(status()).toBe('Gönderilmedi. Çeviri programına ulaşılamadı.');
  editor.press('a');
  expect(status()).toBe('');
});

test('no answer within the time limit counts as a failure', async () => {
  editor.set('Merhaba');
  editor.press('Enter'); await pause(400);
  expect(requests[0]!.signal.aborted).toBe(true);
  expect(status()).toContain('çok uzun sürdü');
  answer(ok('Hello')); await pause(50);
  expect(editor.sent).toEqual([]);
  expect(editor.text).toBe('Merhaba');
});

test('when the chat was switched, nothing is written or sent', async () => {
  editor.set('Merhaba');
  editor.press('Enter');
  location.hash = '#2000002'; editor.set('başka taslak');
  answer(ok('Hello')); await pause();
  expect(editor.sent).toEqual([]);
  expect(editor.text).toBe('başka taslak');
  expect(status()).toContain('sohbet değişti');
  expect(locked()).toBe(false);
});

test('when the box does not take the translation, the Turkish text is put back with its formatting', async () => {
  const html = '<p>çok <strong>önemli</strong></p>';
  editor.setHtml(html);
  editor.press('Enter');
  editor.distort = (pasted) => pasted.replace('Very', 'Wery');
  answer(ok('Very important')); await pause(1500);
  expect(editor.sent).toEqual([]);
  expect(editor.box.innerHTML).toBe(html);
  expect(status()).toContain('Gönderilmedi.');
});

test('when Telegram does not send, the Turkish text is put back', async () => {
  editor.set('Merhaba'); editor.blocked = true;
  editor.press('Enter');
  answer(ok('Hello')); await pause(2500);
  expect(editor.sent).toEqual([]);
  expect(editor.text).toBe('Merhaba');
  expect(status()).toContain('Gönderilmedi.');
});

test('when Telegram asks before sending, the translation stays, so a yes does not send Turkish', async () => {
  editor.set('Merhaba'); editor.asks = true;
  editor.press('Enter');
  answer(ok('Hello')); await pause(2500);
  expect(editor.text).toBe('Hello');
  expect(status()).toContain('onay');
});

test('a box that changed during the translation is not overwritten', async () => {
  editor.set('Merhaba');
  editor.press('Enter');
  editor.set('Merhaba canım');
  answer(ok('Hello')); await pause();
  expect(editor.sent).toEqual([]);
  expect(editor.text).toBe('Merhaba canım');
});
