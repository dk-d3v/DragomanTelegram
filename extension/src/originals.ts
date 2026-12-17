import type { MessageState } from './incoming-translator.ts';
import type { TelegramPage } from './page-adapter.ts';
import type { TranslationCache } from './translation-cache.ts';

/** How long a sent message may take to get its final id. */
const MATCH_MS = 10_000;

interface Expected {
  chatId: string;
  /** The chat or topic it was sent in. */
  view: string;
  translation: string;
  original: string;
  /** The highest message id when it was sent; only a later message can be it. */
  after: number;
  deadline: number;
}

type View = { draw(id: string, state: MessageState, act: () => void): void; remove(id: string): void };

/** Shows the owner's Turkish text under each message that was translated before sending (F10). */
export class Originals {
  readonly #page: Pick<TelegramPage, 'openChat' | 'messageIds' | 'readMessage'>;
  readonly #view: View;
  readonly #cache: TranslationCache;
  readonly #isOn: () => boolean;
  #expected: Expected[] = [];

  constructor(page: Pick<TelegramPage, 'openChat' | 'messageIds' | 'readMessage'>, view: View, cache: TranslationCache, isOn: () => boolean) {
    this.#page = page;
    this.#view = view;
    this.#cache = cache;
    this.#isOn = isOn;
  }

  /**
   * To be called just before a translated message is sent, while its chat is open.
   * Returns the means to take it back when the message did not go out.
   */
  expect(chatId: string, translation: string, original: string): () => void {
    const view = this.#page.openChat()?.view ?? chatId;
    const after = Math.max(0, ...this.#finalIds());
    const expected: Expected = { chatId, view, translation, original, after, deadline: Date.now() + MATCH_MS };
    this.#expected.push(expected);
    setTimeout(() => this.scan(), MATCH_MS + 50); // For the last chance to match it.
    return () => {
      this.#expected = this.#expected.filter((other) => other !== expected);
    };
  }

  /** To be called after every change of the page and of the stored originals. */
  scan(): void {
    const chat = this.#page.openChat();
    const ids = this.#page.messageIds() ?? [];
    const now = Date.now();
    if (chat) this.#match(chat.id, chat.view, now);
    this.#expected = this.#expected.filter((expected) => expected.deadline > now);

    const keys = ids.map((id) => `${chat?.id}:${id}`);
    const isOn = this.#isOn();
    if (!chat) return;
    if (isOn) this.#cache.need(keys);
    ids.forEach((id, index) => {
      const original = this.#cache.original(keys[index]!);
      if (original === null) return;
      if (isOn) this.#view.draw(id, { status: 'original', text: original }, () => {});
      else this.#view.remove(id);
    });
  }

  /** Final ids of messages on the page; a message being sent has a temporary id with a fraction. */
  #finalIds(): number[] {
    return (this.#page.messageIds() ?? []).map(Number).filter(Number.isInteger);
  }

  /**
   * Pairs each expected message with a new message of the owner by its text. Only when
   * time is up and a single new message is left does the order decide, because Telegram
   * may show a text differently (a link, for example).
   */
  #match(chatId: string, view: string, now: number): void {
    const own = this.#finalIds().filter((id) => this.#page.readMessage(String(id))?.author === 'owner');
    const isFree = (id: number) => this.#cache.original(`${chatId}:${id}`) === null;
    for (const expected of [...this.#expected]) {
      if (expected.view !== view) continue;
      const candidates = own.filter((id) => id > expected.after && isFree(id));
      let id = candidates.find((candidate) => squeeze(this.#page.readMessage(String(candidate))?.text ?? '') === squeeze(expected.translation));
      if (id === undefined && now >= expected.deadline && candidates.length === 1) id = candidates[0];
      if (id === undefined) continue;
      this.#cache.putOriginal(`${chatId}:${id}`, expected.original);
      this.#expected = this.#expected.filter((other) => other !== expected);
    }
  }
}

function squeeze(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}
