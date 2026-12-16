import type { HostRequest, HostResponse } from '../../shared/protocol.ts';

const RECONNECT_SECONDS = [1, 2, 5, 10];

export type LinkState = 'connected' | 'unreachable';
type WithoutId<T> = T extends unknown ? Omit<T, 'id'> : never;
/** A request that gets an answer. Cancelling is done with an AbortSignal. */
export type RequestBody = WithoutId<Exclude<HostRequest, { type: 'cancel' }>>;

export interface NativePort {
  postMessage(message: unknown): void;
  disconnect(): void;
  onMessage: { addListener(listener: (message: HostResponse) => void): void };
  onDisconnect: { addListener(listener: () => void): void };
}

/** The single connection to the native host. Reconnects while it is open. */
export class HostLink {
  readonly #connect: () => NativePort;
  readonly #onState: (state: LinkState) => void;
  #port: NativePort | null = null;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #failures = 0;
  #lastId = 0;
  #waiting = new Map<string, (response: HostResponse) => void>();
  state: LinkState | null = null;

  constructor(connect: () => NativePort, onState: (state: LinkState) => void) {
    this.#connect = connect;
    this.#onState = onState;
  }

  open(): void {
    if (this.#port || this.#timer !== undefined) return;
    const port = this.#connect();
    this.#port = port;
    port.onMessage.addListener((response) => {
      if (this.#port !== port) return;
      this.#failures = 0;
      this.#setState('connected');
      this.#waiting.get(response.id)?.(response);
      this.#waiting.delete(response.id);
    });
    port.onDisconnect.addListener(() => {
      if (this.#port === port) this.#onLost();
    });
    // Chrome returns a port even when the host cannot start; only an answer proves it runs.
    void this.request({ type: 'status' });
  }

  close(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#failures = 0;
    this.state = null;
    const port = this.#port;
    this.#port = null;
    port?.disconnect();
    this.#failWaiting();
  }

  request(body: RequestBody, signal?: AbortSignal): Promise<HostResponse> {
    const id = this.#newId();
    return new Promise((resolve) => {
      if (!this.#port) return resolve(unreachable(id));
      this.#waiting.set(id, resolve);
      this.#port.postMessage({ id, ...body });
      signal?.addEventListener('abort', () => {
        if (this.#waiting.has(id)) this.#port?.postMessage({ id: this.#newId(), type: 'cancel', targetId: id });
      });
    });
  }

  #newId(): string {
    return `r-${++this.#lastId}`;
  }

  #onLost(): void {
    this.#port = null;
    this.#setState('unreachable');
    this.#failWaiting();
    const seconds = RECONNECT_SECONDS[Math.min(this.#failures++, RECONNECT_SECONDS.length - 1)]!;
    this.#timer = setTimeout(() => {
      this.#timer = undefined;
      this.open();
    }, seconds * 1000);
  }

  #failWaiting(): void {
    for (const [id, resolve] of this.#waiting) resolve(unreachable(id));
    this.#waiting.clear();
  }

  #setState(state: LinkState): void {
    if (this.state === state) return;
    this.state = state;
    this.#onState(state);
  }
}

export function unreachable(id: string): HostResponse {
  return { id, type: 'error', code: 'HOST_UNREACHABLE', message: 'The native host is not running.' };
}
