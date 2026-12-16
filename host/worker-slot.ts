import type { Worker } from './worker.ts';

/** A worker keeps its conversation, so it is replaced before that mixes chats or slows it down (ADR-0003). */
const REQUESTS_PER_WORKER = 20;
/** The replacement starts this many requests early, so it is ready when it is needed. */
const REPLACEMENT_LEAD = 5;

/** Keeps one worker running for one kind of request and replaces it in time. */
export class WorkerSlot {
  readonly #start: (model: string) => Worker;
  #current: Worker | null = null;
  #next: Worker | null = null;
  #served = 0;

  constructor(start: (model: string) => Worker) {
    this.#start = start;
  }

  get running(): boolean {
    return this.#current?.alive ?? false;
  }

  warmUp(model: string): void {
    this.#current ??= this.#start(model);
  }

  /** The worker for the next request. */
  take(model: string): Worker {
    if (!this.#current?.alive || this.#current.model !== model || this.#served >= REQUESTS_PER_WORKER) {
      this.#current?.stop();
      this.#current = this.#next?.alive && this.#next.model === model ? this.#next : null;
      if (!this.#current) this.#next?.stop();
      this.#next = null;
      this.#current ??= this.#start(model);
      this.#served = 0;
    }
    this.#served++;
    if (this.#served > REQUESTS_PER_WORKER - REPLACEMENT_LEAD) this.#next ??= this.#start(model);
    return this.#current;
  }

  /** Ends the current worker, whose state cannot be trusted any more, and prepares a fresh one. */
  renew(): void {
    const model = this.#current?.model;
    this.#current?.stop();
    this.#current = this.#next?.alive ? this.#next : null;
    this.#next = null;
    this.#served = 0;
    if (!this.#current && model) this.#current = this.#start(model);
  }

  async close(): Promise<void> {
    const workers = [this.#current, this.#next].filter((worker) => worker !== null);
    for (const worker of workers) worker.stop();
    await Promise.all(workers.map((worker) => worker.exited));
  }
}
