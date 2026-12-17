import type { HostResponse } from '../../shared/protocol.ts';

/** Follows whether the Claude plan's limit is reached, from the answers to incoming and outgoing translations. */
export class UsageLimit {
  readonly #onChange: (detail: string | null) => void;
  #isLimited = false;

  /** `onChange` hears the limit message when the limit is reached, and null when a translation works again. */
  constructor(onChange: (detail: string | null) => void) {
    this.#onChange = onChange;
  }

  see(response: HostResponse): void {
    const isLimited = response.type === 'error' && response.code === 'USAGE_LIMIT';
    if (isLimited === this.#isLimited || (!isLimited && response.type !== 'result')) return;
    this.#isLimited = isLimited;
    this.#onChange(response.type === 'error' ? response.message : null);
  }
}
