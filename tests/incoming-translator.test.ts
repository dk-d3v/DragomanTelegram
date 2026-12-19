import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { IncomingTranslator, type MessageState } from '../extension/src/incoming-translator.ts';
import type { Language } from '../extension/src/settings.ts';
import { TranslationCache } from '../extension/src/translation-cache.ts';
import { UsageLimit } from '../extension/src/usage-limit.ts';
import type { ContextMessage, HostResponse, TranslationItem } from '../shared/protocol.ts';
// ContextMessage is the type of what reaches the translator.
import { FakeStorage } from './fake-storage.ts';

interface Row { id: string; author?: 'partner' | 'owner'; text?: string | null; mentions?: string[] }

const english: Language = { id: 'en', name: 'İngilizce', prompt: 'p', mixed: false };
let chat: string | null;
let view: string;
let rows: Row[] | null;
let drawn: { chat: string | null; id: string; state: MessageState | 'removed'; act: () => void }[];
let sent: { items: TranslationItem[]; language: string; context: ContextMessage[] }[];
let answer: (items: TranslationItem[]) => HostResponse | Promise<HostResponse>;
let language: Language | null;
let contextSize: number;
let limits: (string | null)[];
let storage: FakeStorage;
let translator: IncomingTranslator;

const translated = (items: TranslationItem[]): HostResponse =>
  ({ id: 'r', type: 'result', ms: 1, items: items.map(({ key, text }) => ({ key, text: `TR ${text}` })) });
const texts = () => sent.map(({ items }) => items.map(({ text }) => text));
const last = (id: string) => drawn.findLast((entry) => entry.chat === chat && entry.id === id)?.state;
const passTime = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const range = (from: number, to: number, author?: 'owner'): Row[] => Array.from({ length: to - from + 1 }, (_, i) => ({ id: `${from + i}`, author }));

function start(): void {
  const page = {
    openChat: () => (chat === null ? null : { id: chat, view, title: 'T' }),
    messageIds: () => rows?.map(({ id }) => id) ?? null,
    readMessage: (id: string) => {
      const row = rows?.find((entry) => entry.id === id);
      return row ? { author: row.author ?? 'partner' as const, text: row.text === undefined ? `text ${id}` : row.text, mentions: row.mentions ?? [] } : null;
    },
    contextBefore: (id: string | null, size: number) =>
      size === 0 ? [] : [{ from: 'partner' as const, text: `before ${id} with Ann Lee`, mentions: ['Ann Lee'] }],
  };
  const messageView = {
    draw: (id: string, state: MessageState, act: () => void) => { drawn.push({ chat, id, state, act }); },
    remove: (id: string) => { drawn.push({ chat, id, state: 'removed', act: () => {} }); },
  };
  const usage = new UsageLimit((detail) => limits.push(detail));
  const cache = new TranslationCache(storage, () => translator.scan());
  translator = new IncomingTranslator({
    page, view: messageView, cache,
    language: () => language,
    contextSize: () => contextSize,
    onAnswer: (response) => usage.see(response),
    send: async (items, used, context) => {
      sent.push({ items, language: used.name, context });
      return answer(items);
    },
  });
}

async function open(id: string, content: Row[], topic = ''): Promise<void> {
  chat = id; view = id + topic; rows = content;
  translator.scan();
  await passTime(200);
}
async function show(...content: Row[]): Promise<void> {
  rows = content;
  translator.scan();
  await passTime(200);
}

beforeEach(() => {
  vi.useFakeTimers();
  chat = null; view = ''; rows = []; drawn = []; sent = []; answer = translated; language = english;
  contextSize = 15; limits = []; storage = new FakeStorage();
  start();
});
afterEach(() => { vi.useRealTimers(); });

test('opening a chat translates its newest 20 messages of the partner, newest first, in batches of ten', async () => {
  await open('7', [...range(1, 25), { id: '26', author: 'owner' }]);
  expect(sent.map(({ items }) => items.length)).toEqual([10, 10]);
  expect(texts()[0]).toContain('text 25');
  expect(last('25')).toEqual({ status: 'done', text: 'TR text 25' });
  expect(last('5')).toEqual({ status: 'offer' });
  expect(last('26')).toBeUndefined();
});

