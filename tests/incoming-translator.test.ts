import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { IncomingTranslator, type MessageState } from '../extension/src/incoming-translator.ts';
import type { HostResponse, TranslationItem } from '../shared/protocol.ts';
import type { Language } from '../extension/src/settings.ts';

const english: Language = { id: 'en', name: 'İngilizce', prompt: 'p' };

interface Row { id: string; author?: 'partner' | 'owner'; text?: string | null }

let chat: string | null;
let view: string;
let rows: Row[] | null;
let drawn: { chat: string | null; id: string; state: MessageState; retry: () => void }[];
let sent: TranslationItem[][];
let languages: string[];
let language: Language | null;
let answer: (items: TranslationItem[]) => HostResponse | Promise<HostResponse>;
let translator: IncomingTranslator;

const translated = (items: TranslationItem[]): HostResponse =>
  ({ id: 'r', type: 'result', ms: 1, items: items.map(({ key, text }) => ({ key, text: `TR ${text}` })) });
const texts = () => sent.map((items) => items.map(({ text }) => text));
const last = (id: string) => drawn.findLast((entry) => entry.chat === chat && entry.id === id)?.state;
const passTime = (ms: number) => vi.advanceTimersByTimeAsync(ms);

async function open(id: string, content: Row[], topic = ''): Promise<void> {
  chat = id; view = id + topic; rows = content;
  translator.scan();
  await passTime(200);
}
const range = (from: number, to: number): Row[] => Array.from({ length: to - from + 1 }, (_, i) => ({ id: `${from + i}` }));
async function show(...content: Row[]): Promise<void> {
  rows = content;
  translator.scan();
  await passTime(200);
}

beforeEach(() => {
  vi.useFakeTimers();
  chat = null; view = ''; rows = []; drawn = []; sent = []; languages = []; language = english; answer = translated;
  const page = {
    openChat: () => (chat === null ? null : { id: chat, view }),
    messageIds: () => rows?.map(({ id }) => id) ?? null,
    readMessage: (id: string) => {
      const row = rows?.find((entry) => entry.id === id);
      return row ? { author: row.author ?? 'partner' as const, text: row.text === undefined ? `text ${id}` : row.text } : null;
    },
  };
  const messageView = {
    draw: (id: string, state: MessageState, retry: () => void) => { drawn.push({ chat, id, state, retry }); },
    remove: (id: string) => { drawn.push({ chat, id, state: { status: 'removed' } as never, retry: () => {} }); },
  };
  translator = new IncomingTranslator(page, messageView, () => language, async (items, used) => {
    sent.push(items); languages.push(used.name);
    return answer(items);
  });
});
afterEach(() => { vi.useRealTimers(); });

test('a chat without a language is left alone, and its translations go when the language is switched off', async () => {
  language = null;
  await open('7', [{ id: '1' }]);
  await show({ id: '1' }, { id: '2' });
  expect(sent).toEqual([]);
  language = english;
  await show({ id: '1' }, { id: '2' }, { id: '3' });
  expect(last('3')).toMatchObject({ status: 'done' });
  language = null;
  await show({ id: '1' }, { id: '2' }, { id: '3' });
  expect(last('3')).toEqual({ status: 'removed' });
});

test('each request carries the language the chat has at that moment, with its prompt', async () => {
  await open('7', [{ id: '1' }]);
  language = { id: 'ar', name: 'Arapça', prompt: 'q' };
  await show({ id: '1' }, { id: '2' });
  expect(languages).toEqual(['Arapça']);
});

test('a new message of the partner is translated', async () => {
  await open('7', [{ id: '1' }]);
  await show({ id: '1' }, { id: '2', text: 'Hello' });
  expect(texts()).toEqual([['Hello']]);
  expect(last('2')).toEqual({ status: 'done', text: 'TR Hello' });
});

test('messages that were there when the chat was opened are left alone', async () => {
  await open('7', [{ id: '1' }, { id: '2' }]);
  await show({ id: '1' }, { id: '2' });
  expect(sent).toEqual([]);
});

test('a message that arrives right after the chat was opened is translated', async () => {
  chat = '7'; view = '7'; rows = [{ id: '1' }];
  translator.scan();
  for (const id of [2, 3, 4]) {
    await passTime(600);
    rows = range(1, id);
    translator.scan();
  }
  await passTime(200);
  expect(texts().flat()).toEqual(['text 2', 'text 3', 'text 4']);
});

test('scrolling down through unread messages brings history, not new messages', async () => {
  await open('7', range(1000, 1060));
  await show(...range(1030, 1090));
  expect(sent).toEqual([]);
});

test('a jump down to the newest messages brings history, and the next message is new again', async () => {
  await open('7', range(1000, 1060));
  await show(...range(1940, 2000));
  expect(sent).toEqual([]);
  await show(...range(1940, 2001));
  expect(texts()).toEqual([['text 2001']]);
});

