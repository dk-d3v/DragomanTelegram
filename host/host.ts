import type { Readable, Writable } from 'node:stream';
import { HOST_VERSION, type HostResponse } from '../shared/protocol.ts';
import type { ClaudeEngine } from './engine.ts';
import { encodeFrame, FrameDecoder } from './framing.ts';
import type { Log } from './log.ts';
import { parseRequest } from './validate.ts';
import { EngineError } from './worker.ts';

/** Serves requests until the input ends, which is how Chrome closes a native host. */
export async function runHost(input: Readable, output: Writable, engine: ClaudeEngine, log: Log = () => {}): Promise<void> {
  const decoder = new FrameDecoder();
  output.on('error', () => {}); // Chrome is gone; the input ends as well.
  log(`start host=${HOST_VERSION}`);
  try {
    for await (const chunk of input) {
      for (const message of decoder.push(chunk as Buffer)) {
        void answer(message, engine, log).then((response) => response && output.write(encodeFrame(response)));
      }
    }
  } finally {
    await engine.close();
    log('end');
  }
}

async function answer(message: unknown, engine: ClaudeEngine, log: Log): Promise<HostResponse | null> {
  const rawId = (message as { id?: unknown } | null)?.id;
  const id = typeof rawId === 'string' ? rawId : '';
  let request;
  try {
    request = parseRequest(message);
  } catch (error) {
    log(`${id} error BAD_REQUEST`);
    return { id, type: 'error', code: 'BAD_REQUEST', message: (error as Error).message };
  }
  if (request.type === 'cancel') {
    log(`${request.targetId} cancel`);
    engine.cancel(request.targetId);
    return null; // The cancelled request itself is answered.
  }
  if (request.type === 'status') {
    return { id, type: 'status', hostVersion: HOST_VERSION, ...(await engine.status()), workers: engine.workerCount };
  }
  if (request.type === 'contest') {
    log(`${id} contest model=${request.model}`);
    const started = performance.now();
    try {
      const { answer, letters } = await engine.contest(request);
      const ms = Math.round(performance.now() - started);
      log(`${id} contest ms=${ms} answered=${answer !== null}`);
      return { id, type: 'contest', ms, answer, letters };
    } catch (error) {
      const code = error instanceof EngineError ? error.code : 'WORKER_CRASHED';
      log(`${id} error ${code}`);
      return { id, type: 'error', code, message: (error as Error).message };
    }
  }
  const { priority, direction, items: { length: items }, context: { length: context }, model } = request;
  log(`${id} translate ${priority} ${direction} items=${items} context=${context} model=${model}`);
  const started = performance.now();
  const elapsed = () => Math.round(performance.now() - started);
  try {
    const translations = await engine.translate(request);
    const ms = elapsed();
    log(`${id} result ms=${ms}`);
    return { id, type: 'result', ms, items: translations };
  } catch (error) {
    const code = error instanceof EngineError ? error.code : 'WORKER_CRASHED';
    log(`${id} error ${code} ms=${elapsed()}`);
    return { id, type: 'error', code, message: (error as Error).message };
  }
}
