import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { ClaudeEngine } from '../host/engine.ts';
import { encodeFrame, FrameDecoder } from '../host/framing.ts';
import { runHost } from '../host/host.ts';
import { openLog } from '../host/log.ts';
import { CONTEST_PROMPT } from '../host/prompt.ts';
import { HOST_VERSION } from '../shared/protocol.ts';

const fake = fileURLToPath(new URL('./fake-claude.mjs', import.meta.url));
let dir: string;
let input: PassThrough;
let engine: ClaudeEngine;
let done: Promise<void>;
let replies: any[];
let wake: () => void;

function start(options: { command?: string | null; findCommand?: () => string | null; timeoutMs?: number; startDelayMs?: number } = {}) {
  input = new PassThrough();
  const output = new PassThrough();
  const decoder = new FrameDecoder();
  replies = [];
  wake = () => {};
  output.on('data', (chunk) => { replies.push(...decoder.push(chunk)); wake(); });
  engine = new ClaudeEngine({
    command: options.command === undefined ? process.execPath : options.command,
    findCommand: options.findCommand,
    leadingArgs: [fake],
    env: { ...process.env, FAKE_CLAUDE_DIR: dir, FAKE_START_DELAY_MS: String(options.startDelayMs ?? 0), ANTHROPIC_API_KEY: 'secret' },
    timeLimitsMs: { outgoing: options.timeoutMs ?? 10_000, incoming: options.timeoutMs ?? 10_000, contest: options.timeoutMs ?? 10_000 },
  });
  done = runHost(input, output, engine, openLog(dir));
}

const send = (message: unknown) => input.write(encodeFrame(message));
async function reply(id: string): Promise<any> {
  for (;;) {
    const found = replies.find((r) => r.id === id);
    if (found) return found;
    await new Promise<void>((resolve) => { wake = resolve; });
  }
}
const request = (id: string, text: string, more: object = {}) => ({
  id, type: 'translate', priority: 'incoming', direction: 'toOwner', language: 'English', prompt: 'Polite.',
  model: 'haiku', context: [], items: [{ key: 'k', text }], ...more,
});
const starts = () => readFileSync(join(dir, 'starts.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));

beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'tt-host-')); });
afterEach(async () => { input.end(); await done; rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });

test('translates several requests on one worker', async () => {
  start();
  send(request('1', 'Hello')); send(request('2', 'Bye'));
  expect(await reply('1')).toMatchObject({ type: 'result', items: [{ key: 'k', text: '[toOwner] Hello' }] });
  expect(await reply('2')).toMatchObject({ type: 'result', items: [{ key: 'k', text: '[toOwner] Bye' }] });
  expect((await reply('1')).ms).toBeGreaterThanOrEqual(0);
  expect(starts()).toHaveLength(1);
});

test('starts claude without tools, customizations, transcripts or an API key', async () => {
  start();
  send(request('1', 'Hello')); await reply('1');
  const [{ args, env }] = starts();
  expect(args).toEqual(expect.arrayContaining(['-p', '--safe-mode', '--strict-mcp-config', '--no-session-persistence']));
  expect(args[args.indexOf('--tools') + 1]).toBe('');
  expect(args[args.indexOf('--model') + 1]).toBe('haiku');
  expect(env).not.toContain('ANTHROPIC_API_KEY');
});

test('a changed model gets a new worker', async () => {
  start();
  send(request('1', 'a')); send(request('2', 'b', { model: 'sonnet' }));
  await reply('1'); await reply('2');
  expect(starts().map((s) => s.args[s.args.indexOf('--model') + 1])).toEqual(['haiku', 'sonnet']);
});

test('a malformed answer is retried once on a fresh worker', async () => {
  start();
  send(request('1', 'GARBAGE_ONCE'));
  expect(await reply('1')).toMatchObject({ type: 'result' });
  expect(starts()).toHaveLength(2);
});

test('a crash during an incoming request is retried once', async () => {
  start();
  send(request('1', 'CRASH_ONCE'));
  expect(await reply('1')).toMatchObject({ type: 'result' });
});

