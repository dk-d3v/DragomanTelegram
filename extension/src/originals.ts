import type { MessageState } from './incoming-translator.ts';
import type { TelegramPage } from './page-adapter.ts';
import type { TranslationCache } from './translation-cache.ts';

/** How long a sent message may take to get its final id. */
const MATCH_MS = 10_000;

interface Sent {
  chatId: string;
  translation: string;
  original: string;
  at: number;
}

/** Shows the owner's Turkish text under each message that was translated before sending (F10). */
export class Originals {
  readonly #page: Pick<TelegramPage, 'openChat' | 'messageIds' | 'readMessage'>;
  readonly #view: { draw(id: string, state: MessageState, act: () => void): void; remove(id: string): void };
  readonly #cache: TranslationCache;
  readonly #isOn: () => boolean;
  #chatId: string | null = null;
  /** Ids of the owner's messages that had their final id when last looked at. */
  readonly #known = new Set<string>();
  #sent: Sent[] = [];

  constructor(
    page: Pick<TelegramPage, 'openChat' | 'messageIds' | 'readMessage'>,
    view: { draw(id: string, state: MessageState, act: () => void): void; remove(id: string): void },
    cache: TranslationCache,
    isOn: () => boolean,
  ) {
    this.#page = page;
    this.#view = view;
    this.#cache = cache;
    this.#isOn = isOn;
  }

  /** To be told of each message that was translated and sent. */
  sent(chatId: string, translation: string, original: string): void {
    this.#sent.push({ chatId, translation, original, at: Date.now() });
    this.scan();
  }

  /** To be called after every change of the page and of the stored originals. */
  scan(): void {
    const chatId = this.#page.openChat()?.id ?? null;
    const ids = this.#page.messageIds() ?? [];
    // A message that is still being sent has a temporary id with a fraction; only the final one is stored.
    const own = ids.filter((id) => Number.isInteger(Number(id)) && this.#page.readMessage(id)?.author === 'owner');
    const now = Date.now();
    this.#sent = this.#sent.filter((sent) => now - sent.at <= MATCH_MS);
    if (chatId !== this.#chatId) {
      this.#chatId = chatId;
      this.#known.clear();
      for (const id of own) this.#known.add(id);
    }
    const fresh = own.filter((id) => !this.#known.has(id));
    for (const id of fresh) this.#known.add(id);
    if (chatId !== null) this.#match(chatId, fresh);

    const keys = ids.map((id) => `${chatId}:${id}`);
    const isOn = this.#isOn();
    if (isOn) this.#cache.need(keys);
    ids.forEach((id, index) => {
      const original = this.#cache.original(keys[index]!);
      if (original === null) return;
      if (isOn) this.#view.draw(id, { status: 'original', text: original }, () => {});
      else this.#view.remove(id);
    });
  }

  /** Pairs new messages of the owner with what was sent: by their text, or else by order. */
  #match(chatId: string, fresh: string[]): void {
    const waiting = new Set(fresh);
    this.#sent = this.#sent.filter((sent) => {
      if (sent.chatId !== chatId || waiting.size === 0) return true;
      const rows = [...waiting];
      const id = rows.find((row) => squeeze(this.#page.readMessage(row)?.text ?? '') === squeeze(sent.translation)) ?? rows[0]!;
      waiting.delete(id);
      this.#cache.putOriginal(`${chatId}:${id}`, sent.original);
      return false;
    });
  }
}

function squeeze(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}
