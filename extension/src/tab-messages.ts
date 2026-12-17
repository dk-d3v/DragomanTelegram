import type { HostResponse } from '../../shared/protocol.ts';
import type { LinkState, RequestBody } from './host-link.ts';

/** Messages on the port between a Telegram tab and the service worker. */
export type TabRequest = { ref: number; request: RequestBody } | { ref: number; cancel: true } | { openStatus: true };

export type WorkerMessage =
  | { kind: 'response'; ref: number; response: HostResponse }
  | { kind: 'state'; state: LinkState };