test('an older message is translated when its button is pressed', async () => {
  await open('7', range(1, 25));
  drawn.findLast((entry) => entry.id === '3')!.act();
  await passTime(200);
  expect(texts().at(-1)).toEqual(['text 3']);
  expect(last('3')).toEqual({ status: 'done', text: 'TR text 3' });
});

test('reopening a chat shows its translations at once, with no new request, also after a restart', async () => {
  await open('7', range(1, 3));
  expect(sent).toHaveLength(1);
  start(); // A new page, with the same stored translations.
  drawn = [];
  await open('7', range(1, 3));
  expect(sent).toHaveLength(1);
  expect(last('3')).toEqual({ status: 'done', text: 'TR text 3' });
});

test('a translation stored for one chat is not used for the same message number in another', async () => {
  await open('7', range(1, 2));
  await open('8', range(1, 2));
  expect(sent).toHaveLength(2);
});

test('each request carries the context before its messages, and none with the context size 0', async () => {
  await open('7', range(1, 1));
  await show(...range(1, 2));
  expect(sent.at(-1)!.context).toEqual([{ from: 'partner', text: 'before 2 with @member1' }]);
  contextSize = 0;
  await show(...range(1, 3));
  expect(sent.at(-1)!.context).toEqual([]);
});

test('a new message of the partner is translated', async () => {
  await open('7', [{ id: '1' }]);
  await show({ id: '1' }, { id: '2', text: 'Hello' });
  expect(texts().at(-1)).toEqual(['Hello']);
});

test('a new message whose caption comes later, as an album may, is translated when the caption is there', async () => {
  await open('7', [{ id: '1', author: 'owner' }]);
  await show({ id: '1', author: 'owner' }, { id: '2', text: null });
  expect(texts()).toEqual([]);
  await show({ id: '1', author: 'owner' }, { id: '2', text: 'Look at these' });
  expect(texts()).toEqual([['Look at these']]);
  expect(last('2')).toEqual({ status: 'done', text: 'TR Look at these' });
});

test('an edited message is translated again', async () => {
  await open('7', [{ id: '1', text: 'Hello' }]);
  await show({ id: '1', text: 'Hello, friend' });
  expect(texts()).toEqual([['Hello'], ['Hello, friend']]);
  expect(last('1')).toEqual({ status: 'done', text: 'TR Hello, friend' });
});

test('"translate again" asks once more and replaces the stored translation', async () => {
  await open('7', [{ id: '1' }]);
  answer = (items) => ({ id: 'r', type: 'result', ms: 1, items: items.map(({ key }) => ({ key, text: 'better' })) });
  drawn.findLast((entry) => entry.id === '1')!.act();
  await passTime(200);
  expect(last('1')).toEqual({ status: 'done', text: 'better' });
  start(); drawn = [];
  await open('7', [{ id: '1' }]);
  expect(last('1')).toEqual({ status: 'done', text: 'better' });
});

test('a message already in Turkish says so only when the owner asked', async () => {
  answer = (items) => ({ id: 'r', type: 'result', ms: 1, items });
  await open('7', range(1, 25));
  expect(last('25')).toEqual({ status: 'same' });
  drawn.findLast((entry) => entry.id === '3')!.act();
  await passTime(200);
  expect(last('3')).toEqual({ status: 'same', asked: true });
});

test('the usage limit is told once, the messages offer a later try, and the notice goes when it works again', async () => {
  answer = () => ({ id: 'r', type: 'error', code: 'USAGE_LIMIT', message: 'resets 6pm' });
  await open('7', range(1, 25));
  expect(limits).toEqual(['resets 6pm']);
  expect(last('25')).toEqual({ status: 'offer' });
  answer = translated;
  drawn.findLast((entry) => entry.id === '25')!.act();
  await passTime(200);
  expect(limits).toEqual(['resets 6pm', null]);
});

test('a chat without a language is left alone, and choosing one translates its newest messages', async () => {
  language = null;
  await open('7', range(1, 3));
  expect(sent).toEqual([]);
  language = english;
  await show(...range(1, 3));
  expect(texts()).toEqual([['text 1', 'text 2', 'text 3']]);
  language = null;
  await show(...range(1, 3));
  expect(last('3')).toBe('removed');
});

