/**
 * Reads the reason Chrome gave for the last failure of an extension API, such as a port that
 * closed because its page went into the back/forward cache. Chrome reports a reason that no
 * one reads as an "Unchecked runtime.lastError" on the extensions page.
 */
export function takeLastError(): string {
  return (globalThis as { chrome?: typeof chrome }).chrome?.runtime?.lastError?.message ?? '';
}
