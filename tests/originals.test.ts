import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { MessageState } from '../extension/src/incoming-translator.ts';
import { Originals } from '../extension/src/originals.ts';
import { TranslationCache } from '../extension/src/translation-cache.ts';
import { FakeStorage } from './fake-storage.ts';

interface Row { id: string; author?: 'partner' | 'owner'; text?: string }

let chat: string;
let view: string;
let rows: Row[];
let drawn: Map<string, MessageState | 'removed'>;
let isOn: boolean;
let storage: FakeStorage;
let originals: Originals;
const passTime = (ms: number) => vi.advanceTimersByTimeAsync(ms);

function start(): void {
  const page = {
    openChat: () => ({ id: chat, view, title: 'T' }),
    messageIds: () => rows.map(({ id }) => id),
    readMessage: (id: string) => {
      const row = rows.find((entry) => entry.id === id);
      return row ? { author: row.author ?? 'owner' as const, text: row.text ?? `text ${id}`, mentions: [] } : null;
    },
  };
  const messageView = {
    draw: (id: string, state: MessageState) => { drawn.set(`${chat}:${id}`, state); },
    remove: (id: string) => { drawn.set(`${chat}:${id}`, 'removed'); },
  };
  const cache = new TranslationCache(storage, () => originals.scan());
  originals = new Originals(page, messageView, cache, () => isOn);
}
async function show(...content: Row[]): Promise<void> {
  rows = content;
  originals.scan();
  await passTime(50);
}

beforeEach(() => {
  vi.useFakeTimers();
  chat = '7'; view = '7'; rows = []; drawn = new Map(); isOn = true; storage = new FakeStorage();
  start();
});
afterEach(() => { vi.useRealTimers(); });

test('the Turkish original stands under the sent message once it has its final id, also after a reload', async () => {
  await show({ id: '10', author: 'partner' });
  originals.expect('7', 'Hello there', 'Merhaba');
  await show({ id: '10', author: 'partner' }, { id: '10.0001', text: 'Hello there' });
  expect(drawn.get('7:10.0001')).toEqual({ status: 'original', text: 'Merhaba' }); // Shown at once, not stored.
  expect([...storage.data.keys()].some((key) => key.startsWith('orig:'))).toBe(false);
  await show({ id: '10', author: 'partner' }, { id: '11', text: 'Hello there' });
  expect(drawn.get('7:11')).toEqual({ status: 'original', text: 'Merhaba' });
  start(); drawn = new Map();
  await show({ id: '10', author: 'partner' }, { id: '11', text: 'Hello there' });
  expect(drawn.get('7:11')).toEqual({ status: 'original', text: 'Merhaba' });
});

test('a final id that appears before the box is empty is still matched', async () => {
  await show({ id: '10' });
  originals.expect('7', 'Hello', 'Merhaba'); // Expected before the send button is pressed.
  await show({ id: '10' }, { id: '11', text: 'Hello' });
  expect(drawn.get('7:11')).toEqual({ status: 'original', text: 'Merhaba' });
});

test('of two messages sent quickly, each gets its own original, by its text', async () => {
  await show({ id: '10' });
  originals.expect('7', 'First', 'Birinci');
  originals.expect('7', 'Second', 'İkinci');
  await show({ id: '10' }, { id: '12', text: 'Second' }, { id: '11', text: 'First' });
  expect(drawn.get('7:11')).toEqual({ status: 'original', text: 'Birinci' });
  expect(drawn.get('7:12')).toEqual({ status: 'original', text: 'İkinci' });
});

test('a message from another device does not take the original, though it comes first', async () => {
  await show({ id: '10' });
  originals.expect('7', 'Hello', 'Merhaba');
  await show({ id: '10' }, { id: '11', text: 'sent from the phone' });
  await show({ id: '10' }, { id: '11', text: 'sent from the phone' }, { id: '12', text: 'Hello' });
  expect(drawn.has('7:11')).toBe(false);
  expect(drawn.get('7:12')).toEqual({ status: 'original', text: 'Merhaba' });
});