test('messages of the owner and without text get nothing', async () => {
  await open('7', [{ id: '1', author: 'owner' }, { id: '2', text: null }, { id: '3', text: '👍 12' }]);
  expect(sent).toEqual([]);
  expect(drawn).toEqual([]);
});

test('scrolling down through unread messages offers them instead of translating them all', async () => {
  await open('7', range(1000, 1060));
  const before = sent.length;
  await show(...range(1030, 1090));
  expect(sent).toHaveLength(before);
  expect(last('1080')).toEqual({ status: 'offer' });
});

test('another topic of the same group starts afresh', async () => {
  await open('-9', range(400, 500), '_10');
  const before = sent.length;
  await open('-9', range(890, 902), '_20');
  expect(sent.length).toBeGreaterThan(before);
  expect(texts().slice(-2).flat()).toContain('text 902');
});

test('a chat that Telegram is still loading has nothing to translate yet', async () => {
  chat = '7'; view = '7'; rows = null;
  translator.scan();
  await passTime(5000);
  expect(sent).toEqual([]);
  await show(...range(1, 2));
  expect(texts()).toEqual([['text 1', 'text 2']]);
});

test('names of mentioned people reach the translator as numbers only, and come back in the translation', async () => {
  answer = (items) => ({ id: 'r', type: 'result', ms: 1, items: items.map(({ key, text }) => ({ key, text: `TR ${text}` })) });
  await open('7', [{ id: '1' }]);
  await show({ id: '1' }, { id: '2', text: 'Ann Lee and @bob_k come too', mentions: ['Ann Lee', '@bob_k'] });
  const request = JSON.stringify(sent.at(-1));
  expect(request).not.toMatch(/Ann|bob_k/);
  expect(sent.at(-1)!.items[0]!.text).toBe('@member1 and @member2 come too');
  expect(last('2')).toEqual({ status: 'done', text: 'TR Ann Lee and @bob_k come too' });
});

test('one request never mixes two chats, which have different context', async () => {
  await open('7', [{ id: '1' }]);
  drawn.findLast((entry) => entry.id === '1')!.act(); // "Translate again" in chat 7, and at once chat 8 is opened.
  chat = '8'; view = '8'; rows = [{ id: '5' }];
  translator.scan();
  await passTime(200);
  expect(sent.slice(1).map(({ items, context }) => [items.length, context[0]!.text])).toEqual([[1, 'before 1 with @member1'], [1, 'before 5 with @member1']]);
});

test('requests carry no chat or message id', async () => {
  await open('7', range(1, 2));
  expect(sent[0]!.items).toEqual([{ key: '1', text: 'text 1' }, { key: '2', text: 'text 2' }]);
});

test('a translation that arrives after the chat was changed is not drawn on the same number there', async () => {
  let finish = (_: HostResponse) => {};
  answer = () => new Promise((resolve) => { finish = resolve; });
  await open('7', range(1, 2));
  await open('8', [{ id: '1', author: 'owner' }, { id: '2', author: 'owner' }]);
  finish(translated(sent[0]!.items));
  await passTime(0);
  translator.scan();
  expect(last('2')).toBeUndefined();
});

test('a failure is shown and can be tried again', async () => {
  answer = () => ({ id: 'r', type: 'error', code: 'TIMEOUT', message: 'slow' });
  await open('7', [{ id: '1' }]);
  expect(last('1')).toEqual({ status: 'failed', code: 'TIMEOUT', detail: 'slow' });
  answer = translated;
  drawn.findLast((entry) => entry.id === '1')!.act();
  await passTime(200);
  expect(last('1')).toEqual({ status: 'done', text: 'TR text 1' });
});

test('a translation is drawn again when Telegram has rebuilt the message', async () => {
  await open('7', [{ id: '1' }]);
  await show();
  drawn = [];
  await show({ id: '1' });
  expect(last('1')).toMatchObject({ status: 'done' });
  expect(sent).toHaveLength(1);
});
