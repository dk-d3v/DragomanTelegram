// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { actionButton, keepButtonKeys } from '../extension/src/action-button.ts';
import { ComposeView } from '../extension/src/compose-view.ts';
import { OutgoingInterceptor } from '../extension/src/outgoing-interceptor.ts';
import { TelegramPage, type ContextLine } from '../extension/src/page-adapter.ts';
import type { HostResponse } from '../shared/protocol.ts';
import { FakeEditor, installClipboard } from './fake-editor.ts';

installClipboard();
keepButtonKeys(window);
let editor: FakeEditor;
let interceptor: OutgoingInterceptor;
let requests: { text: string; signal: AbortSignal; context: { text: string }[] }[];
let answer: (response: HostResponse) => void;
let enabled: boolean;
let used: string[];
let sentPairs: [string, string, string][];
let wrongKey: boolean | null;
let timeouts: number;
let taken: boolean;
let contextLines: ContextLine[];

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
  contextLines = [{ from: 'partner', text: 'Did Ann Lee and @bob_k come?', mentions: ['Ann Lee'] }];
  taken = false; requests = []; enabled = true; wrongKey = null; used = []; sentPairs = []; timeouts = 0;
  interceptor = new OutgoingInterceptor({
    window, page, view: new ComposeView(page),
    isBoxTaken: () => taken,
    language: () => (enabled ? { id: 'en', name: 'İngilizce', prompt: 'p', mixed: false } : null),
    context: () => contextLines,
    translate: (text, language, context, signal) => {
      used.push(language.name);
      requests.push({ text, signal, context });
      return new Promise((resolve) => { answer = resolve; });
    },
    onSendKey: (isEnter) => { wrongKey = !isEnter; },
    onSending: (chatId, translation, original) => {
      sentPairs.push([chatId, translation, original]);
      return () => { sentPairs.pop(); };
    },
    answerLimitMs: 300,
    onTimeout: () => { timeouts++; },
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
  expect(used).toEqual(['İngilizce']);
  expect(locked()).toBe(true);
  expect(status()).toContain('Çevriliyor');
  answer(ok('Hello')); await pause();
  expect(editor.sent).toEqual(['Hello']);
  expect(locked()).toBe(false);
  expect(status()).toBe('');
  expect(sentPairs).toEqual([['1000001', 'Hello', 'Merhaba']]);
});

test('a translation that does not come in time is told, so that the status panel can show it', async () => {
  editor.set('Merhaba');
  editor.press('Enter');
  await pause(450);
  expect(timeouts).toBe(1);
  expect(editor.sent).toEqual([]);
  expect(editor.text).toBe('Merhaba');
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
])('Enter %s is left alone', (_name, target, prepare) => {
  editor.set('Merhaba');
  prepare();
  editor.press('Enter', {}, target());
  expect(editor.keys).toEqual(['Enter']);
  expect(requests).toEqual([]);
});

test('Enter in a dialog of the older kind goes to the dialog', () => {
  editor.set('Merhaba');
  const event = editor.press('Enter', {}, editor.openDialog('older'));
  expect(editor.keys).toEqual(['Enter']);
  expect(event.defaultPrevented).toBe(false);
  expect(editor.sent).toEqual([]);
  expect(requests).toEqual([]);
});

test('Enter in a dialog of the newer kind presses its button, and Telegram does not send the draft', () => {
  editor.set('Merhaba');
  const button = editor.openDialog('newer');
  expect(editor.press('Enter', {}, button).defaultPrevented).toBe(false);
  expect(editor.keys).toEqual([]);
  editor.press('Enter'); // The focus can also have stayed in the box.
  expect(editor.sent).toEqual([]);
  expect(requests).toEqual([]);
});

test('while locked, Enter in a dialog still presses its button', () => {
  editor.set('Merhaba');
  editor.press('Enter');
  expect(editor.press('Enter', {}, editor.openDialog('newer')).defaultPrevented).toBe(false);
  expect(editor.sent).toEqual([]);
});

test.each([{ altKey: true }, { metaKey: true }, { ctrlKey: true, altKey: true }])('Enter with %o is caught too, because Telegram would send', (keys) => {
  editor.set('Merhaba');
  editor.press('Enter', keys);
  expect(editor.sent).toEqual([]);
  expect(requests).toHaveLength(1);
});

test('while a bot writes its answer, Enter sends nothing and says why', () => {
  editor.state = 'stop'; editor.set('Merhaba');
  editor.press('Enter');
  expect(editor.sent).toEqual([]);
  expect(requests).toEqual([]);
  expect(status()).toContain('Bot');
});

test('Enter under something that covers the box is stopped, with a word about it', () => {
  editor.set('Merhaba');
  document.elementFromPoint = () => document.body;
  editor.press('Enter');
  delete (document as Partial<Document>).elementFromPoint;
  expect(editor.sent).toEqual([]);
  expect(status()).toContain('Gönderilmedi.');
});

test('a message that went out is not given back as Turkish when Telegram empties the box late', async () => {
  editor.set('Merhaba'); editor.emptiesAfterMs = 2600;
  editor.press('Enter');
  answer(ok('Hello')); await pause(3000);
  expect(editor.sent).toEqual(['Hello']);
  expect(editor.text).toBe('');
  expect(status()).toBe('');
});

