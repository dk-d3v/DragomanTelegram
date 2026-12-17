import type { StorageArea } from '../extension/src/settings.ts';

/** chrome.storage.local with its change events, in memory. */
export class FakeStorage implements StorageArea {
  readonly data = new Map<string, unknown>();
  broken = false;
  #listeners: ((changes: Record<string, { newValue?: unknown }>) => void)[] = [];
  onChanged = { addListener: (listener: (changes: Record<string, { newValue?: unknown }>) => void) => { this.#listeners.push(listener); } };

  async getKeys() { return [...this.data.keys()]; }
  async get(keys: string[]) {
    if (this.broken) throw new Error('storage');
    return structuredClone(Object.fromEntries(keys.filter((k) => this.data.has(k)).map((k) => [k, this.data.get(k)])));
  }
  async set(items: Record<string, unknown>) {
    if (this.broken) throw new Error('storage');
    for (const [k, v] of Object.entries(items)) this.data.set(k, structuredClone(v));
    this.#emit(Object.fromEntries(Object.entries(items).map(([k, v]) => [k, { newValue: structuredClone(v) }])));
  }
  async remove(keys: string | string[]) {
    for (const key of [keys].flat()) {
      this.data.delete(key);
      this.#emit({ [key]: {} });
    }
  }
  #emit(changes: Record<string, { newValue?: unknown }>) { for (const l of this.#listeners) l(changes); }
}
