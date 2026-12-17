import { beforeEach, expect, test, vi } from 'vitest';
import { TranslationCache } from '../extension/src/translation-cache.ts';
import { FakeStorage } from './fake-storage.ts';

let storage: FakeStorage;
let loaded: ReturnType<typeof vi.fn<() => void>>;
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));
const open = (limit?: number) => new TranslationCache(storage, loaded, limit);

beforeEach(() => { storage = new FakeStorage(); loaded = vi.fn(); });

test('an entry is unknown until it was looked up', async () => {
  const cache = open();
  cache.need(['7:1']);
  expect(cache.isKnown('7:1')).toBe(false);
  await tick();
  expect(loaded).toHaveBeenCalledOnce();
  expect(cache.isKnown('7:1')).toBe(true);
  expect(cache.translation('7:1', 'Hello')).toBeNull();
});

test('translations and originals are there again after a restart', async () => {
  const first = open();
  first.putTranslation('7:1', 'Hello', 'Merhaba', 'en');
  first.putOriginal('7:2', 'Selam');
  await tick();
  const cache = open();
  cache.need(['7:1', '7:2']); await tick();
  expect(cache.translation('7:1', 'Hello')).toBe('Merhaba');
  expect(cache.original('7:2')).toBe('Selam');
  expect(cache.original('7:1')).toBeNull();
  expect(storage.data.get('tr:7:1')).toMatchObject({ text: 'Merhaba', languageId: 'en' });
});

test('a translation of an earlier wording of the message is not used', async () => {
  const cache = open();
  cache.putTranslation('7:1', 'Hello', 'Merhaba', 'en');
  expect(cache.translation('7:1', 'Hello, edited')).toBeNull();
});

test('known entries are not looked up again', async () => {
  const cache = open();
  cache.need(['7:1']); await tick();
  const get = vi.spyOn(storage, 'get');
  cache.need(['7:1']); await tick();
  expect(get).not.toHaveBeenCalled();
  cache.need(['7:1', '7:2']); await tick();
  expect(get).toHaveBeenCalledWith(['tr:7:2', 'orig:7:2']);
});

test('a storage failure counts as "nothing stored" and loses no translation on screen', async () => {
  storage.broken = true;
  const cache = open();
  cache.need(['7:1']); await tick();
  expect(cache.isKnown('7:1')).toBe(true);
  cache.putTranslation('7:1', 'Hello', 'Merhaba', 'en'); await tick();
  expect(cache.translation('7:1', 'Hello')).toBe('Merhaba');
});

test('past the limit the oldest entries go, and nothing else', async () => {
  storage.data.set('settings', { model: 'haiku' });
  storage.data.set('chat:7', { languageId: 'en', title: 'A' });
  for (let i = 0; i < 12; i++) storage.data.set(i % 2 ? `tr:${i}` : `orig:${i}`, { text: 'x', at: i });
  await open(10).trim();
  const left = [...storage.data.keys()];
  expect(left).toContain('settings');
  expect(left).toContain('chat:7');
  expect(left.filter((k) => /^(tr|orig):/.test(k)).map((k) => Number(k.split(':')[1])).sort((a, b) => a - b)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11]);
});

test('nothing is removed up to the limit', async () => {
  for (let i = 0; i < 10; i++) storage.data.set(`tr:${i}`, { text: 'x', at: i });
  await open(10).trim();
  expect(storage.data.size).toBe(10);
});

test('a translation or an original that another build stored under the same keys is not taken for one of this build', async () => {
  storage.data.set('tr:7:1', { text: 'Merhaba (Codex)', languageId: 'en', source: '5-1gqzmv7', at: 1 });
  storage.data.set('orig:7:2', { text: 'Selam', at: 1 });
  const cache = open();
  cache.need(['7:1', '7:2']); await tick();
  expect(cache.translation('7:1', 'Hello')).toBeNull();
  expect(cache.original('7:2')).toBeNull();
  cache.putTranslation('7:1', 'Hello', 'Merhaba', 'en'); await tick();
  expect(storage.data.get('tr:7:1')).toMatchObject({ text: 'Merhaba', engine: 'claude' });
});
