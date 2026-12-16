import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { tmpdir } from 'node:os';
import { createInterface } from 'node:readline';
import type { ErrorCode } from '../shared/protocol.ts';
import { SYSTEM_PROMPT } from './prompt.ts';

export class EngineError extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

interface Pending {
  resolve(answer: string): void;
  reject(error: EngineError): void;
  timer: NodeJS.Timeout;
}

/** One long-lived `claude` process. It answers one request at a time. */
export class Worker {
  readonly model: string;
  readonly exited: Promise<void>;
  #child: ChildProcessWithoutNullStreams;
  #pending: Pending | null = null;
  #alive = true;

  constructor(command: string, leadingArgs: string[], model: string, env: NodeJS.ProcessEnv) {
    this.model = model;
    this.#child = spawn(command, [
      ...leadingArgs,
      '-p', '--model', model, '--safe-mode', '--strict-mcp-config', '--tools', '',
      '--no-session-persistence', '--verbose',
      '--input-format', 'stream-json', '--output-format', 'stream-json',
      '--system-prompt', SYSTEM_PROMPT,
    ], { env, cwd: tmpdir(), windowsHide: true });

    this.exited = new Promise((resolve) => {
      const ended = () => {
        this.#alive = false;
        this.#fail(new EngineError('WORKER_CRASHED', 'The claude process ended during the request.'));
        resolve();
      };
      this.#child.once('error', ended);
      this.#child.once('close', ended);
    });
    this.#child.stdin.on('error', () => {}); // The close event reports the same failure.
    this.#child.stderr.resume();
    createInterface({ input: this.#child.stdout }).on('line', (line) => this.#onLine(line));
  }

  get alive(): boolean {
    return this.#alive;
  }

  ask(content: string, timeoutMs: number): Promise<string> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#fail(new EngineError('TIMEOUT', 'No translation within the time limit.'));
        this.stop();
      }, timeoutMs);
      this.#pending = { resolve, reject, timer };
      if (!this.#alive) return this.#fail(new EngineError('WORKER_CRASHED', 'The claude process is not running.'));
      this.#child.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content } }) + '\n');
    });
  }

  /** Ends the running request. The process goes too, because it would still answer it. */
  cancel(): void {
    this.#fail(new EngineError('CANCELLED', 'The request was cancelled.'));
    this.stop();
  }

  stop(): void {
    this.#alive = false;
    this.#child.kill();
  }

  #take(): Pending | null {
    const pending = this.#pending;
    this.#pending = null;
    if (pending) clearTimeout(pending.timer);
    return pending;
  }

  #fail(error: EngineError): void {
    this.#take()?.reject(error);
  }

  #onLine(line: string): void {
    let message: { type?: string; is_error?: boolean; result?: unknown };
    try {
      message = JSON.parse(line);
    } catch {
      return; // Not a protocol line.
    }
    if (message?.type !== 'result') return;
    const text = typeof message.result === 'string' ? message.result : '';
    if (message.is_error) this.#fail(classify(text));
    else this.#take()?.resolve(text);
  }
}

/** `claude` reports failures as text, so the kind has to be read from the wording. */
function classify(text: string): EngineError {
  if (/not logged in|\/login|authenticat|oauth/i.test(text)) return new EngineError('NOT_LOGGED_IN', text);
  if (/\blimit\b/i.test(text)) return new EngineError('USAGE_LIMIT', text);
  return new EngineError('BAD_OUTPUT', text || 'claude reported an error.');
}