test('an older own message that scrolls in, or another topic, never takes an original', async () => {
  await show({ id: '30' }, { id: '31', author: 'partner' });
  originals.expect('7', 'Hello', 'Merhaba');
  await show({ id: '20', text: 'old' }, { id: '30' }, { id: '31', author: 'partner' });
  view = '7_5';
  await show({ id: '25', text: 'in a topic' });
  await passTime(11_000);
  await show({ id: '25', text: 'in a topic' });
  expect(drawn.size).toBe(0);
});

test('when Telegram shows the text differently, the single new message gets it once the time is up', async () => {
  await show({ id: '10' });
  originals.expect('7', 'See https://a.b', 'Bak https://a.b');
  await show({ id: '10' }, { id: '11', text: 'See a.b' });
  expect(drawn.size).toBe(0);
  await passTime(10_500);
  expect(drawn.get('7:11')).toEqual({ status: 'original', text: 'Bak https://a.b' });
});

test('with two unmatched candidates at the end, none is guessed', async () => {
  await show({ id: '10' });
  originals.expect('7', 'See https://a.b', 'Bak');
  await show({ id: '10' }, { id: '11', text: 'See a.b' }, { id: '12', text: 'other' });
  await passTime(10_500);
  expect(drawn.size).toBe(0);
});

test('an expectation that was dropped, because the message did not go out, matches nothing', async () => {
  await show({ id: '10' });
  const drop = originals.expect('7', 'Hello', 'Merhaba');
  drop();
  await show({ id: '10' }, { id: '11', text: 'Hello' });
  expect(drawn.size).toBe(0);
});

test('the originals go away when the chat is no longer translated', async () => {
  await show({ id: '10' });
  originals.expect('7', 'Hello', 'Merhaba');
  await show({ id: '10' }, { id: '11', text: 'Hello' });
  isOn = false;
  await show({ id: '10' }, { id: '11', text: 'Hello' });
  expect(drawn.get('7:11')).toBe('removed');
});

test('an original stored by another build is not shown', async () => {
  storage.data.set('orig:7:11', { text: 'Codex', at: 1 });
  await show({ id: '11' });
  expect(drawn.size).toBe(0);
});

test('a message that keeps its temporary id, as Telegram sometimes leaves it, gets its original under it and keeps it after a reload', async () => {
  await show({ id: '10', author: 'partner' });
  originals.expect('7', 'Does anyone live in Turkey?', 'Türkiyede yaşayan var mı?');
  await show({ id: '10', author: 'partner' }, { id: '10.000003', text: 'Does anyone live in Turkey?' });
  await passTime(60_000);
  await show({ id: '10', author: 'partner' }, { id: '10.000003', text: 'Does anyone live in Turkey?' });
  expect(drawn.get('7:10.000003')).toEqual({ status: 'original', text: 'Türkiyede yaşayan var mı?' });
  // The tab is reloaded: the message now has its final id.
  start(); drawn = new Map();
  await show({ id: '10', author: 'partner' }, { id: '11', text: 'Does anyone live in Turkey?' });
  expect(drawn.get('7:11')).toEqual({ status: 'original', text: 'Türkiyede yaşayan var mı?' });
  start(); drawn = new Map();
  await show({ id: '10', author: 'partner' }, { id: '11', text: 'Does anyone live in Turkey?' });
  expect(drawn.get('7:11')).toEqual({ status: 'original', text: 'Türkiyede yaşayan var mı?' });
});

test('a waiting original is not guessed onto a later message by order, and is given up after a week', async () => {
  await show({ id: '10' });
  originals.expect('7', 'See https://a.b', 'Bak https://a.b');
  await show({ id: '10' }, { id: '10.0001', text: 'See a.b' });
  await passTime(10_500);
  await show({ id: '10' }, { id: '11', text: 'sent later from the phone' });
  await passTime(1000);
  expect(drawn.has('7:11')).toBe(false);
  await passTime(8 * 24 * 3600_000);
  start(); drawn = new Map();
  await show({ id: '10' }, { id: '12', text: 'See https://a.b' });
  expect(drawn.has('7:12')).toBe(false);
});

test('a waiting original belongs to its chat', async () => {
  await show({ id: '10' });
  originals.expect('7', 'Hello', 'Merhaba');
  chat = '8'; view = '8';
  start(); drawn = new Map();
  await show({ id: '11', text: 'Hello' });
  expect(drawn.size).toBe(0);
});
