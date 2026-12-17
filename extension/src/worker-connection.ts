import { takeLastError } from './last-error.ts';
import type { HostResponse } from '../../shared/protocol.ts';
import { unreachable, type LinkState, type RequestBody } from './host-link.ts';
import type { TabRequest, WorkerMessage } from './tab-messages.ts';

export interface WorkerPort {
  postMessage(message: TabRequest): void;
  onMessage: { addListener(listener: (message: WorkerMessage) => void): void };
  onDisconnect: { addListener(listener: () => void): void };
}

/** The content script's end of the port to the service worker. */
export class WorkerConnection {
  readonly #connect: () => WorkerPort;
  readonly #onState: (state: LinkState | 'outdated') => void;
  readonly #isValid: () => boolean;
  #isOutdated = false;
  #port: WorkerPort | null = null;
  #lastRef = 0;
  #waiting = new Map<number, (response: HostResponse) => void>();

  /** `isValid` tells whether this script still belongs to the installed extension. */
  constructor(connect: () => WorkerPort, onState: (state: LinkState | 'outdated') => void, isValid: () => boolean) {
    this.#connect = connect;
    this.#onState = onState;
    this.#isValid = isValid;
  }

  /** True once this script no longer belongs to the installed extension; the page has to be reloaded. */
  get isOutdated(): boolean {
    return this.#isOutdated;
  }

  /** Chrome does not tell a page that its extension was reloaded or removed, so this has to be asked. */
  check(): void {
    if (this.#isValid() || this.#isOutdated) return;
    this.#setOutdated();
  }

  /** Chrome may stop the service worker; connecting starts it again. */
  open(): void {
    this.check();
    if (this.#port || this.#isOutdated) return;
    let port: WorkerPort;
    try {
      port = this.#connect();
    } catch {
      return this.#setOutdated();
    }
    this.#port = port;
    port.onMessage.addListener((message) => {
      if (message.kind === 'state') return this.#onState(message.state);
      this.#waiting.get(message.ref)?.(message.response);
      this.#waiting.delete(message.ref);
    });
    port.onDisconnect.addListener(() => {
      takeLastError(); // A page that went into the back/forward cache comes back with a new port.
      this.#port = null;
      this.#failWaiting();
      this.open();
    });
  }

  #setOutdated(): void {
    this.#isOutdated = true;
    this.#port = null;
    this.#failWaiting();
    this.#onState('outdated');
  }

  #failWaiting(): void {
    for (const resolve of this.#waiting.values()) resolve(unreachable(''));
    this.#waiting.clear();
  }

  /** Opens the options page at its status panel; a page cannot do that itself. */
  openStatus(): void {
    this.open();
    this.#port?.postMessage({ openStatus: true });
  }

  request(request: RequestBody, signal?: AbortSignal): Promise<HostResponse> {
    this.open();
    const port = this.#port;
    if (!port) return Promise.resolve(unreachable(''));
    const ref = ++this.#lastRef;
    return new Promise((resolve) => {
      this.#waiting.set(ref, resolve);
      port.postMessage({ ref, request });
      signal?.addEventListener('abort', () => {
        if (this.#waiting.has(ref)) port.postMessage({ ref, cancel: true });
      });
    });
  }
}
