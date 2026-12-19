import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { ChatLanguages } from '../extension/src/chat-languages.ts';
import { DEFAULT_SETTINGS, loadSettings, MIXED_PROMPT, parseSettings, problemsIn, saveSettings } from '../extension/src/settings.ts';
import { FakeStorage } from './fake-storage.ts';

let storage: FakeStorage;
beforeEach(() => { storage = new FakeStorage(); });

describe('settings', () => {
  test('a first installation has English and Arabic with a starter prompt, Haiku and 15 context messages', async () => {
    const settings = await loadSettings(storage);
    expect(settings.languages.map((l) => l.name)).toEqual(['İngilizce', 'Arapça']);
    expect(settings.languages.every((l) => l.prompt.length > 0)).toBe(true);
    expect(settings).toMatchObject({ model: 'haiku', contextSize: 15 });
  });
  test('the starter prompts are the texts of the owner, word for word', () => {
    const [english, arabic] = DEFAULT_SETTINGS.languages;
    const file = (name: string) => readFileSync(`docs/prompts/${name}.md`, 'utf8').trim().replace(/\r\n/g, '\n');
    expect(english!.prompt).toBe(file('english'));
    expect(arabic!.prompt).toBe(file('arabic'));
    expect(MIXED_PROMPT).toBe(file('mixed-group'));
  });
  test('saved settings are read back', async () => {
    const settings = { ...DEFAULT_SETTINGS, model: 'sonnet' as const, contextSize: 0, languages: [{ id: 'x', name: 'Rusça', prompt: '', mixed: false }, { id: 'y', name: 'Karma', prompt: 'p', mixed: true }] };
    await saveSettings(storage, settings);
    expect(await loadSettings(storage)).toEqual(settings);
  });
  test('an empty language list is kept, damaged parts fall back to the defaults', () => {
    expect(parseSettings({ ...DEFAULT_SETTINGS, languages: [] }).languages).toEqual([]);
    expect(parseSettings({ model: 'gpt', contextSize: -3, languages: 'no' })).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings(undefined)).toEqual(DEFAULT_SETTINGS);
  });
  test('contest answers are off unless the owner turned them on', () => {
    expect(DEFAULT_SETTINGS.contestAnswers).toBe(false);
    expect(parseSettings({}).contestAnswers).toBe(false);
    expect(parseSettings({ contestAnswers: true }).contestAnswers).toBe(true);
    expect(parseSettings({ contestAnswers: 'yes' }).contestAnswers).toBe(false);
  });
  test('a language is for one partner language unless the owner marked it for a group in several', () => {
    expect(DEFAULT_SETTINGS.languages.every((l) => l.mixed === false)).toBe(true);
    const read = (mixed: unknown) => parseSettings({ languages: [{ id: 'x', name: 'Karma', prompt: '', mixed }] }).languages[0]!.mixed;
    expect(read(true)).toBe(true);
    expect(read(undefined)).toBe(false);
    expect(read('yes')).toBe(false);
  });
  test('problems name the language and the field', () => {
    const languages = [{ id: 'a', name: 'Rusça', prompt: '', mixed: false }, { id: 'b', name: ' rusça ', prompt: '', mixed: false }, { id: 'c', name: ' ', prompt: '', mixed: false }];
    expect(problemsIn({ ...DEFAULT_SETTINGS, languages })).toEqual([
      { field: 'name:b', text: 'Bu adda bir dil zaten var.' },
      { field: 'name:c', text: 'Dilin adını yazın.' },
    ]);
    expect(problemsIn({ ...DEFAULT_SETTINGS, contextSize: 51 })).toEqual([{ field: 'context', text: '0 ile 50 arasında bir tam sayı yazın.' }]);
    expect(problemsIn(DEFAULT_SETTINGS)).toEqual([]);
  });
});

describe('chat languages', () => {
  const open = async () => { const c = new ChatLanguages(storage, () => {}); await c.load(); return c; };

  test('a chat has no language until one is assigned', async () => {
    const chats = await open();
    expect(chats.languageOf('1000001')).toBeNull();
    await chats.assign({ id: '1000001', title: 'A' }, 'ar');
    expect(chats.languageOf('1000001')).toMatchObject({ id: 'ar', name: 'Arapça' });
    expect(chats.languageOf('1000002')).toBeNull();
  });
  test('the assignment is still there after a restart', async () => {
    await (await open()).assign({ id: '1000001', title: 'A' }, 'en');
    expect((await open()).languageOf('1000001')).toMatchObject({ id: 'en' });
    expect(storage.data.get('chat:1000001')).toEqual({ languageId: 'en', title: 'A' });
  });
  test('switching it off removes the stored assignment', async () => {
    const chats = await open();
    await chats.assign({ id: '1000001', title: 'A' }, 'en');
    await chats.assign({ id: '1000001', title: 'A' }, null);
    expect(chats.languageOf('1000001')).toBeNull();
    expect(storage.data.has('chat:1000001')).toBe(false);
  });
  test('a prompt edited in the settings applies at once and is announced', async () => {
    const changed = vi.fn();
    const chats = new ChatLanguages(storage, changed); await chats.load();
    await chats.assign({ id: '1000001', title: 'A' }, 'en');
    changed.mockClear();
    await saveSettings(storage, { ...DEFAULT_SETTINGS, languages: [{ id: 'en', name: 'İngilizce', prompt: 'Very formal.', mixed: false }] });
    expect(chats.languageOf('1000001')!.prompt).toBe('Very formal.');
    expect(changed).toHaveBeenCalled();
  });
  test('a chat whose language was deleted counts as unassigned', async () => {
    const chats = await open();
    await chats.assign({ id: '1000001', title: 'A' }, 'ar');
    await saveSettings(storage, { ...DEFAULT_SETTINGS, languages: DEFAULT_SETTINGS.languages.slice(0, 1) });
    expect(chats.languageOf('1000001')).toBeNull();
  });
  test('an assignment that cannot be stored is not used', async () => {
    const chats = await open();
    storage.broken = true;
    await expect(chats.assign({ id: '1000001', title: 'A' }, 'en')).rejects.toThrow();
    expect(chats.languageOf('1000001')).toBeNull();
  });
});
