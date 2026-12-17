import { expect, test } from 'vitest';
import { WorkerConnection } from '../extension/src/worker-connection.ts';

function setup() {
  const ports: any[] = [];
  const states: string[] = [];
  let broken = false;
  let valid = true;
  const connection = new WorkerConnection(() => {
    if (broken) throw new Error('Extension context invalidated.');
    const port: any = { sent: [], postMessage: (m: any) => port.sent.push(m), onMessage: { addListener: (f: any) => { port.message = f; } }, onDisconnect: { addListener: (f: any) => { port.die = f; } } };
    ports.push(port);
    return port;
  }, (s) => states.push(s), () => valid);
  return { connection, ports, states, breakExtension: () => { broken = true; }, replaceExtension: () => { valid = false; } };
}

test('answers and states are passed on', async () => {
  const { connection, ports, states } = setup();
  const answer = connection.request({ type: 'status' });
  ports[0].message({ kind: 'state', state: 'connected' });
  ports[0].message({ kind: 'response', ref: ports[0].sent[0].ref, response: { id: 'r', type: 'result', ms: 1, items: [] } });
  expect(await answer).toMatchObject({ type: 'result' });
  expect(states).toEqual(['connected']);
});

test('when the service worker stops, running requests fail and the port is opened again', async () => {
  const { connection, ports } = setup();
  const answer = connection.request({ type: 'status' });
  ports[0].die();
  expect(await answer).toMatchObject({ code: 'HOST_UNREACHABLE' });
  expect(ports).toHaveLength(2);
});

test('a reloaded extension is reported once the old script loses its port', async () => {
  const { connection, ports, states, breakExtension } = setup();
  connection.open();
  breakExtension();
  ports[0].die();
  expect(states).toEqual(['outdated']);
  expect(await connection.request({ type: 'status' })).toMatchObject({ code: 'HOST_UNREACHABLE' });
});

test('a replaced extension says so', () => {
  const { connection, replaceExtension } = setup();
  expect(connection.isOutdated).toBe(false);
  replaceExtension();
  connection.check();
  expect(connection.isOutdated).toBe(true);
});

test('the status panel is opened through the service worker, since a page cannot open it', () => {
  const { connection, ports } = setup();
  connection.openStatus();
  expect(ports[0].sent).toEqual([{ openStatus: true }]);
});

test('aborting a request tells the service worker', () => {
  const { connection, ports } = setup();
  const abort = new AbortController();
  void connection.request({ type: 'status' }, abort.signal);
  abort.abort();
  expect(ports[0].sent.at(-1)).toEqual({ ref: ports[0].sent[0].ref, cancel: true });
});

test('a replaced extension is noticed although Chrome does not close the port', async () => {
  const { connection, ports, states, replaceExtension } = setup();
  connection.open();
  connection.check();
  expect(states).toEqual([]);
  replaceExtension();
  const running = connection.request({ type: 'status' });
  connection.check();
  expect(states).toEqual(['outdated']);
  expect(await running).toMatchObject({ code: 'HOST_UNREACHABLE' });
  expect(ports).toHaveLength(1);
});

test('the reason Chrome gives for a closed port is read, so that it is not reported as an unchecked error', () => {
  let reads = 0;
  const chrome = { runtime: { get lastError() { reads++; return { message: 'The page keeping the extension port is moved into back/forward cache, so the message channel is closed.' }; } } };
  (globalThis as any).chrome = chrome;
  try {
    const { connection, ports } = setup();
    connection.open();
    ports[0].die();
    expect(reads).toBe(1);
  } finally {
    delete (globalThis as any).chrome;
  }
});
