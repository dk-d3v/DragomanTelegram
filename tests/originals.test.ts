import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { MessageState } from '../extension/src/incoming-translator.ts';
import { Originals } from '../extension/src/originals.ts';
import { TranslationCache } from '../extension/src/translation-cache.ts';
import { FakeStorage } from './fake-storage.ts';

interface Row { id: string; author?: 'partner' | 'owner'; text?: string }

let chat: string;
let rows: Row[];
let drawn: Map<string, MessageState | 'removed'>;
let isOn: boolean;
let storage: FakeStorage;
let originals: Originals;
const passTime = (ms: number) => vi.advanceTimersByTimeAsync(ms);

function start(): void {
  const page = {
    openChat: () => ({ id: chat, view: chat, title: 'T' }),
    messageIds: () => rows.map(({ id }) => id),
    readMessage: (id: string) => {
      const row = rows.find((entry) => entry.id === id);
      return row ? { author: row.author ?? 'owner' as const, text: row.text ?? `text ${id}` } : null;
    },
  };
  const view = {
    draw: (id: string, state: MessageState) => { drawn.set(`${chat}:${id}`, state); },
    remove: (id: string) => { drawn.set(`${chat}:${id}`, 'removed'); },
  };
  const cache = new TranslationCache(storage, () => originals.scan());
  originals = new Originals(page, view, cache, () => isOn);
}
async function show(...content: Row[]): Promise<void> {
  rows = content;
  originals.scan();
  await passTime(50);
}

beforeEach(() => {
  vi.useFakeTimers();
  chat = '7'; rows = []; drawn = new Map(); isOn = true; storage = new FakeStorage();
  start();
});
afterEach(() => { vi.useRealTimers(); });

test('the Turkish original stands under the sent message once it has its final id, also after a reload', async () => {
  await show({ id: '10', author: 'partner' });
  originals.sent('7', 'Hello there', 'Merhaba');
  await show({ id: '10', author: 'partner' }, { id: '10.0001', text: 'Hello there' });
  expect(drawn.size).toBe(0);
  expect([...storage.data.keys()].some((key) => key.startsWith('orig:'))).toBe(false);
  await show({ id: '10', author: 'partner' }, { id: '11', text: 'Hello there' });
  expect(drawn.get('7:11')).toEqual({ status: 'original', text: 'Merhaba' });
  start(); drawn = new Map();
  await show({ id: '10', author: 'partner' }, { id: '11', text: 'Hello there' });
  expect(drawn.get('7:11')).toEqual({ status: 'original', text: 'Merhaba' });
});

test('of two messages sent quickly, each gets its own original, by its text', async () => {
  await show({ id: '10' });
  originals.sent('7', 'First', 'Birinci');
  originals.sent('7', 'Second', 'İkinci');
  await show({ id: '10' }, { id: '12', text: 'Second' }, { id: '11', text: 'First' });
  expect(drawn.get('7:11')).toEqual({ status: 'original', text: 'Birinci' });
  expect(drawn.get('7:12')).toEqual({ status: 'original', text: 'İkinci' });
});

test('when Telegram shows the text differently, the order of sending decides', async () => {
  await show({ id: '10' });
  originals.sent('7', 'See https://a.b', 'Bak https://a.b');
  await show({ id: '10' }, { id: '11', text: 'See a.b' });
  expect(drawn.get('7:11')).toEqual({ status: 'original', text: 'Bak https://a.b' });
});

test('own messages that were there before, or came much later, get nothing', async () => {
  await show({ id: '10' });
  originals.sent('7', 'Hello', 'Merhaba');
  await passTime(11_000);
  await show({ id: '10' }, { id: '11', text: 'Hello' });
  expect(drawn.size).toBe(0);
});

test('a message sent in one chat is not matched in another', async () => {
  await show({ id: '10' });
  originals.sent('7', 'Hello', 'Merhaba');
  chat = '8';
  await show({ id: '10' }, { id: '11', text: 'Hello' });
  expect(drawn.size).toBe(0);
});

test('the originals go away when the chat is no longer translated', async () => {
  await show({ id: '10' });
  originals.sent('7', 'Hello', 'Merhaba');
  await show({ id: '10' }, { id: '11', text: 'Hello' });
  isOn = false;
  await show({ id: '10' }, { id: '11', text: 'Hello' });
  expect(drawn.get('7:11')).toBe('removed');
});
