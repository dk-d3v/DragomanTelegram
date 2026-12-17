import { execFile } from 'node:child_process';
import type { ContestAnswer, ContestRequest, Priority, TranslateRequest, TranslationItem } from '../shared/protocol.ts';
import { parseAnswer, parseContestAnswer } from './answer.ts';
import { workerEnvironment } from './environment.ts';
import { CONTEST_PROMPT, contestMessage, requestMessage, SYSTEM_PROMPT } from './prompt.ts';
import { WorkerSlot } from './worker-slot.ts';
import { EngineError, Worker } from './worker.ts';

/** A queue of its own: the two kinds of translation, and the contest posts. */
export type LaneName = Priority | 'contest';

/** From the start of a request's work to its answer, a retry included. */
export const TIME_LIMITS_MS: Record<LaneName, number> = { outgoing: 20_000, incoming: 30_000, contest: 20_000 };

export interface ClaudeOptions {
  /** Path of the claude program, or null when it was not found. */
  command: string | null;
  /** Looks for claude again while it was not found, so that installing it needs no restart. */
  findCommand?: () => string | null;
  leadingArgs?: string[];
  env: NodeJS.ProcessEnv;
  timeLimitsMs: Record<LaneName, number>;
}

interface Job {
  cancelled: boolean;
  worker: Worker | null;
  /** Answers a job that is still waiting in its queue. */
  drop(): void;
}

/** One worker and its queue. */
interface Lane {
  name: LaneName;
  slot: WorkerSlot;
  queue: Promise<unknown>;
}

/** Translates with `claude`. The only module that has to change for another engine. */
export class ClaudeEngine {
  readonly #options: ClaudeOptions;
  readonly #env: NodeJS.ProcessEnv;
  /** Separate lanes, so a message being sent never waits behind incoming ones, nor a contest answer behind either. */
  readonly #lanes: Record<LaneName, Lane>;
  readonly #jobs = new Map<string, Job>();
  #closed = false;
  #command: string | null;

  constructor(options: ClaudeOptions) {
    this.#options = options;
    this.#command = options.command;
    this.#env = workerEnvironment(options.env);
    const lane = (name: LaneName, prompt: string): Lane =>
      ({ name, slot: new WorkerSlot((model) => this.#startWorker(model, prompt)), queue: Promise.resolve() });
    this.#lanes = { outgoing: lane('outgoing', SYSTEM_PROMPT), incoming: lane('incoming', SYSTEM_PROMPT), contest: lane('contest', CONTEST_PROMPT) };
  }

  get workerCount(): number {
    return Object.values(this.#lanes).filter(({ slot }) => slot.running).length;
  }

  /**
   * Starts the translation workers ahead of the first request, which would otherwise wait for
   * one. The contest worker starts with its first post, since most owners never turn it on.
   */
  warmUp(model: string): void {
    if (this.#findCommand() === null) return;
    for (const { slot } of [this.#lanes.outgoing, this.#lanes.incoming]) slot.warmUp(model);
  }

  translate(request: TranslateRequest): Promise<TranslationItem[]> {
    return this.#queue(request.id, this.#lanes[request.priority], request.model, requestMessage(request),
      (answer) => parseAnswer(answer, request.items));
  }

  contest(request: ContestRequest): Promise<ContestAnswer> {
    return this.#queue(request.id, this.#lanes.contest, request.model, contestMessage(request.text), parseContestAnswer);
  }

  #queue<T>(id: string, lane: Lane, model: string, message: string, parse: (answer: string) => T | null): Promise<T> {
    return new Promise((resolve, reject) => {
      const job: Job = { cancelled: false, worker: null, drop: () => reject(cancelled()) };
      this.#jobs.set(id, job);
      lane.queue = lane.queue
        .then(() => this.#run(lane, model, message, parse, job))
        .then(resolve, reject)
        .finally(() => this.#jobs.delete(id));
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

  async #run<T>(lane: Lane, model: string, message: string, parse: (answer: string) => T | null, job: Job): Promise<T> {
    const { slot } = lane;
    const deadline = Date.now() + this.#options.timeLimitsMs[lane.name];
    for (let attempt = 1; ; attempt++) {
      if (job.cancelled) throw cancelled();
      if (this.#closed) throw new EngineError('WORKER_CRASHED', 'The native host is closing.');
      try {
        job.worker = slot.take(model);
        const answer = await job.worker.ask(message, Math.max(0, deadline - Date.now()));
        const parsed = parse(answer);
        if (parsed === null) throw new EngineError('BAD_OUTPUT', 'The answer did not match the request.');
        return parsed;
      } catch (error) {
        const code = error instanceof EngineError ? error.code : null;
        const spoiled = code === 'BAD_OUTPUT' || code === 'WORKER_CRASHED' || code === 'TIMEOUT' || code === 'CANCELLED';
        if (spoiled && !this.#closed) slot.renew();
        const retry = code === 'BAD_OUTPUT' || (code === 'WORKER_CRASHED' && lane.name === 'incoming');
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

  #startWorker(model: string, prompt: string): Worker {
    const command = this.#findCommand();
    const { leadingArgs = [] } = this.#options;
    if (command === null) throw new EngineError('CLAUDE_NOT_FOUND', 'claude.exe was not found on this computer.');
    return new Worker(command, leadingArgs, model, prompt, this.#env);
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
