import type { MessageState } from './incoming-translator.ts';
import type { TelegramPage } from './page-adapter.ts';
import type { TranslationCache, WaitingOriginal } from './translation-cache.ts';

/** How long a sent message is expected to take to get its final id before the order may decide. */
const MATCH_MS = 10_000;
/**
 * How long an original waits for its message. Telegram sometimes leaves a sent message with
 * its temporary id until the tab is reloaded (seen on the live page, 2026-12-17).
 */
const WAIT_MS = 7 * 24 * 3600_000;

interface Expected extends WaitingOriginal {
  /** Until then the order may decide, once, when the text does not match. */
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
  /** Originals shown under messages that still have a temporary id, by `<chat id>:<id>`; not stored. */
  readonly #onTemporary = new Map<string, string>();

  constructor(page: Pick<TelegramPage, 'openChat' | 'messageIds' | 'readMessage'>, view: View, cache: TranslationCache, isOn: () => boolean) {
    this.#page = page;
    this.#view = view;
    this.#cache = cache;
    this.#isOn = isOn;
    // Originals from before a reload; their deadline has passed, so only their text can match.
    void cache.waitingOriginals().then((list) => {
      this.#expected.push(...list.map((waiting) => ({ ...waiting, deadline: 0 })));
      this.scan();
    });
  }

  /**
   * To be called just before a translated message is sent, while its chat is open.
   * Returns the means to take it back when the message did not go out.
   */
  expect(chatId: string, translation: string, original: string): () => void {
    const view = this.#page.openChat()?.view ?? chatId;
    const after = Math.max(0, ...this.#finalIds());
    const now = Date.now();
    const expected: Expected = { chatId, view, translation, original, after, at: now, deadline: now + MATCH_MS };
    this.#expected.push(expected);
    this.#keep();
    setTimeout(() => this.scan(), MATCH_MS + 50); // For the last chance to match it by order.
    return () => {
      this.#expected = this.#expected.filter((other) => other !== expected);
      this.#keep();
    };
  }

  /** To be called after every change of the page and of the stored originals. */
  scan(): void {
    const chat = this.#page.openChat();
    const ids = this.#page.messageIds() ?? [];
    const now = Date.now();
    const before = this.#expected.length;
    this.#expected = this.#expected.filter((expected) => now - expected.at < WAIT_MS);
    if (chat) this.#match(chat.id, chat.view, now);
    if (this.#expected.length !== before) this.#keep();

    if (!chat) return;
    const keys = ids.map((id) => `${chat.id}:${id}`);
    const isOn = this.#isOn();
    if (isOn) this.#cache.need(keys);
    ids.forEach((id, index) => {
      const original = this.#cache.original(keys[index]!) ?? this.#onTemporary.get(keys[index]!) ?? null;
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
   * Pairs each expected message with a new message of the owner by its text. Only when the
   * time is up and a single new message is left does the order decide, once, because Telegram
   * may show a text differently (a link, for example). A message that still has a temporary id
   * shows its original at once; it is stored when the message shows its final id.
   */
  #match(chatId: string, view: string, now: number): void {
    const own = (this.#page.messageIds() ?? []).filter((id) => this.#page.readMessage(id)?.author === 'owner');
    const sameText = (id: string, expected: Expected) => squeeze(this.#page.readMessage(id)?.text ?? '') === squeeze(expected.translation);
    for (const expected of [...this.#expected]) {
      if (expected.chatId !== chatId || expected.view !== view) continue;
      const later = own.filter((id) => Number(id) > expected.after);
      const final = later.filter((id) => Number.isInteger(Number(id)) && this.#cache.isKnown(`${chatId}:${id}`) && this.#cache.original(`${chatId}:${id}`) === null);
      let id = final.find((candidate) => sameText(candidate, expected));
      if (id === undefined && expected.deadline !== 0 && now >= expected.deadline) {
        if (final.length === 1) id = final[0];
        expected.deadline = 0; // The order decides only this once.
      }
      if (id !== undefined) {
        this.#cache.putOriginal(`${chatId}:${id}`, expected.original);
        this.#expected = this.#expected.filter((other) => other !== expected);
        continue;
      }
      const temporary = later.find((candidate) => !Number.isInteger(Number(candidate)) && sameText(candidate, expected));
      if (temporary !== undefined) this.#onTemporary.set(`${chatId}:${temporary}`, expected.original);
    }
  }

  #keep(): void {
    this.#cache.keepWaitingOriginals(this.#expected.map(({ deadline: _deadline, ...waiting }) => waiting));
  }
}

function squeeze(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}
