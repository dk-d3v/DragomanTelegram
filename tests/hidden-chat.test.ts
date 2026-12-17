// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { TelegramPage } from '../extension/src/page-adapter.ts';
import { FakeEditor, installClipboard } from './fake-editor.ts';

/**
 * Recorded on the live page, 2026-12-17: after the owner opens a member's chat from a group
 * and comes back, Telegram keeps the chat before in the page as a hidden copy, a slide marked
 * `Transition_slide-inactive`, with its own header, box and send button. The copy can come
 * first in the page.
 */
installClipboard();
let page: TelegramPage;
let editor: FakeEditor;
const here = () => true;

function addHiddenCopies(): void {
  const header = document.querySelector('.MiddleHeader > .Transition > .Transition_slide-active')!;
  const footer = document.querySelector('#editable-message-text')!.closest('.Transition_slide-active')!;
  for (const slide of [header, footer]) {
    const copy = slide.cloneNode(true) as Element;
    copy.classList.replace('Transition_slide-active', 'Transition_slide-inactive');
    for (const title of copy.querySelectorAll('.ChatInfo h3')) title.textContent = 'Other chat';
    for (const list of copy.querySelectorAll('.MessageList')) list.remove();
    slide.before(copy);
  }
  const hiddenBox = document.querySelector('.Transition_slide-inactive #editable-message-text')!;
  hiddenBox.innerHTML = '<p>gizli kutu</p>';
}

beforeEach(() => {
  document.body.className = '';
  document.body.innerHTML = readFileSync('tests/fixtures/private-chat.html', 'utf8');
  location.hash = '#1000001';
  addHiddenCopies();
  page = new TelegramPage(document);
  editor = new FakeEditor();
});
afterEach(() => editor.stop());

test('the box, its area and the send button are those of the chat on screen, not of the hidden copy', () => {
  editor.set('Merhaba');
  expect(page.messageBox()).toBe(editor.box);
  expect(page.composeArea()!.contains(editor.box)).toBe(true);
  expect(page.readBox()!.text).toBe('Merhaba');
});

test('the title is that of the chat on screen', () => {
  expect(page.openChat()!.title).not.toBe('Other chat');
});

test('the translation goes into the box on screen and is sent from there', async () => {
  editor.set('Merhaba');
  expect(await page.replaceBox('Hello', here)).toBe('replaced');
  expect(editor.text).toBe('Hello');
  expect(await page.send('Hello', here)).toBe('sent');
  expect(editor.sent).toEqual(['Hello']);
  expect(document.querySelector('.Transition_slide-inactive #editable-message-text')!.textContent).toBe('gizli kutu');
});

test('nothing is reported missing because of the hidden copy', () => {
  expect(page.missingParts()).toEqual([]);
});
