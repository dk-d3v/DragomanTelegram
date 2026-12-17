// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { TelegramPage } from '../extension/src/page-adapter.ts';
import { FakeEditor, installClipboard } from './fake-editor.ts';

installClipboard();
let page: TelegramPage;
let editor: FakeEditor;
const here = () => true;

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
    expect(page.readBox()).toMatchObject({ text, isWhole: true });
  });

  test.each([
    ['a block the editor only shows', '<p>a</p><div contenteditable="false">x</div>'],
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

describe('mentions', () => {
  const ann = '<a href="tg://user?id=111">Ann Lee</a>';
  test('a mention is read as its name, and as a part of its own', () => {
    editor.setHtml(`<p>Selam ${ann}, nasılsın?</p>`);
    expect(page.readBox()).toMatchObject({ text: 'Selam Ann Lee, nasılsın?', isWhole: true });
    expect(page.readBox()!.parts).toEqual(['Selam ', { name: 'Ann Lee' }, ', nasılsın?']);
  });

  test('the saved box tells who each mention is, in order', async () => {
    editor.setHtml(`<p>${ann} ve <a href="tg://user?id=222">Bob</a></p>`);
    expect(page.mentionsIn((await page.saveBox())!)).toEqual(['tg://user?id=111', 'tg://user?id=222']);
  });

  test('a translation with mentions is put in with real mentions, over several lines', async () => {
    editor.setHtml(`<p>Selam ${ann}</p>`);
    const parts = ['Hi ', { name: 'Ann Lee', link: 'tg://user?id=111' }, ',\nsee you, ', { name: 'Bob', link: 'tg://user?id=222' }];
    expect(await page.replaceBox(parts, here)).toBe('replaced');
    expect(editor.mentions).toEqual(['111:Ann Lee', '222:Bob']);
    expect(page.readBox()!.text).toBe('Hi Ann Lee,\nsee you, Bob');
  });

  test('a mention by user name goes back as "@name" text, which Telegram takes for a mention itself', async () => {
    editor.setHtml('<p>Selam <a href="tg://user?id=333">@bob_k</a></p>');
    const parts = ['Hi ', { name: '@bob_k', link: 'tg://user?id=333' }, ' and ', { name: 'Ann Lee', link: 'tg://user?id=111' }];
    editor.distort = (html) => html.replace(/<a href="tg:\/\/user\?id=333">([^<]*)<\/a>/, '$1'); // The editor does not know this member.
    expect(await page.replaceBox(parts, here)).toBe('replaced');
    expect(page.readBox()!.text).toBe('Hi @bob_k and Ann Lee');
    expect(editor.mentions).toEqual(['111:Ann Lee']);
  });

  test('a mention by user name that the editor knows stays a mention of that very member', async () => {
    editor.setHtml('<p>Selam <a href="tg://user?id=333">@bob_k</a></p>');
    const parts = ['Hi ', { name: '@bob_k', link: 'tg://user?id=333' }];
    expect(await page.replaceBox(parts, here)).toBe('replaced');
    expect(editor.mentions).toEqual(['333:@bob_k']);
  });

  test('a display name that starts with "@" but is no user name never goes back as text', async () => {
    editor.setHtml('<p>Selam <a href="tg://user?id=444">@bo</a></p>');
    editor.distort = (html) => html.replace(/<a href="tg:\/\/user\?id=444">([^<]*)<\/a>/, '$1');
    expect(await page.replaceBox(['Hi ', { name: '@bo', link: 'tg://user?id=444' }], here)).toBe('failed');
  });

  test('a name that is there as text but not as a mention fails', async () => {
    editor.setHtml(`<p>Selam ${ann}</p>`);
    editor.distort = (html) => html.replace(/<a [^>]*>([^<]*)<\/a>/, '$1');
    expect(await page.replaceBox(['Hi ', { name: 'Ann Lee', link: 'tg://user?id=111' }], here)).toBe('failed');
  });
});

describe('replacing the box', () => {
  test('empties the box', async () => {
    editor.set('OFTEN');
    expect(await page.clearBox(here)).toBe(true);
    expect(page.readBox()!.text).toBe('');
  });

  test.each(['Hello', 'one\n\ntwo', 'a\tb', '1. cargo\n2. invoice', 'a < b & "c"', 'two  spaces'])('puts "%s" in as plain text', async (text) => {
    editor.setHtml('<ol><li><p>kargo</p></li></ol><p></p>');
    expect(await page.replaceBox(text, here)).toBe('replaced');
    expect(page.readBox()!.text).toBe(text.replace('\t', ' '));
    expect([...editor.box.children].every((line) => line.tagName === 'P')).toBe(true);
  });

  test('reports when the editor changed the text or ignored it', async () => {
    editor.set('Merhaba');
    editor.distort = (html) => html.replace('!', '');
    expect(await page.replaceBox('Hello!', here)).toBe('failed');
    editor.distort = null;
    expect(await page.replaceBox('Hello', here)).toBe('failed');
  });

  test('does not take the box of another chat for its own', async () => {
    editor.set('Merhaba');
    editor.distort = null;
    const replaced = page.replaceBox('Hello', here);
    const other = editor.box.cloneNode() as HTMLElement;
    other.innerHTML = '<p>Hello</p>';
    editor.box.replaceWith(other);
    expect(await replaced).not.toBe('replaced');
  });

  test.each(['replaceBox', 'restoreBox'] as const)('%s leaves the draft of another chat alone when the chat changes while it waits', async (method) => {
    editor.set('Merhaba');
    let isHere = true;
    const done = page[method]('<p>Hello</p>', () => isHere);
    isHere = false; editor.set('başka taslak');
    expect(await done).not.toBe(true);
    expect(editor.text).toBe('başka taslak');
  });

  test('the draft is left alone also when the address has not changed yet', async () => {
    editor.set('Merhaba');
    const done = page.replaceBox('Hello', here);
    editor.set('başka taslak');
    expect(await done).toBe('untouched');
    expect(editor.text).toBe('başka taslak');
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
    await page.replaceBox('Hello', here);
    expect(await page.restoreBox(saved!, here)).toBe(true);
    expect(editor.box.innerHTML).toBe(before);
  });
});

describe('sending', () => {
  test('presses the send button and reports an emptied box', async () => {
    editor.set('Hello');
    expect(await page.send('Hello', here)).toBe('sent');
    expect(editor.sent).toEqual(['Hello']);
  });
  test.each([['send', false], ['record', false], ['something new', false], ['edit', true], ['schedule', true], ['forward', true]])('in the state %s Enter belongs to Telegram: %s', (state, isTelegrams) => {
    editor.state = state; editor.set('Hello');
    expect(page.hasOtherUse()).toBe(isTelegrams);
  });
  test.each(['record', 'edit', 'schedule'])('never presses the button in the state %s', async (state) => {
    editor.state = state; editor.set('Hello');
    expect(await page.send('Hello', here)).toBe('failed');
    expect(editor.sent).toEqual([]);
  });
  test('reports when Telegram does not send', async () => {
    editor.set('Hello'); editor.blocked = true;
    expect(await page.send('Hello', here)).toBe('failed');
  });
  test('a message that is out counts as sent although the box is emptied late', async () => {
    editor.set('Hello'); editor.emptiesAfterMs = 2600;
    expect(await page.send('Hello', here)).toBe('sent');
    expect(editor.text).toBe('');
  });
  test('does not press the button for another text, as after a change of chat', async () => {
    editor.set('başka taslak');
    expect(await page.send('Hello', here)).toBe('failed');
    editor.set('Hello');
    expect(await page.send('Hello', () => false)).toBe('failed');
    expect(editor.sent).toEqual([]);
  });
  test('does not press the button under an open dialog', async () => {
    editor.set('Hello'); editor.openDialog('newer');
    expect(await page.send('Hello', here)).toBe('failed');
    expect(editor.sent).toEqual([]);
  });
  test('waits a moment for the button to follow the new text', async () => {
    editor.set('Hello');
    const ready = editor.button.className; editor.button.className = 'Button record main-button';
    setTimeout(() => { editor.button.className = ready; }, 100);
    expect(await page.send('Hello', here)).toBe('sent');
  });
  test('reports when Telegram asks first', async () => {
    editor.set('Hello'); editor.asks = true;
    expect(await page.send('Hello', here)).toBe('asking');
  });
});

describe('what Enter means now', () => {
  test('a tall box whose middle is scrolled out of sight is not covered', () => {
    const area = document.querySelector('.composer-wrapper')!;
    editor.box.getBoundingClientRect = () => new DOMRect(0, 400, 500, 440);
    area.getBoundingClientRect = () => new DOMRect(0, 680, 500, 160);
    document.elementFromPoint = (_x, y) => (y >= 680 ? editor.box : document.querySelector('.MessageList'));
    expect(page.isBoxCovered()).toBe(false);
    document.elementFromPoint = () => document.body;
    expect(page.isBoxCovered()).toBe(true);
    delete (document as Partial<Document>).elementFromPoint;
  });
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
    for (const key of ['Ctrl+Enter', 'Strg+Eingabe', 'Ctrl + Enter']) {
      editor.sendKey = key; editor.set('a');
      expect(page.sendsWithEnter()).toBe(false);
    }
  });
});
