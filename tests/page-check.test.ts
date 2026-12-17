// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { isNeededForSending, TelegramPage } from '../extension/src/page-adapter.ts';
import { PageCheck } from '../extension/src/page-check.ts';

const html = readFileSync('tests/fixtures/private-chat.html', 'utf8');
let page: TelegramPage;
/** Stands for Telegram renaming a class in an update. */
const rename = (selector: string, from: string) => {
  for (const element of document.querySelectorAll(selector)) element.classList.replace(from, 'renamed-by-telegram');
};
/** The recorded chat with ten messages, enough for a verdict on their content. */
const withTen = () => {
  document.body.innerHTML = html;
  const last = document.querySelector('#message-104')!;
  for (let i = 105; i < 112; i++) {
    const copy = last.cloneNode(true) as Element;
    copy.id = `message-${i}`;
    copy.setAttribute('data-message-id', String(i));
    last.parentElement!.append(copy);
  }
};
beforeEach(() => {
  withTen();
  location.hash = '#1000001';
  page = new TelegramPage(document);
});

describe('missing parts', () => {
  test('nothing is missing on the recorded page', () => {
    expect(page.missingParts()).toEqual([]);
  });

  test.each([
    ['.MiddleHeader', 'MiddleHeader', 'sohbet başlığı'],
    ['.header-tools', 'header-tools', 'sohbet başlığı'],
    ['.MessageList', 'MessageList', 'mesaj listesi'],
    ['.message-list-item', 'message-list-item', 'mesajlar'],
    ['.content-inner', 'content-inner', 'mesajların içeriği'],
    ['.text-content', 'text-content', 'mesajların metni'],
    ['.main-button', 'main-button', 'gönder düğmesi'],
  ])('a renamed %s is reported as "%s"', (selector, name, part) => {
    rename(selector, name);
    expect(page.missingParts()).toEqual([part]);
  });

  test('a renamed message box and a renamed id are reported', () => {
    document.querySelector('#editable-message-text')!.id = 'renamed';
    expect(page.missingParts()).toEqual(['mesaj kutusu']);
    withTen();
    for (const element of document.querySelectorAll('[data-message-id]')) element.removeAttribute('data-message-id');
    expect(page.missingParts()).toEqual(['mesajlar']);
  });

  test('an address that names a chat without the chat on the page is reported, no chat at all is not', () => {
    document.querySelector('.messages-layout')!.classList.replace('messages-layout', 'renamed-by-telegram');
    expect(page.missingParts()).toEqual(['açık sohbet']);
    location.hash = '';
    expect(page.missingParts()).toEqual([]);
  });

  test('a channel in which the owner cannot write has no message box, and that is in order', () => {
    document.querySelector('.Composer')!.remove();
    document.querySelector('.middle-column-footer')!.classList.add('no-composer');
    expect(page.missingParts()).toEqual([]);
  });

  test('many messages without text, such as photos, raise no alarm', () => {
    for (const content of document.querySelectorAll('.message-content')) content.classList.replace('text', 'media');
    for (const text of document.querySelectorAll('.text-content')) text.remove();
    expect(page.missingParts()).toEqual([]);
  });

  test.each(['#1000001_pinned', '#1000001_scheduled', '#1000001_15_scheduled'])('the view %s, which has a list of its own, raises no alarm', (hash) => {
    location.hash = hash;
    expect(page.missingParts()).toEqual([]);
  });

  test('the chat id is read from the address alone, also when the chat is not found on the page', () => {
    document.querySelector('.messages-layout')!.classList.replace('messages-layout', 'renamed-by-telegram');
    expect(page.addressChatId()).toBe('1000001');
    expect(page.openChat()).toBeNull();
    location.hash = '#-1000002_15';
    expect(page.addressChatId()).toBe('-1000002');
  });

  test('an address that no longer names a chat by its number is reported', () => {
    location.hash = '#@test_partner';
    expect(page.missingParts()).toEqual(['sohbet adresi']);
  });

  test('parts that sending needs are told apart from parts that only reading needs', () => {
    expect(['açık sohbet', 'sohbet adresi', 'mesaj kutusu', 'gönder düğmesi'].every(isNeededForSending)).toBe(true);
    expect(['sohbet başlığı', 'mesaj listesi', 'mesajlar', 'mesajların içeriği', 'mesajların metni'].some(isNeededForSending)).toBe(false);
  });

  test('a few messages without text, such as photos, raise no alarm', () => {
    document.body.innerHTML = html;
    // A photo's bubble carries no text marker of Telegram's.
    for (const content of document.querySelectorAll('.message-content')) content.classList.replace('text', 'media');
    for (const text of document.querySelectorAll('.text-content')) text.remove();
    expect(page.missingParts()).toEqual([]);
  });

  test.each(['poll', 'media'])('bubbles marked as text that are a %s, such as polls and places, raise no alarm', (kind) => {
    for (const content of document.querySelectorAll('.message-content')) content.classList.add(kind);
    for (const text of document.querySelectorAll('.text-content')) text.remove();
    expect(page.missingParts()).toEqual([]);
  });

  test('text bubbles whose text is not found are reported, also when there are only three', () => {
    document.body.innerHTML = html;
    for (const text of document.querySelectorAll('.text-content')) text.remove();
    expect(page.missingParts()).toEqual(['mesajların metni']);
  });

  test('a chat that is loading, or empty, is in order', () => {
    document.querySelector('.messages-container')!.outerHTML = '<div class="Loading"></div>';
    expect(page.missingParts()).toEqual([]);
    document.body.innerHTML = readFileSync('tests/fixtures/empty-chat.html', 'utf8');
    for (const message of document.querySelectorAll('.message-list-item')) message.remove();
    expect(page.missingParts()).toEqual([]);
  });
});

describe('page check', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  let missing: string[];
  const changes: (string[] | null)[] = [];
  const make = () => { changes.length = 0; missing = []; return new PageCheck(() => missing as string[] | null, (p) => changes.push(p)); };

  test('reports a part only when it stays missing for 3 seconds', () => {
    const check = make();
    missing = ['mesaj kutusu']; check.scan();
    vi.advanceTimersByTime(2000);
    missing = []; check.scan();
    vi.advanceTimersByTime(5000);
    expect(changes).toEqual([]);
    missing = ['mesaj kutusu']; check.scan();
    vi.advanceTimersByTime(3100);
    expect(changes).toEqual([['mesaj kutusu']]);
    expect(check.problem).toEqual(['mesaj kutusu']);
  });

  test('a look that was not taken, as in a chat without a language, keeps the problem', () => {
    const check = make();
    missing = ['a']; check.scan(); vi.advanceTimersByTime(3100);
    (missing as unknown) = null; check.scan(); vi.advanceTimersByTime(5000);
    expect(changes).toEqual([['a']]);
    expect(check.problem).toEqual(['a']);
  });

  test('a problem that changes is told again', () => {
    const check = make();
    missing = ['a']; check.scan(); vi.advanceTimersByTime(3100);
    missing = ['a', 'b']; check.scan();
    expect(changes).toEqual([['a'], ['a', 'b']]);
  });

  test('reports once, and again when the page is in order', () => {
    const check = make();
    missing = ['a']; check.scan(); vi.advanceTimersByTime(3100);
    check.scan(); vi.advanceTimersByTime(5000);
    missing = []; check.scan();
    expect(changes).toEqual([['a'], null]);
    expect(check.problem).toBeNull();
  });
});