test('a crash during an outgoing request is not retried', async () => {
  start();
  send(request('1', 'CRASH_ONCE', { priority: 'outgoing', direction: 'toPartner' }));
  expect(await reply('1')).toMatchObject({ type: 'error', code: 'WORKER_CRASHED' });
});

test.each([
  ['GARBAGE', 'BAD_OUTPUT'], ['CRASH', 'WORKER_CRASHED'], ['LIMIT', 'USAGE_LIMIT'], ['NOLOGIN', 'NOT_LOGGED_IN'],
])('%s is reported as %s and the next request still works', async (text, code) => {
  start();
  send(request('1', text)); send(request('2', 'fine'));
  expect(await reply('1')).toMatchObject({ type: 'error', code });
  expect(await reply('2')).toMatchObject({ type: 'result' });
});

test('the usage limit message of claude is passed on', async () => {
  start();
  send(request('1', 'LIMIT'));
  expect((await reply('1')).message).toContain('resets 6pm');
});

test('a worker that does not answer is reported as TIMEOUT and replaced', async () => {
  start({ timeoutMs: 1500 });
  send(request('1', 'HANG')); send(request('2', 'fine'));
  expect(await reply('1')).toMatchObject({ type: 'error', code: 'TIMEOUT' });
  expect(await reply('2')).toMatchObject({ type: 'result' });
});

test('a missing claude program is reported', async () => {
  start({ command: null });
  send(request('1', 'a')); send({ id: 's', type: 'status' });
  expect(await reply('1')).toMatchObject({ type: 'error', code: 'CLAUDE_NOT_FOUND' });
  expect(await reply('s')).toMatchObject({ type: 'status', claudeVersion: null, loggedIn: false });
});

test('claude installed while the host runs is found at the next request', async () => {
  let installed = false;
  start({ command: null, findCommand: () => (installed ? process.execPath : null) });
  send(request('1', 'a'));
  expect(await reply('1')).toMatchObject({ type: 'error', code: 'CLAUDE_NOT_FOUND' });
  installed = true;
  send(request('2', 'fine'));
  expect(await reply('2')).toMatchObject({ type: 'result' });
});

test('an invalid request is answered with BAD_REQUEST and its id', async () => {
  start();
  send({ ...request('1', 'a'), items: [] });
  expect(await reply('1')).toMatchObject({ type: 'error', code: 'BAD_REQUEST' });
});

test('status reports the versions and the login', async () => {
  start();
  send({ id: 's', type: 'status' });
  expect(await reply('s')).toMatchObject({ type: 'status', hostVersion: HOST_VERSION, claudeVersion: '9.9.9', loggedIn: true });
});

test('the host ends and stops its worker when Chrome closes the connection', async () => {
  start();
  send(request('1', 'a')); await reply('1');
  expect(engine.workerCount).toBe(1);
  input.end(); await done;
  expect(engine.workerCount).toBe(0);
});

const outgoing = { priority: 'outgoing', direction: 'toPartner' };

test('an outgoing request does not wait behind an incoming one', async () => {
  start();
  send(request('in', 'HANG')); send(request('out', 'Selam', outgoing));
  expect(await reply('out')).toMatchObject({ type: 'result', items: [{ key: 'k', text: '[toPartner] Selam' }] });
  expect(replies.find((r) => r.id === 'in')).toBeUndefined();
  expect(engine.workerCount).toBe(2);
});

test('a running request can be cancelled and the next one works', async () => {
  start();
  send(request('1', 'HANG', outgoing)); send({ id: 'c', type: 'cancel', targetId: '1' });
  expect(await reply('1')).toMatchObject({ type: 'error', code: 'CANCELLED' });
  send(request('2', 'fine', outgoing));
  expect(await reply('2')).toMatchObject({ type: 'result' });
});

