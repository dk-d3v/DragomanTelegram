// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, test } from 'vitest';
import { openOptions } from '../extension/src/options-page.ts';
import { DEFAULT_SETTINGS, loadSettings, MIXED_PROMPT, saveSettings } from '../extension/src/settings.ts';
import { FakeStorage } from './fake-storage.ts';

let storage: FakeStorage;
const $ = <T extends HTMLElement = HTMLInputElement>(selector: string) => document.querySelector<T>(selector)!;
const names = () => [...document.querySelectorAll<HTMLInputElement>('.language .language-name')].map((i) => i.value);
const button = (text: string, within: ParentNode = document) => [...within.querySelectorAll('button')].find((b) => b.textContent === text)!;
const type = (element: HTMLInputElement | HTMLTextAreaElement, value: string) => { element.value = value; element.dispatchEvent(new Event('input', { bubbles: true })); };
const submit = async () => { $('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); await new Promise((r) => setTimeout(r, 5)); };
const leaving = () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };

beforeEach(async () => {
  document.documentElement.innerHTML = readFileSync('extension/static/options.html', 'utf8').replace(/<script.*<\/script>/, '');
  storage = new FakeStorage();
  storage.data.set('chat:1000001', { languageId: 'ar', title: 'A' });
  await openOptions(document, storage);
});

test('shows the stored settings, each field with a label', () => {
  expect(names()).toEqual(['İngilizce', 'Arapça']);
  expect($('input[name=model]:checked').value).toBe('haiku');
  expect($('#context').value).toBe('15');
  for (const field of document.querySelectorAll<HTMLInputElement>('input, textarea')) expect(field.labels!.length, field.outerHTML).toBe(1);
  const ids = [...document.querySelectorAll('[id]')].map((e) => e.id);
  expect(new Set(ids).size).toBe(ids.length);
});

test('an edited prompt is stored with Save and not before', async () => {
  expect($('.save').hidden).toBe(true);
  expect(leaving()).toBe(false);
  type($<HTMLTextAreaElement>('.language textarea'), 'Resmî yaz.');
  expect($('.save').hidden).toBe(false);
  expect(leaving()).toBe(true);
  expect((await loadSettings(storage)).languages[0]!.prompt).toBe(DEFAULT_SETTINGS.languages[0]!.prompt);
  await submit();
  expect((await loadSettings(storage)).languages[0]!.prompt).toBe('Resmî yaz.');
  expect($('[role=status]').textContent).toBe('Kaydedildi.');
  expect(leaving()).toBe(false);
});

test('an added language gets the focus and its own id', async () => {
  button('Dil ekle').click();
  expect(document.activeElement).toBe([...document.querySelectorAll('.language .language-name')].at(-1));
  type(document.activeElement as HTMLInputElement, 'Rusça');
  await submit();
  const { languages } = await loadSettings(storage);
  expect(languages.map((l) => l.name)).toEqual(['İngilizce', 'Arapça', 'Rusça']);
  expect(new Set(languages.map((l) => l.id)).size).toBe(3);
});

test('a problem is shown at its field, gets the focus and nothing is stored', async () => {
  type($('.language .language-name'), 'Arapça');
  await submit();
  const field = document.querySelectorAll<HTMLInputElement>('.language .language-name')[1]!;
  expect(field.getAttribute('aria-invalid')).toBe('true');
  expect(document.getElementById(field.getAttribute('aria-describedby')!)!.textContent).toBe('Bu adda bir dil zaten var.');
  expect(document.activeElement).toBe(field);
  expect(storage.data.has('settings')).toBe(false);
  type($('.language .language-name'), 'İngilizce');
  await submit();
  expect(document.querySelector('[aria-invalid=true]')).toBeNull();
  expect(storage.data.has('settings')).toBe(true);
});

test('deleting asks first and says how many chats lose their translation', async () => {
  const arabic = document.querySelectorAll('.language')[1]!;
  button('Dili sil', arabic).click(); await new Promise((r) => setTimeout(r, 5));
  expect(arabic.textContent).toContain('1 sohbette seçili');
  expect(names()).toHaveLength(2);
  button('Vazgeç', arabic).click();
  expect(names()).toHaveLength(2);
  button('Dili sil', arabic).click(); await new Promise((r) => setTimeout(r, 5));
  button('Evet, sil', arabic).click();
  expect(names()).toEqual(['İngilizce']);
  await submit();
  expect((await loadSettings(storage)).languages).toHaveLength(1);
});

test('Undo brings the stored settings back', () => {
  type($('.language .language-name'), 'X');
  $<HTMLInputElement>('input[value=sonnet]').click();
  button('Geri al').click();
  expect(names()).toEqual(['İngilizce', 'Arapça']);
  expect($('input[name=model]:checked').value).toBe('haiku');
  expect($('.save').hidden).toBe(true);
});

test('a failed save says so and keeps the edits', async () => {
  type($('.language .language-name'), 'X');
  storage.broken = true;
  await submit();
  expect($('[role=status]').textContent).toContain('Kaydedilemedi');
  expect(names()[0]).toBe('X');
  expect($('.save').hidden).toBe(false);
});

test('nothing on the page names WhatsApp', () => {
  expect(document.body.textContent).not.toMatch(/WhatsApp/i);
});

test('names are shown as text, never as HTML', async () => {
  await saveSettings(storage, { ...DEFAULT_SETTINGS, languages: [{ id: 'x', name: '<img src=x>', prompt: '</textarea><b>', mixed: false }] });
  await openOptions(document, storage);
  expect(document.querySelector('.language img, .language b')).toBeNull();
  expect($<HTMLTextAreaElement>('.language textarea').value).toBe('</textarea><b>');
});

test('contest answers are turned on with Save', async () => {
  const box = $('#contest');
  expect(box.checked).toBe(false);
  expect(box.labels![0]!.textContent).toBe('Yarışma botuna otomatik cevap ver');
  expect(box.getAttribute('aria-describedby')).toBe('contest-help');
  box.click();
  expect($('.save').hidden).toBe(false);
  await submit();
  expect((await loadSettings(storage)).contestAnswers).toBe(true);
});

test('a language is marked for a group in several languages with its own switch, stored with Save', async () => {
  const arabic = document.querySelectorAll('.language')[1]!;
  const box = arabic.querySelector<HTMLInputElement>('input[type=checkbox]')!;
  expect(box.checked).toBe(false);
  expect(box.labels![0]!.textContent).toBe('Karma grup');
  expect(document.getElementById(box.getAttribute('aria-describedby')!)!.textContent).toContain('hangi dile');
  box.click();
  expect($('.save').hidden).toBe(false);
  await submit();
  expect((await loadSettings(storage)).languages.map((l) => l.mixed)).toEqual([false, true]);
  expect(names()).toEqual(['İngilizce', 'Arapça']);
});

test('a language stored for a group in several languages is shown so, and Undo brings it back', async () => {
  await saveSettings(storage, { ...DEFAULT_SETTINGS, languages: [{ id: 'm', name: 'Karma', prompt: '', mixed: true }] });
  await openOptions(document, storage);
  const box = $('.language input[type=checkbox]');
  expect(box.checked).toBe(true);
  expect($('.save').hidden).toBe(true);
  box.click();
  button('Geri al').click();
  expect($('.language input[type=checkbox]').checked).toBe(true);
});

describe('the built-in prompt for a group in several languages', () => {
  const add = () => { button('Dil ekle').click(); return [...document.querySelectorAll<HTMLElement>('.language')].at(-1)!; };
  const parts = (row: HTMLElement) => ({
    box: row.querySelector<HTMLInputElement>('input[type=checkbox]')!,
    prompt: row.querySelector<HTMLTextAreaElement>('textarea')!,
    load: () => [...row.querySelectorAll('button')].find((b) => b.textContent === 'Hazır talimatı yaz' && !b.hidden),
  });

  test('fills an empty prompt when the language is marked, says so, and is stored with Save', async () => {
    const row = add();
    type(row.querySelector<HTMLInputElement>('.language-name')!, 'Karma');
    const { box, prompt, load } = parts(row);
    box.click();
    expect(prompt.value).toBe(MIXED_PROMPT);
    expect($('[role=status]').textContent).toContain('Hazır karma grup talimatı');
    expect(load()).toBeUndefined(); // It already holds it.
    await submit();
    expect((await loadSettings(storage)).languages.at(-1)).toMatchObject({ name: 'Karma', prompt: MIXED_PROMPT, mixed: true });
  });

  test('taking the mark off before any edit takes the filled prompt away again', () => {
    const { box, prompt } = parts(add());
    box.click();
    box.click();
    expect(prompt.value).toBe('');
  });

  test('a prompt of the owner is never overwritten; a button offers the built-in one instead, and Undo brings the old one back', () => {
    const english = document.querySelector<HTMLElement>('.language')!;
    const { box, prompt, load } = parts(english);
    expect(load()).toBeUndefined();
    box.click();
    expect(prompt.value).toBe(DEFAULT_SETTINGS.languages[0]!.prompt);
    load()!.click();
    expect(prompt.value).toBe(MIXED_PROMPT);
    expect(document.activeElement).toBe(prompt);
    expect($('.save').hidden).toBe(false);
    button('Geri al').click();
    expect($<HTMLTextAreaElement>('.language textarea').value).toBe(DEFAULT_SETTINGS.languages[0]!.prompt);
    expect($('.language input[type=checkbox]').checked).toBe(false);
  });

  test('an edited built-in prompt stays when the mark is taken off', () => {
    const { box, prompt } = parts(add());
    box.click();
    type(prompt, `${MIXED_PROMPT}\n\nOne more wish.`);
    box.click();
    expect(prompt.value).toContain('One more wish.');
  });
});

test('a stored switch is shown ticked', async () => {
  await saveSettings(storage, { ...(await loadSettings(storage)), contestAnswers: true });
  document.documentElement.innerHTML = readFileSync('extension/static/options.html', 'utf8').replace(/<script.*<\/script>/, '');
  await openOptions(document, storage);
  expect($('#contest').checked).toBe(true);
});
