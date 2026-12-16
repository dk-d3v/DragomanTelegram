import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { HostLink, type LinkState, type RequestBody } from '../extension/src/host-link.ts';

class FakePort {
  sent: any[] = [];
  #message: ((m: any) => void)[] = [];
  #disconnect: (() => void)[] = [];
  onMessage = { addListener: (f: any) => { this.#message.push(f); } };
  onDisconnect = { addListener: (f: any) => { this.#disconnect.push(f); } };
  closed = false;
  postMessage(m: any) { this.sent.push(m); }
  disconnect() { this.closed = true; }
  reply(m: any) { this.#message.forEach((f) => f(m)); }
  die() { this.#disconnect.forEach((f) => f()); }
}
let ports: FakePort[];
let states: LinkState[];
let link: HostLink;
const body: RequestBody = { type: 'translate', priority: 'incoming', direction: 'toOwner', language: 'English', prompt: '', model: 'haiku', context: [], items: [{ key: 'k', text: 't' }] };

beforeEach(() => {
  vi.useFakeTimers();
  ports = []; states = [];
  link = new HostLink(() => { const p = new FakePort(); ports.push(p); return p; }, (s) => states.push(s));
});
afterEach(() => { vi.useRealTimers(); });

test('is connected once the host has answered', () => {
  link.open();
  expect(states).toEqual([]);
  ports[0]!.reply({ id: ports[0]!.sent[0].id, type: 'status' });
  expect(states).toEqual(['connected']);
});

test('answers reach the request they belong to', async () => {
  link.open();
  const a = link.request({ ...body }); const b = link.request({ ...body });
  const [, ra, rb] = ports[0]!.sent;
  expect(ra.id).not.toBe(rb.id);
  ports[0]!.reply({ id: rb.id, type: 'result', ms: 2, items: [] });
  ports[0]!.reply({ id: ra.id, type: 'result', ms: 1, items: [] });
  expect(await a).toMatchObject({ ms: 1 });
  expect(await b).toMatchObject({ ms: 2 });
});

test('when the host stops, running and later requests fail visibly', async () => {
  link.open();
  const running = link.request({ ...body });
  ports[0]!.die();
  expect(await running).toMatchObject({ type: 'error', code: 'HOST_UNREACHABLE' });
  expect(await link.request({ ...body })).toMatchObject({ type: 'error', code: 'HOST_UNREACHABLE' });
  expect(states).toEqual(['unreachable']);
});

test('reconnects after 1, 2, 5, 10 and 10 seconds', () => {
  link.open();
  for (const seconds of [1, 2, 5, 10, 10]) {
    const count = ports.length;
    ports.at(-1)!.die();
    vi.advanceTimersByTime(seconds * 1000 - 1);
    expect(ports).toHaveLength(count);
    vi.advanceTimersByTime(1);
    expect(ports).toHaveLength(count + 1);
  }
});

test('the wait starts over after a working connection', () => {
  link.open();
  ports[0]!.die(); vi.advanceTimersByTime(1000);
  ports[1]!.die(); vi.advanceTimersByTime(2000);
  ports[2]!.reply({ id: 'x', type: 'status' });
  ports[2]!.die(); vi.advanceTimersByTime(1000);
  expect(ports).toHaveLength(4);
});

test('closing ends the host and stops reconnecting', () => {
  link.open(); link.close();
  expect(ports[0]!.closed).toBe(true);
  vi.advanceTimersByTime(60_000);
  expect(ports).toHaveLength(1);
  link.open();
  expect(ports).toHaveLength(2);
});

test('aborting a request asks the host to cancel it', async () => {
  link.open();
  const abort = new AbortController();
  void link.request(body, abort.signal);
  const { id } = ports[0]!.sent.at(-1);
  abort.abort();
  expect(ports[0]!.sent.at(-1)).toMatchObject({ type: 'cancel', targetId: id });
});

test('aborting after the answer sends nothing', async () => {
  link.open();
  const abort = new AbortController();
  const answer = link.request(body, abort.signal);
  ports[0]!.reply({ id: ports[0]!.sent.at(-1).id, type: 'result', ms: 1, items: [] });
  await answer;
  const count = ports[0]!.sent.length;
  abort.abort();
  expect(ports[0]!.sent).toHaveLength(count);
});
