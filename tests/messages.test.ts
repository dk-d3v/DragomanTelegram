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
    expect(page.readMessage('102')).toEqual({ author: 'partner', text: 'The first text', mentions: [] });
  });

  test('a service message has no text, and an unknown id no message', () => {
    expect(page.readMessage('101')).toEqual({ author: 'partner', text: null, mentions: [] });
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

  test('the names of mentions in a message are reported, by the marks Telegram gives them', () => {
    query('#message-103 .text-content').firstChild!.replaceWith('Ask ', Object.assign(document.createElement('a'), { textContent: 'Ann Lee' }), ' and ', Object.assign(document.createElement('a'), { textContent: '@bob_k' }), ' now');
    const [name, user] = [...document.querySelectorAll('#message-103 .text-content a')];
    name!.setAttribute('data-entity-type', 'MessageEntityMentionName');
    user!.setAttribute('data-entity-type', 'MessageEntityMention');
    expect(page.readMessage('103')).toEqual({ author: 'partner', text: 'Ask Ann Lee and @bob_k now', mentions: ['Ann Lee', '@bob_k'] });
    expect(page.contextBefore('104', 1)).toEqual([{ from: 'partner', text: 'Ask Ann Lee and @bob_k now', mentions: ['Ann Lee', '@bob_k'] }]);
  });

  test('a mentioned name with an emoji in it is read the way the text is, so that it can be hidden', () => {
    const text = query('#message-103 .text-content');
    text.firstChild!.replaceWith('Hi ', Object.assign(document.createElement('a'), { innerHTML: 'Ann <img alt="🌸"> Lee' }), '!');
    text.querySelector('a')!.setAttribute('data-entity-type', 'MessageEntityMentionName');
    const message = page.readMessage('103')!;
    expect(message.mentions).toEqual(['Ann 🌸 Lee']);
    expect(message.text).toContain(message.mentions[0]);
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

describe('context', () => {
  test('is the last messages with text, oldest first, with their author, and no names', () => {
    query('#message-103').classList.add('own');
    expect(page.contextBefore(null, 5)).toEqual([
      { from: 'partner', text: 'The first text', mentions: [] }, { from: 'owner', text: 'The second text', mentions: [] },
      { from: 'partner', text: 'The third text', mentions: [] },
    ]);
  });

  test('ends before the given message, and can be switched off', () => {
    expect(page.contextBefore('104', 5).map(({ text }) => text)).toEqual(['The first text', 'The second text']);
    expect(page.contextBefore(null, 1)).toHaveLength(1);
    expect(page.contextBefore(null, 0)).toEqual([]);
  });

  test('cuts very long messages', () => {
    query('#message-104 .text-content').firstChild!.textContent = 'a'.repeat(5000);
    expect(page.contextBefore(null, 1)[0]!.text).toHaveLength(601);
  });

  test('in a group, the senders are told apart by number, never by name or id', () => {
    const group = (peer: string, ...ids: string[]) => {
      const box = document.createElement('div');
      box.className = 'sender-group-container';
      box.innerHTML = `<div class="Avatar" data-peer-id="${peer}"></div>`;
      for (const id of ids) box.append(query(`#message-${id}`));
      return box;
    };
    const place = query('#message-101').parentElement!;
    place.append(group('555', '102'), group('777', '103'), group('555', '104'));
    const context = page.contextBefore(null, 5);
    expect(context.map(({ speaker }) => speaker)).toEqual([1, 2, 1]);
    expect(JSON.stringify(context)).not.toMatch(/555|777/);
  });
});

describe('the message the owner replies to', () => {
  // The panel as the live page showed it on 2026-12-19, names replaced.
  const panel = (text: string, icons = '<i class="icon icon-reply" aria-hidden="true"></i>', state = 'open shown') =>
    query('.Composer').insertAdjacentHTML('afterbegin', `<div class="ComposerEmbeddedMessage opacity-transition fast ${state} animated"><div class="ComposerEmbeddedMessage_inner peer-color-2"><div class="embedded-left-icon" role="button" tabindex="0">${icons}</div><div class="DbUwzy9t peer-color-2 Cm9Nsgvf EmbeddedMessage inside-input no-selection"><div class="ripple-container"></div><div class="message-text"><p class="embedded-text-wrapper shared-canvas-container">${text}</p><div class="message-title"><span class="embedded-sender-wrapper"><span class="embedded-sender">Test Partner</span></span></div></div></div><button type="button" class="Button embedded-cancel" aria-label="Cancel"></button></div></div>`);
  const quote = '<i class="icon icon-reply" aria-hidden="true"></i><i class="icon icon-quote quote-reply" aria-hidden="true"></i>';
  const setText = (id: string, html: string) => {
    const text = query(`#message-${id} .text-content`);
    text.innerHTML = html + text.querySelector('.MessageMeta')!.outerHTML;
  };

  test('is none while the box replies to nothing', () => {
    expect(page.repliedMessageId()).toBeNull();
  });

  test('is found by its text', () => {
    panel('The second text');
    expect(page.repliedMessageId()).toBe('103');
  });

  test('a text that only begins the same is not the message', () => {
    panel('The second');
    expect(page.repliedMessageId()).toBeNull();
  });

  test('a long text is found by the part that the panel shows', () => {
    setText('102', `${'line one\n'.repeat(40)}end`.replace(/\n/g, '<br>'));
    panel(`${'line one\n'.repeat(28)}line…`);
    expect(page.repliedMessageId()).toBe('102');
  });

  test('a quote is found inside the message it was taken from', () => {
    panel('second', quote);
    expect(page.repliedMessageId()).toBe('103');
  });

  test('emoji and line breaks are read alike in the panel and in the message', () => {
    setText('103', 'Hi <img alt="✅" class="emoji"><br>there');
    panel('Hi <img alt="✅" class="emoji emoji-small">\nthere');
    expect(page.repliedMessageId()).toBe('103');
  });

  test('of two messages with the same text, the newer one is taken', () => {
    setText('102', 'ok');
    setText('104', 'ok');
    panel('ok');
    expect(page.repliedMessageId()).toBe('104');
  });

  test('a panel for editing or one that is closing is no reply', () => {
    panel('The second text', '<i class="icon icon-edit" aria-hidden="true"></i>');
    expect(page.repliedMessageId()).toBeNull();
    query('.ComposerEmbeddedMessage').remove();
    panel('The second text', undefined, 'shown');
    expect(page.repliedMessageId()).toBeNull();
  });

  test('a message that is not in the list, such as one of another chat, is not found', () => {
    panel('Something from elsewhere');
    expect(page.repliedMessageId()).toBeNull();
  });

  test('is marked in the context when it is among the last messages', () => {
    expect(page.contextBefore(null, 5, '103')).toEqual([
      { from: 'partner', text: 'The first text', mentions: [] },
      { from: 'partner', text: 'The second text', mentions: [], repliedTo: true },
      { from: 'partner', text: 'The third text', mentions: [] },
    ]);
  });

  test('is put at the start of the context when it is older than the last messages', () => {
    expect(page.contextBefore(null, 1, '102')).toEqual([
      { from: 'partner', text: 'The first text', mentions: [], repliedTo: true },
      { from: 'partner', text: 'The third text', mentions: [] },
    ]);
  });

  test('is left out when the context is switched off, or when it has no text', () => {
    expect(page.contextBefore(null, 0, '102')).toEqual([]);
    expect(page.contextBefore(null, 1, '101')).toEqual([{ from: 'partner', text: 'The third text', mentions: [] }]);
    expect(page.contextBefore(null, 1, '999')).toEqual([{ from: 'partner', text: 'The third text', mentions: [] }]);
  });

  test('keeps its sender apart from the others in a group', () => {
    const group = (peer: string, ...ids: string[]) => {
      const box = document.createElement('div');
      box.className = 'sender-group-container';
      box.innerHTML = `<div class="Avatar" data-peer-id="${peer}"></div>`;
      for (const id of ids) box.append(query(`#message-${id}`));
      return box;
    };
    query('#message-101').parentElement!.append(group('555', '102'), group('777', '103', '104'));
    expect(page.contextBefore(null, 1, '102').map(({ speaker, repliedTo }) => ({ speaker, repliedTo }))).toEqual([
      { speaker: 1, repliedTo: true }, { speaker: 2, repliedTo: undefined },
    ]);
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
    expect(block('102')[0]!.querySelector('.tt-text')!.textContent).toBe('İlk\nmetin');
    expect(block('102')[0]!.querySelector('.tt-label')!.textContent).toBe('Çeviri: ');
    expect(block('102')[0]!.lang).toBe('tr');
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

  test('an older message offers its translation with one button', () => {
    const act = vi.fn();
    view.draw('102', { status: 'offer' }, act);
    const button = block('102')[0]!.querySelector('button')!;
    expect(button.textContent).toBe('Çevir');
    button.click();
    expect(act).toHaveBeenCalledOnce();
  });

  test('a translation can be asked for again, with a button that has a name', () => {
    const act = vi.fn();
    view.draw('102', { status: 'done', text: 'Merhaba' }, act);
    const again = block('102')[0]!.querySelector('button')!;
    expect(again.getAttribute('aria-label')).toBe('Yeniden çevir');
    expect(block('102')[0]!.querySelector('.tt-text')!.textContent).toBe('Merhaba');
    again.click();
    expect(act).toHaveBeenCalledOnce();
  });

  test('"already Turkish" is said only when the owner asked', () => {
    view.draw('102', { status: 'same', asked: true }, () => {});
    expect(block('102')[0]!.textContent).toBe('Zaten Türkçe');
  });

  test('the Turkish original of a sent message is marked as such for a screen reader', () => {
    view.draw('103', { status: 'original', text: 'Selam' }, () => {});
    expect(block('103')[0]!.querySelector('.tt-text')!.textContent).toBe('Selam');
    expect(block('103')[0]!.dataset.status).toBe('original');
    expect(block('103')[0]!.querySelector('.tt-label')!.textContent).toBe('Türkçe aslı: ');
  });

  test('the translation of a message with hidden text stays hidden until the owner asks', () => {
    query('#message-102 .text-content').insertAdjacentHTML('afterbegin', '<span data-entity-type="MessageEntitySpoiler"><span>secret</span></span>');
    view.draw('102', { status: 'done', text: 'gizli şey' }, () => {});
    const shown = block('102')[0]!;
    expect(shown.dataset.concealed).toBe('true');
    const reveal = [...shown.querySelectorAll('button')].find((button) => button.textContent === 'Göster')!;
    expect(shown.querySelector('.tt-text')!.getAttribute('aria-hidden')).toBe('true');
    reveal.click();
    expect(block('102')[0]!.dataset.concealed).toBeUndefined();
    expect(block('102')[0]!.querySelector('.tt-text')!.hasAttribute('aria-hidden')).toBe(false);
    view.draw('102', { status: 'done', text: 'gizli şey' }, () => {});
    expect(block('102')[0]!.dataset.concealed).toBeUndefined(); // Not hidden again by a redraw.
  });

  test('a message that left the page is skipped', () => {
    expect(() => view.draw('999', { status: 'pending' }, () => {})).not.toThrow();
  });
});

test('reads a question of the contest bot and its sender', () => {
  const question = readFileSync(new URL('./fixtures/contest-question.html', import.meta.url), 'utf8');
  query('.messages-container').insertAdjacentHTML('beforeend', question);
  expect(page.senderOf('4488251')).toBe('8115095173');
  expect(page.messageTime('4488251')).toBe('18:08');
  expect(page.readMessage('4488251')?.text?.replace(/\u00a0/g, ' ')).toContain('Word: OTENF');
  expect(page.readMessage('4488251')?.text).not.toContain('18:08');
});

test('a contest note is drawn once under the question, apart from the translation', () => {
  const view = new MessageView(page);
  view.draw('102', { status: 'done', text: 'İlk metin' }, () => {});
  view.note('102', 'Dragoman cevap verdi: OFTEN');
  view.note('102', 'Yarışma: cevap gönderilemedi');
  const notes = document.querySelectorAll('.tt-contest');
  expect(notes).toHaveLength(1);
  expect(notes[0]!.textContent).toBe('Yarışma: cevap gönderilemedi');
  expect(notes[0]!.getAttribute('lang')).toBe('tr');
  expect(document.querySelectorAll('.tt-translation')).toHaveLength(1);
  view.note('999', 'nowhere'); // A question no longer on screen.
});
