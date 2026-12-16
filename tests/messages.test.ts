import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { MessageView } from '../extension/src/message-view.ts';
import { TelegramPage } from '../extension/src/page-adapter.ts';

const html = readFileSync(new URL('./fixtures/private-chat.html', import.meta.url), 'utf8');
let document: Document;
let page: TelegramPage;
const query = (selector: string) => document.querySelector<HTMLElement>(selector)!;
const load = (hash = '#1000001') => {
  document = new JSDOM(`<body>${html}</body>`, { url: `https://web.telegram.org/a/${hash}` }).window.document;
  page = new TelegramPage(document);
};
beforeEach(() => load());

describe('reading messages', () => {
  test('lists each message once, service messages included', () => {
    expect(page.messageIds()).toEqual(['101', '102', '103', '104']);
  });

  test('reads the text without the time', () => {
    expect(page.readMessage('102')).toEqual({ author: 'partner', text: 'The first text' });
  });

  test('a service message has no text, and an unknown id no message', () => {
    expect(page.readMessage('101')).toEqual({ author: 'partner', text: null });
    expect(page.readMessage('999')).toBeNull();
  });

  test('there are no ids while Telegram is loading the chat', () => {
    query('.messages-container').outerHTML = '<div class="Loading"><div class="Spinner"></div></div>';
    expect(page.messageIds()).toBeNull();
  });

  test('a list that still belongs to the chat before is not read', () => {
    load('#2000002');
    expect(page.messageIds()).toBeNull();
  });

  // The keys follow Telegram's source; a group with topics was not seen on the page.
  test.each([['#1000001_20', '1000001_20_thread'], ['#1000001', '1000001_-1_thread']])('the address %s reads the list %s', (hash, key) => {
    load(hash);
    const list = query('.MessageList');
    list.dataset.listKey = '1000001_10_thread';
    expect(page.messageIds()).toBeNull();
    list.dataset.listKey = key;
    expect(page.messageIds()).toHaveLength(4);
  });

  test.each(['pinned', 'scheduled', '20_scheduled'])('the view of %s messages is left alone', (view) => {
    load(`#1000001_${view}`);
    query('.MessageList').dataset.listKey = `1000001_${view.includes('_') ? view : `-1_${view}`}`;
    expect(page.messageIds()).toBeNull();
    expect(page.bubbleContent('102')).toBeNull();
  });

  test('a list without any content yet counts as loading', () => {
    query('.messages-container').remove();
    expect(page.messageIds()).toBeNull();
  });

  test('a message of the owner', () => {
    query('#message-103').classList.add('own');
    expect(page.readMessage('103')!.author).toBe('owner');
  });

  test('emoji images, line breaks and reactions', () => {
    const text = query('#message-103 .text-content');
    text.innerHTML = 'Hi <img src="" class="emoji emoji-small opacity-transition slow shown open" alt="✅" draggable="false"><br>there<div class="Reactions">3</div>' + text.querySelector('.MessageMeta')!.outerHTML;
    expect(page.readMessage('103')!.text).toBe('Hi ✅\nthere');
  });

  test('a reply is read without the message it quotes', () => {
    query('#message-103 .content-inner').insertAdjacentHTML('afterbegin', '<div class="message-subheader"><div class="DbUwzy9t peer-color-6 Cm9Nsgvf EmbeddedMessage no-selection"><div class="ripple-container"></div><div class="message-text"><p class="embedded-text-wrapper shared-canvas-container">Quoted</p><div class="message-title"><span class="embedded-sender-wrapper"><span class="embedded-sender">Test Partner</span></span></div></div></div></div>');
    expect(page.readMessage('103')!.text).toBe('The second text');
  });
});

describe('drawing a translation', () => {
  const block = (id: string) => document.querySelectorAll<HTMLElement>(`#message-${id} .tt-translation`);
  let view: MessageView;
  beforeEach(() => { view = new MessageView(page); });

  test('stands in the bubble under the text and leaves the text as it was', () => {
    view.draw('102', { status: 'pending' }, () => {});
    expect(block('102')[0]!.textContent).toBe('Çevriliyor…');
    view.draw('102', { status: 'done', text: 'İlk\nmetin' }, () => {});
    expect(block('102')).toHaveLength(1);
    expect(block('102')[0]).toMatchObject({ textContent: 'İlk\nmetin', lang: 'tr' });
    expect(block('102')[0]!.previousElementSibling!.classList).toContain('text-content');
    expect(page.readMessage('102')!.text).toBe('The first text');
  });

  test('is not built again without a change, and is put back when it was removed', () => {
    const draw = () => view.draw('102', { status: 'done', text: 'x' }, () => {});
    draw();
    const [first] = block('102');
    draw();
    expect(block('102')[0]).toBe(first);
    first!.remove();
    draw();
    expect(block('102')).toHaveLength(1);
  });

  test('a message already in Turkish gets nothing under it', () => {
    view.draw('102', { status: 'pending' }, () => {});
    view.draw('102', { status: 'same' }, () => {});
    expect(block('102')).toHaveLength(0);
  });

  test('translated text is never read as HTML', () => {
    view.draw('102', { status: 'done', text: '<img src=x>' }, () => {});
    expect(block('102')[0]!.querySelector('img')).toBeNull();
  });

  test('a failure names the problem and offers another try that Telegram does not see', () => {
    const retry = vi.fn(); const telegram = vi.fn();
    document.addEventListener('click', telegram);
    view.draw('102', { status: 'failed', code: 'TIMEOUT', detail: '' }, retry);
    expect(block('102')[0]!.textContent).toBe('Çeviri çok uzun sürdü. Tekrar dene');
    block('102')[0]!.querySelector('button')!.click();
    expect(retry).toHaveBeenCalledOnce();
    expect(telegram).not.toHaveBeenCalled();
  });

  test('a message that left the page is skipped', () => {
    expect(() => view.draw('999', { status: 'pending' }, () => {})).not.toThrow();
  });
});