test('a waiting request can be cancelled without disturbing the running one', async () => {
  start({ startDelayMs: 300 });
  send(request('1', 'first', outgoing)); send(request('2', 'second', outgoing)); send({ id: 'c', type: 'cancel', targetId: '2' });
  expect(await reply('2')).toMatchObject({ type: 'error', code: 'CANCELLED' });
  expect(await reply('1')).toMatchObject({ type: 'result' });
  expect(starts()).toHaveLength(1);
});

test('cancelling an unknown request does nothing', async () => {
  start();
  send({ id: 'c', type: 'cancel', targetId: 'gone' }); send(request('1', 'fine'));
  expect(await reply('1')).toMatchObject({ type: 'result' });
});

test('the time limit covers a retry as well', async () => {
  start({ timeoutMs: 1200, startDelayMs: 800 });
  const started = Date.now();
  send(request('1', 'GARBAGE', outgoing));
  expect(await reply('1')).toMatchObject({ type: 'error', code: 'TIMEOUT' });
  expect(Date.now() - started).toBeLessThan(1900);
});

test('a worker is replaced after 20 requests, with no failed or delayed request', async () => {
  start({ startDelayMs: 600 });
  const run = async (from: number, to: number) => {
    for (let i = from; i <= to; i++) { send(request(`n${i}`, `t${i}`)); await reply(`n${i}`); }
  };
  await run(1, 17);
  await new Promise((resolve) => setTimeout(resolve, 900));
  expect(starts()).toHaveLength(2);
  await run(18, 25);
  expect(starts()).toHaveLength(2);
  const results = replies.filter((r) => /^n\d+$/.test(r.id));
  expect(results.every((r) => r.type === 'result')).toBe(true);
  expect(Math.max(...results.slice(1).map((r) => r.ms))).toBeLessThan(400);
  expect(engine.workerCount).toBe(1);
});

test('the log is off by default', async () => {
  start();
  send(request('1', 'Hello')); await reply('1');
  expect(existsSync(join(dir, 'host.log'))).toBe(false);
});

test('a switched-on log names events, codes and times but never message text', async () => {
  writeFileSync(join(dir, 'log.on'), '');
  start();
  send(request('1', 'Secret words', { context: [{ from: 'owner', text: 'Private past' }], prompt: 'My guidance' }));
  send(request('2', 'GARBAGE'));
  await reply('1'); await reply('2');
  const log = readFileSync(join(dir, 'host.log'), 'utf8');
  expect(log).toMatch(/1 translate incoming toOwner items=1 context=1 model=haiku/);
  expect(log).toMatch(/1 result ms=\d+/);
  expect(log).toMatch(/2 error BAD_OUTPUT ms=\d+/);
  expect(log).not.toMatch(/Secret|Private|guidance|GARBAGE/);
});

const contest = (id: string, text: string) => ({ id, type: 'contest', model: 'haiku', text });

test('answers a contest on its own worker', async () => {
  start();
  send(request('1', 'Hello')); send(contest('2', 'Word: OTENF'));
  expect(await reply('2')).toMatchObject({ type: 'contest', answer: 'OFTEN', letters: 'OTENF' });
  expect((await reply('2')).ms).toBeGreaterThanOrEqual(0);
  await reply('1');
  const prompts = starts().map(({ args }) => args[args.indexOf('--system-prompt') + 1]);
  expect(prompts).toHaveLength(2);
  expect(prompts).toContain(CONTEST_PROMPT);
});

test('a bot message that asks nothing gets no answer', async () => {
  start();
  send(contest('1', 'Round over'));
  expect(await reply('1')).toMatchObject({ type: 'contest', answer: null, letters: null });
});

test('retries a contest answer that is not JSON once', async () => {
  start();
  send(contest('1', 'GARBAGE_ONCE'));
  expect(await reply('1')).toMatchObject({ type: 'contest' });
});

test('a contest answer that stays wrong is BAD_OUTPUT', async () => {
  start();
  send(contest('1', 'GARBAGE'));
  expect(await reply('1')).toMatchObject({ type: 'error', code: 'BAD_OUTPUT' });
});