test('in a hidden tab, where the outcome cannot be seen, the Turkish text does not come back', async () => {
  editor.set('Merhaba'); editor.showsMessage = false; editor.emptiesAfterMs = 60_000;
  Object.defineProperty(document, 'hidden', { value: true, configurable: true });
  editor.press('Enter');
  answer(ok('Hello')); await pause(2500);
  delete (document as { hidden?: boolean }).hidden;
  expect(editor.text).toBe('Hello');
  expect(status()).toBe('Mesajın gidip gitmediği anlaşılamadı. Yeniden göndermeden önce sohbete bakın.');
});

test('a chat change while waiting gives the new chat its box at once', async () => {
  editor.set('Merhaba');
  editor.press('Enter');
  location.hash = '#2000002'; editor.set('başka taslak');
  interceptor.checkChat();
  await pause(20);
  expect(locked()).toBe(false);
  expect(status()).toContain('sohbet değişti');
  expect(requests[0]!.signal.aborted).toBe(true);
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

const ann = '<a href="tg://user?id=111">Ann Lee</a>';

test('mentioned members stay mentioned, and the translator learns neither their name nor their id', async () => {
  editor.setHtml(`<p>${ann} pastayı getir</p>`);
  editor.press('Enter');
  expect(requests[0]!.text).toBe('@member1 pastayı getir');
  let mentions: string[] = [];
  editor.box.addEventListener('paste', () => setTimeout(() => { mentions = editor.mentions; }, 1));
  answer(ok('Bring the cake, @member1')); await pause(400);
  expect(editor.sent).toEqual(['Bring the cake, Ann Lee']);
  expect(mentions).toEqual(['111:Ann Lee']);
  expect(sentPairs).toEqual([['1000001', 'Bring the cake, Ann Lee', 'Ann Lee pastayı getir']]);
});

test('names in the context and user names typed as text reach the translator as numbers only', async () => {
  editor.setHtml(`<p>${ann} ve @deniz_haber gelsin</p>`);
  editor.press('Enter');
  expect(requests[0]!.text).toBe('@member1 ve @member2 gelsin');
  expect(requests[0]!.context).toEqual([{ from: 'partner', text: 'Did @member3 and @member4 come?' }]);
  answer(ok('Let @member1 and @member2 come')); await pause(400);
  expect(editor.sent).toEqual(['Let Ann Lee and @deniz_haber come']);
});

test('the message the owner replies to reaches the translator marked, with its names hidden', async () => {
  contextLines = [
    { from: 'partner', speaker: 1, repliedTo: true, text: 'Is Ann Lee coming?', mentions: ['Ann Lee'] },
    { from: 'partner', speaker: 2, text: 'Hello', mentions: [] },
  ];
  editor.set('Evet geliyor');
  editor.press('Enter');
  expect(requests[0]!.context).toEqual([
    { from: 'partner', speaker: 1, repliedTo: true, text: 'Is @member1 coming?' },
    { from: 'partner', speaker: 2, text: 'Hello' },
  ]);
});

test('a translation that lost a mention, or has it twice, is not sent and the Turkish text keeps its mentions', async () => {
  for (const translation of ['Bring the cake', 'Bring the cake, @member1 @member1']) {
    editor.setHtml(`<p>${ann} pastayı getir</p>`);
    editor.press('Enter');
    answer(ok(translation)); await pause(100);
    expect(editor.sent).toEqual([]);
    expect(editor.mentions).toEqual(['111:Ann Lee']);
    expect(status()).toContain('etiket');
    editor.press('a');
  }
});

test('when Telegram does not send, the mentions come back with the Turkish text', async () => {
  editor.setHtml(`<p>${ann} pastayı getir</p>`); editor.blocked = true;
  editor.press('Enter');
  answer(ok('Bring the cake, @member1')); await pause(2700);
  expect(editor.sent).toEqual([]);
  expect(editor.text).toBe('Ann Lee pastayı getir');
  expect(editor.mentions).toEqual(['111:Ann Lee']);
});

test('a box with something the text cannot carry, such as a table, is not sent and says why', async () => {
  editor.setHtml('<p>Selam</p><table><tbody><tr><td>x</td></tr></tbody></table>');
  editor.press('Enter'); await pause(50);
  expect(requests).toEqual([]);
  expect(editor.sent).toEqual([]);
  expect(status()).toContain('çevrilemeyen');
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

test('a message that was not sent has no original to remember', async () => {
  editor.set('Merhaba'); editor.blocked = true;
  editor.press('Enter');
  answer(ok('Hello')); await pause(2500);
  expect(sentPairs).toEqual([]);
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

test('while a contest answer is put in the box, Enter waits and sends nothing', () => {
  editor.set('Merhaba');
  taken = true;
  expect(editor.press('Enter').defaultPrevented).toBe(true);
  expect(editor.keys).toEqual([]);
  expect(requests).toEqual([]);
});

test('tells when it is busy with the box', async () => {
  expect(interceptor.isBusy).toBe(false);
  editor.set('Merhaba');
  editor.press('Enter');
  expect(interceptor.isBusy).toBe(true);
  answer(ok('Hello')); await pause();
  expect(interceptor.isBusy).toBe(false);
});
