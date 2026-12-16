// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { TelegramPage } from '../extension/src/page-adapter.ts';
import { FakeEditor, installClipboard } from './fake-editor.ts';

installClipboard();
let page: TelegramPage;
let editor: FakeEditor;

beforeEach(() => {
  document.body.className = '';
  document.body.innerHTML = readFileSync('tests/fixtures/private-chat.html', 'utf8');
  location.hash = '#1000001';
  page = new TelegramPage(document);
  editor = new FakeEditor();
});
afterEach(() => editor.stop());

describe('reading the box', () => {
  test.each([
    ['an empty box', '<p></p>', ''],
    ['lines, empty lines and line breaks', '<p>bir</p><p></p><p>iki<br>üç</p>', 'bir\n\niki\nüç'],
    ['emoji images', '<p>Selam <img alt="👍" contenteditable="false">!</p>', 'Selam 👍!'],
    ['an emoji at the end of a line, after which the editor puts helpers of its own', '<p>ekte <img alt="👍" contenteditable="false"><img class="ProseMirror-separator" alt=""><br class="ProseMirror-trailingBreak"></p><p>son</p>', 'ekte 👍\nson'],
    ['an emoji just typed, which the editor marks for suggestions', '<p>sağ ol <span data-decoration-id="id_1" data-decoration-content="" class="suggestion"><img alt="🙂" contenteditable="false"></span></p>', 'sağ ol 🙂'],
    ['formatted text and links', '<p>çok <strong>önemli</strong> <a href="https://a.b">https://a.b</a></p>', 'çok önemli https://a.b'],
    ['a numbered list, which typing "1. " makes', '<ol><li><div><span contenteditable="false" hidden=""></span><div><div><p>kargo</p></div></div></div></li><li><div><p>fatura</p></div></li></ol><p></p>', '1. kargo\n2. fatura'],
    ['a list that starts later', '<ol start="3"><li><p>kargo</p></li></ol><p></p>', '3. kargo'],
    ['a bulleted list', '<ul><li><p>a</p></li><li><p>b</p></li></ul><p>son</p>', '- a\n- b\nson'],
    ['a quote', '<blockquote><p>a</p><p>b</p></blockquote><p>c</p>', 'a\nb\nc'],
  ])('%s', (_name, html, text) => {
    editor.setHtml(html);
    expect(page.readBox()).toEqual({ text, isWhole: true });
  });

  test.each([
    ['a mention', '<p>Selam <span class="x"><span contenteditable="false"></span><span>Ann</span></span></p>'],
    ['a table', '<p>a</p><table><tbody><tr><td><p>b</p></td></tr></tbody></table>'],
  ])('%s cannot be carried over', (_name, html) => {
    editor.setHtml(html);
    expect(page.readBox()!.isWhole).toBe(false);
  });

  test('is null without a message box, as in a channel', () => {
    document.querySelector('.Composer')!.remove();
    expect(page.readBox()).toBeNull();
  });
});

describe('replacing the box', () => {
  test.each(['Hello', 'one\n\ntwo', '1. cargo\n2. invoice', 'a < b & "c"', 'two  spaces'])('puts "%s" in as plain text', async (text) => {
    editor.setHtml('<ol><li><p>kargo</p></li></ol><p></p>');
    expect(await page.replaceBox(text)).toBe(true);
    expect(page.readBox()!.text).toBe(text);
    expect([...editor.box.children].every((line) => line.tagName === 'P')).toBe(true);
  });

  test('reports when the editor changed the text or ignored it', async () => {
    editor.set('Merhaba');
    editor.distort = (html) => html.replace('!', '');
    expect(await page.replaceBox('Hello!')).toBe(false);
    editor.distort = null;
    expect(await page.replaceBox('Hello')).toBe(false);
  });

  test('does not take the box of another chat for its own', async () => {
    editor.set('Merhaba');
    editor.distort = null;
    const replaced = page.replaceBox('Hello');
    const other = editor.box.cloneNode() as HTMLElement;
    other.innerHTML = '<p>Hello</p>';
    editor.box.replaceWith(other);
    expect(await replaced).toBe(false);
  });

  test('the box is saved also when the focus is outside of it', async () => {
    editor.set('Merhaba');
    document.getSelection()!.removeAllRanges(); editor.box.blur();
    expect(await page.saveBox()).toContain('Merhaba');
  });

  test('a saved box is put back with its formatting', async () => {
    const html = '<ol><li><p>çok <strong>önemli</strong></p></li></ol><p></p>';
    editor.setHtml(html);
    const before = editor.box.innerHTML;
    const saved = await page.saveBox();
    await page.replaceBox('Hello');
    expect(await page.restoreBox(saved!)).toBe(true);
    expect(editor.box.innerHTML).toBe(before);
  });
});

describe('sending', () => {
  test('presses the send button and reports an emptied box', async () => {
    editor.set('Hello');
    expect(await page.send()).toBe('sent');
    expect(editor.sent).toEqual(['Hello']);
  });
  test.each([['send', true], ['record', true], ['edit', false], ['schedule', false], ['forward', false]])('in the state %s the box holds a new message: %s', (state, isNew) => {
    editor.state = state; editor.set('Hello');
    expect(page.isNewMessage()).toBe(isNew);
  });
  test.each(['record', 'edit', 'schedule'])('never presses the button in the state %s', async (state) => {
    editor.state = state; editor.set('Hello');
    expect(await page.send()).toBe('failed');
    expect(editor.sent).toEqual([]);
  });
  test('reports when Telegram does not send', async () => {
    editor.set('Hello'); editor.blocked = true;
    expect(await page.send()).toBe('failed');
  });
  test('reports when Telegram asks first', async () => {
    editor.set('Hello'); editor.asks = true;
    expect(await page.send()).toBe('asking');
  });
});

describe('what Enter means now', () => {
  test('a list of suggestions is open', () => {
    expect(page.isSuggesting()).toBe(false);
    document.querySelector('.Composer')!.insertAdjacentHTML('beforeend', '<div class="rich-editor-tooltips-host is-suggestion"><div><div><div class="composer-tooltip"><div class="EmojiButton"></div></div></div></div></div>');
    expect(page.isSuggesting()).toBe(true);
  });
  test('the mark for suggestions without a list, as after typing an emoji, means nothing', () => {
    document.querySelector('.Composer')!.insertAdjacentHTML('beforeend', '<div class="rich-editor-tooltips-host is-suggestion"><div></div></div>');
    expect(page.isSuggesting()).toBe(false);
  });
  test('the box is enlarged', () => {
    expect(page.isEnlarged()).toBe(false);
    document.querySelector('.composer-wrapper')!.classList.add('rich-input-expanded');
    expect(page.isEnlarged()).toBe(true);
  });
  test('the key that sends is read from the label of the button', () => {
    editor.set('a');
    expect(page.sendsWithEnter()).toBe(true);
    editor.sendKey = 'Ctrl+Enter'; editor.set('a');
    expect(page.sendsWithEnter()).toBe(false);
  });
});
