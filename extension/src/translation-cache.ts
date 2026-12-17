import type { StorageArea } from './settings.ts';

const TRANSLATION = 'tr:';
const ORIGINAL = 'orig:';
const LIMIT = 20_000;
/** One list of the originals that have not found their message yet. */
const WAITING = 'origWaiting';
/**
 * Marks the translations of this build. A build that translates with another engine
 * stored its own under the same keys; those are not shown as this build's.
 */
const ENGINE = 'claude';
/** How many writes pass before the number of entries is checked again. */
const WRITES_PER_TRIM = 500;

interface StoredTranslation {
  text: string;
  languageId: string;
  /** Tells whether the message still has the wording that was translated. */
  source: string;
  engine: string;
  at: number;
}

interface StoredOriginal {
  text: string;
  engine: string;
  at: number;
}

/** A sent message's Turkish text, before the message on the page has its final id. */
export interface WaitingOriginal {
  chatId: string;
  /** The chat or topic it was sent in. */
  view: string;
  translation: string;
  original: string;
  /** The highest message id when it was sent; only a later message can be it. */
  after: number;
  at: number;
}

interface Entry {
  translation?: StoredTranslation;
  original?: StoredOriginal;
}

/**
 * Translations of incoming messages and Turkish originals of sent ones (ADR-0008). An id
 * here is `<chat id>:<message id>`, because a message id is unique only inside its chat.
 */
export class TranslationCache {
  readonly #storage: StorageArea;
  readonly #onLoad: () => void;
  readonly #limit: number;
  readonly #entries = new Map<string, Entry>();
  readonly #loading = new Set<string>();
  #writes = 0;

  /** `onLoad` is called when entries asked for with `need` have become known. */
  constructor(storage: StorageArea, onLoad: () => void, limit = LIMIT) {
    this.#storage = storage;
    this.#onLoad = onLoad;
    this.#limit = limit;
  }

  need(ids: string[]): void {
    const missing = ids.filter((id) => !this.#entries.has(id) && !this.#loading.has(id));
    if (missing.length === 0) return;
    for (const id of missing) this.#loading.add(id);
    void this.#load(missing);
  }

  isKnown(id: string): boolean {
    return this.#entries.has(id);
  }

  /** Null when there is none for this wording of the message. */
  translation(id: string, message: string): string | null {
    const stored = this.#entries.get(id)?.translation;
    return stored?.engine === ENGINE && stored.source === fingerprint(message) ? stored.text : null;
  }

  original(id: string): string | null {
    const stored = this.#entries.get(id)?.original;
    return stored?.engine === ENGINE ? stored.text : null;
  }

  putTranslation(id: string, message: string, text: string, languageId: string): void {
    const translation = { text, languageId, source: fingerprint(message), engine: ENGINE, at: Date.now() };
    this.#entries.set(id, { ...this.#entries.get(id), translation });
    this.#write({ [TRANSLATION + id]: translation });
  }

  putOriginal(id: string, text: string): void {
    const original = { text, engine: ENGINE, at: Date.now() };
    this.#entries.set(id, { ...this.#entries.get(id), original });
    this.#write({ [ORIGINAL + id]: original });
  }

  /** Originals of sent messages that wait for their message to show its final id. */
  async waitingOriginals(): Promise<WaitingOriginal[]> {
    const stored = await this.#storage.get([WAITING]).catch(() => ({}) as Record<string, unknown>);
    const list = stored[WAITING];
    return Array.isArray(list) ? (list as WaitingOriginal[]) : [];
  }

  keepWaitingOriginals(list: WaitingOriginal[]): void {
    this.#storage.set({ [WAITING]: list }).catch((error: unknown) => console.warn('A Turkish original could not be kept:', error));
  }

  /** Removes the oldest entries past the limit. */
  async trim(): Promise<void> {
    const keys = (await this.#storage.getKeys()).filter((key) => key.startsWith(TRANSLATION) || key.startsWith(ORIGINAL));
    if (keys.length <= this.#limit) return;
    const stored = (await this.#storage.get(keys)) as Record<string, { at?: number }>;
    const oldestFirst = keys.sort((a, b) => (stored[a]?.at ?? 0) - (stored[b]?.at ?? 0));
    // Goes a little below the limit, so that not every write needs this.
    const keep = Math.floor(this.#limit * 0.95);
    await this.#storage.remove(oldestFirst.slice(0, keys.length - keep));
  }

  async #load(ids: string[]): Promise<void> {
    const stored = await this.#storage.get(ids.flatMap((id) => [TRANSLATION + id, ORIGINAL + id])).catch((error: unknown) => {
      console.warn('Stored translations could not be read:', error);
      return {} as Record<string, unknown>;
    });
    for (const id of ids) {
      this.#loading.delete(id);
      if (this.#entries.has(id)) continue; // Written in the meantime.
      this.#entries.set(id, {
        translation: stored[TRANSLATION + id] as StoredTranslation | undefined,
        original: stored[ORIGINAL + id] as StoredOriginal | undefined,
      });
    }
    this.#onLoad();
  }

  #write(items: Record<string, unknown>): void {
    const trim = ++this.#writes % WRITES_PER_TRIM === 0;
    this.#storage
      .set(items)
      .then(() => (trim ? this.trim() : undefined))
      .catch((error: unknown) => console.warn('A translation could not be stored:', error));
  }
}

/** A short FNV-1a hash; it only has to notice that a message was edited. */
function fingerprint(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return `${text.length}-${(hash >>> 0).toString(36)}`;
}
