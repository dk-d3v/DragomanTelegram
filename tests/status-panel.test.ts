// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { beforeEach, expect, test } from 'vitest';
import { recordError, recordPageProblem } from '../extension/src/diagnostics.ts';
import { openStatusPanel } from '../extension/src/status-panel.ts';
import type { HostResponse } from '../shared/protocol.ts';
import { FakeStorage } from './fake-storage.ts';

let storage: FakeStorage;
let answer: HostResponse;
let asked: number;
const text = (id: string) => document.getElementById(id)!.textContent!;
const ok: HostResponse = { id: 's', type: 'status', hostVersion: '1.0.0', claudeVersion: '2.1.332', loggedIn: true, workers: 2 };
const open = () => openStatusPanel(document, storage, async () => { asked++; return answer; });

beforeEach(() => {
  document.documentElement.innerHTML = readFileSync('extension/static/options.html', 'utf8').replace(/<script.*<\/script>/, '');
  storage = new FakeStorage(); answer = ok; asked = 0;
});

test('shows that everything works', async () => {
  await open();
  expect(text('status-host')).toContain('Çalışıyor');
  expect(text('status-claude')).toContain('2.1.332');
  expect(text('status-login')).toBe('Açık');
  expect(text('status-page')).toBe('Sorun görülmedi');
  expect(text('status-error')).toBe('Yok');
});

test('a host that is not running says how to install it and does not guess about claude', async () => {
  answer = { id: 's', type: 'error', code: 'HOST_UNREACHABLE', message: '' };
  await open();
  expect(text('status-host')).toContain('install.ps1');
  expect(text('status-claude')).toBe('Bilinmiyor');
  expect(text('status-login')).toBe('Bilinmiyor');
});

test('a missing claude and a missing login say what to do', async () => {
  answer = { ...ok, claudeVersion: null, loggedIn: false } as HostResponse;
  await open();
  expect(text('status-claude')).toContain('bulunamadı');
  expect(text('status-login')).toBe('Bilinmiyor');
  answer = { ...ok, loggedIn: false } as HostResponse;
  await open();
  expect(text('status-login')).toContain('Kapalı');
});

test('shows the last error and the missing part of the page with their time', async () => {
  await recordError(storage, 'TIMEOUT', 'No translation within the time limit.');
  await recordPageProblem(storage, ['mesaj kutusu']);
  await open();
  expect(text('status-error')).toMatch(/Çeviri çok uzun sürdü\. .*No translation within the time limit\..*\d{2}:\d{2}/s);
  expect(text('status-page')).toMatch(/Bulunamayan: mesaj kutusu.*\d{2}:\d{2}/s);
  await recordPageProblem(storage, null);
  document.getElementById('status-check')!.click();
  await new Promise((r) => setTimeout(r, 5));
  expect(text('status-page')).toBe('Sorun görülmedi');
  expect(asked).toBe(2);
});

test('the page part is named for Telegram, and nothing on the page names WhatsApp', async () => {
  await open();
  expect(document.querySelector('#status dl')!.textContent).toContain('Telegram sayfası');
  expect(document.body.textContent).not.toMatch(/WhatsApp/i);
});

test('an error that the check itself causes is shown at once', async () => {
  answer = { id: 's', type: 'error', code: 'HOST_UNREACHABLE', message: '' };
  await openStatusPanel(document, storage, async () => {
    await recordError(storage, 'HOST_UNREACHABLE', 'Specified native messaging host not found.');
    return answer;
  });
  expect(text('status-error')).toContain('Specified native messaging host not found.');
});

test('a long error text is cut, since it comes from claude and could hold anything', async () => {
  await recordError(storage, 'BAD_OUTPUT', 'x'.repeat(5000));
  expect(((storage.data.get('lastError') as { detail: string }).detail).length).toBeLessThanOrEqual(201);
});

test('the button cannot start a second check while one runs', async () => {
  let release = () => {};
  const done = openStatusPanel(document, storage, () => new Promise((resolve) => { asked++; release = () => resolve(ok); }));
  const button = document.getElementById('status-check') as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  button.click();
  release(); await done;
  expect(asked).toBe(1);
  expect(button.disabled).toBe(false);
});

test('a cancelled translation is not an error', async () => {
  await recordError(storage, 'CANCELLED', '');
  expect(storage.data.size).toBe(0);
});