test('another topic of the same group starts afresh', async () => {
  await open('-9', [{ id: '500' }], '_10');
  await open('-9', [{ id: '901' }, { id: '902' }], '_20');
  expect(sent).toEqual([]);
  await show({ id: '901' }, { id: '902' }, { id: '903' });
  expect(texts()).toEqual([['text 903']]);
});

test('requests carry no chat or message id', async () => {
  await open('7', [{ id: '1' }]);
  await show({ id: '1' }, { id: '2' }, { id: '3' });
  expect(sent).toEqual([[{ key: '1', text: 'text 2' }, { key: '2', text: 'text 3' }]]);
  expect(last('3')).toEqual({ status: 'done', text: 'TR text 3' });
});

test('older messages that scroll in from above are not new', async () => {
  await open('7', [{ id: '50' }]);
  await show({ id: '48' }, { id: '49' }, { id: '50' });
  expect(sent).toEqual([]);
});

test('a jump to an old message and scrolling down from it brings no new messages', async () => {
  await open('7', [{ id: '500' }]);
  await show({ id: '10' }, { id: '11' });
  await show({ id: '11' }, { id: '12' }, { id: '13' });
  expect(sent).toEqual([]);
});

test('a first message in an empty chat is new', async () => {
  await open('7', []);
  await show({ id: '1', text: 'Hi' });
  expect(texts()).toEqual([['Hi']]);
});

test.each<[string, Row]>([
  ['a message of the owner', { id: '2', author: 'owner' }],
  ['a message without text', { id: '2', text: null }],
  ['a message without a letter', { id: '2', text: '👍 123' }],
])('%s is not translated', async (_name, row) => {
  await open('7', [{ id: '1' }]);
  await show({ id: '1' }, row);
  expect(sent).toEqual([]);
});

test('the temporary id of a message being sent does not hide the answer to it', async () => {
  await open('7', [{ id: '1' }]);
  await show({ id: '1' }, { id: '1.0001', author: 'owner' });
  await show({ id: '1' }, { id: '2', author: 'owner' }, { id: '3', text: 'Reply' });
  expect(texts()).toEqual([['Reply']]);
});

test('messages that arrive together travel in requests of at most ten, the newest first', async () => {
  await open('7', [{ id: '1' }]);
  rows = range(1, 7);
  translator.scan();
  await show(...range(1, 13));
  expect(sent.map((items) => items.map(({ text }) => text))).toEqual([
    range(4, 13).map(({ id }) => `text ${id}`), ['text 2', 'text 3'],
  ]);
});

test('a translation equal to the message is not repeated under it', async () => {
  answer = (items) => ({ id: 'r', type: 'result', ms: 1, items });
  await open('7', [{ id: '1' }]);
  await show({ id: '1' }, { id: '2' });
  expect(last('2')).toEqual({ status: 'same' });
});

test('a failure is shown and can be retried', async () => {
  answer = () => ({ id: 'r', type: 'error', code: 'TIMEOUT', message: 'slow' });
  await open('7', [{ id: '1' }]);
  await show({ id: '1' }, { id: '2' });
  expect(last('2')).toEqual({ status: 'failed', code: 'TIMEOUT', detail: 'slow' });
  answer = translated;
  drawn.at(-1)!.retry();
  await passTime(200);
  expect(last('2')).toEqual({ status: 'done', text: 'TR text 2' });
});

test('a translation is drawn again when Telegram has rebuilt the message', async () => {
  await open('7', [{ id: '1' }]);
  await show({ id: '1' }, { id: '2' });
  await show({ id: '1' });
  drawn = [];
  await show({ id: '1' }, { id: '2' });
  expect(last('2')).toMatchObject({ status: 'done' });
  expect(sent).toHaveLength(1);
});

test('a translation that arrives after the chat was changed is not drawn on the same id there', async () => {
  let finish = (_: HostResponse) => {};
  answer = () => new Promise((resolve) => { finish = resolve; });
  await open('7', [{ id: '1' }]);
  await show({ id: '1' }, { id: '2' });
  await open('8', [{ id: '1' }, { id: '2' }]);
  finish(translated(sent[0]!));
  await passTime(0);
  translator.scan();
  expect(last('2')).toBeUndefined();
  await open('7', [{ id: '1' }, { id: '2' }]);
  translator.scan();
  expect(last('2')).toEqual({ status: 'done', text: 'TR text 2' });
});

test('a chat that Telegram is still loading has no new messages, however long it takes', async () => {
  chat = '7'; view = '7'; rows = null;
  translator.scan();
  await passTime(5000);
  await show({ id: '1' }, { id: '2' });
  expect(sent).toEqual([]);
  await show({ id: '1' }, { id: '2' }, { id: '3', text: 'Hello' });
  expect(texts()).toEqual([['Hello']]);
});

test('loading again in the middle of a chat does not hide a new message', async () => {
  await open('7', [{ id: '1' }]);
  rows = null;
  translator.scan();
  await show({ id: '1' }, { id: '2', text: 'Hello' });
  expect(texts()).toEqual([['Hello']]);
});
