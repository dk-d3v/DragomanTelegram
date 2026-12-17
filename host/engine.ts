import { execFile } from 'node:child_process';
import type { Priority, TranslateRequest, TranslationItem } from '../shared/protocol.ts';
import { parseAnswer } from './answer.ts';
import { workerEnvironment } from './environment.ts';
import { requestMessage } from './prompt.ts';
import { WorkerSlot } from './worker-slot.ts';
import { EngineError, Worker } from './worker.ts';

/** From the start of a request's work to its answer, a retry included. */
export const TIME_LIMITS_MS: Record<Priority, number> = { outgoing: 20_000, incoming: 30_000 };

export interface ClaudeOptions {
  /** Path of the claude program, or null when it was not found. */
  command: string | null;
  /** Looks for claude again while it was not found, so that installing it needs no restart. */
  findCommand?: () => string | null;
  leadingArgs?: string[];
  env: NodeJS.ProcessEnv;
  timeLimitsMs: Record<Priority, number>;
}

interface Job {
  cancelled: boolean;
  worker: Worker | null;
  /** Answers a job that is still waiting in its queue. */
  drop(): void;
}

/** One worker and its queue. */
interface Lane {
  slot: WorkerSlot;
  queue: Promise<unknown>;
}

/** Translates with `claude`. The only module that has to change for another engine. */
export class ClaudeEngine {
  readonly #options: ClaudeOptions;
  readonly #env: NodeJS.ProcessEnv;
  /** Separate lanes, so a message being sent never waits behind incoming ones. */
  readonly #lanes: Record<Priority, Lane>;
  readonly #jobs = new Map<string, Job>();
  #closed = false;
  #command: string | null;

  constructor(options: ClaudeOptions) {
    this.#options = options;
    this.#command = options.command;
    this.#env = workerEnvironment(options.env);
    const lane = (): Lane => ({ slot: new WorkerSlot((model) => this.#startWorker(model)), queue: Promise.resolve() });
    this.#lanes = { outgoing: lane(), incoming: lane() };
  }

  get workerCount(): number {
    return Object.values(this.#lanes).filter(({ slot }) => slot.running).length;
  }

  /** Starts the workers ahead of the first request, which would otherwise wait for one. */
  warmUp(model: string): void {
    if (this.#findCommand() === null) return;
    for (const { slot } of Object.values(this.#lanes)) slot.warmUp(model);
  }

  translate(request: TranslateRequest): Promise<TranslationItem[]> {
    const lane = this.#lanes[request.priority];
    return new Promise((resolve, reject) => {
      const job: Job = { cancelled: false, worker: null, drop: () => reject(cancelled()) };
      this.#jobs.set(request.id, job);
      lane.queue = lane.queue
        .then(() => this.#run(request, job, lane.slot))
        .then(resolve, reject)
        .finally(() => this.#jobs.delete(request.id));
    });
  }

  cancel(id: string): void {
    const job = this.#jobs.get(id);
    if (!job) return;
    job.cancelled = true;
    if (job.worker) job.worker.cancel();
    else job.drop();
  }

  async status(): Promise<{ claudeVersion: string | null; loggedIn: boolean }> {
    const [version, auth] = await Promise.all([this.#output(['--version']), this.#output(['auth', 'status'])]);
    let loggedIn = false;
    try {
      loggedIn = JSON.parse(auth).loggedIn === true;
    } catch { /* Not logged in, or claude is missing. */ }
    return { claudeVersion: /\d+\.\d+\.\d+/.exec(version)?.[0] ?? null, loggedIn };
  }

  async close(): Promise<void> {
    this.#closed = true;
    await Promise.all(Object.values(this.#lanes).map(({ slot }) => slot.close()));
  }

  async #run(request: TranslateRequest, job: Job, slot: WorkerSlot): Promise<TranslationItem[]> {
    const deadline = Date.now() + this.#options.timeLimitsMs[request.priority];
    for (let attempt = 1; ; attempt++) {
      if (job.cancelled) throw cancelled();
      if (this.#closed) throw new EngineError('WORKER_CRASHED', 'The native host is closing.');
      try {
        job.worker = slot.take(request.model);
        const answer = await job.worker.ask(requestMessage(request), Math.max(0, deadline - Date.now()));
        const items = parseAnswer(answer, request.items);
        if (!items) throw new EngineError('BAD_OUTPUT', 'The answer did not match the request.');
        return items;
      } catch (error) {
        const code = error instanceof EngineError ? error.code : null;
        const spoiled = code === 'BAD_OUTPUT' || code === 'WORKER_CRASHED' || code === 'TIMEOUT' || code === 'CANCELLED';
        if (spoiled && !this.#closed) slot.renew();
        const retry = code === 'BAD_OUTPUT' || (code === 'WORKER_CRASHED' && request.priority === 'incoming');
        if (!retry || attempt === 2 || this.#closed) throw error;
      } finally {
        job.worker = null;
      }
    }
  }

  #findCommand(): string | null {
    this.#command ??= this.#options.findCommand?.() ?? null;
    return this.#command;
  }

  #startWorker(model: string): Worker {
    const command = this.#findCommand();
    const { leadingArgs = [] } = this.#options;
    if (command === null) throw new EngineError('CLAUDE_NOT_FOUND', 'claude.exe was not found on this computer.');
    return new Worker(command, leadingArgs, model, this.#env);
  }

  #output(args: string[]): Promise<string> {
    const command = this.#findCommand();
    const { leadingArgs = [] } = this.#options;
    if (command === null) return Promise.resolve('');
    return new Promise((resolve) => {
      execFile(command, [...leadingArgs, ...args], { env: this.#env, windowsHide: true, timeout: 15_000 },
        (_error, stdout) => resolve(stdout));
    });
  }
}

function cancelled(): EngineError {
  return new EngineError('CANCELLED', 'The request was cancelled.');
}
