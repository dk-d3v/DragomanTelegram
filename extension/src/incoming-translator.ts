import type { Language } from './settings.ts';
import { MAX_ITEMS, type ErrorCode, type HostResponse, type TranslationItem } from '../../shared/protocol.ts';

const BATCH_MS = 150;
/** More messages than this added in one step are history that was loaded, not messages that arrived. */
const MOST_AT_ONCE = 10;

export type MessageState =
  | { status: 'pending' }
  | { status: 'done'; text: string }
  /** The translation equals the message, so there is nothing to add. */
  | { status: 'same' }
  | { status: 'failed'; code: ErrorCode; detail: string };

interface Page {
  openChat(): { id: string; view: string } | null;
  /** Null while the messages of the open chat are not on the page yet. */
  messageIds(): string[] | null;
  readMessage(id: string): { author: 'partner' | 'owner'; text: string | null } | null;
}
interface View {
  draw(id: string, state: MessageState, retry: () => void): void;
  remove(id: string): void;
}

type Send = (items: TranslationItem[], language: Language) => Promise<HostResponse>;

/** Translates each new message from a partner in the open chat, when the chat has a language. */
export class IncomingTranslator {
  readonly #page: Page;
  readonly #view: View;
  readonly #language: () => Language | null;
  readonly #send: Send;

  #chatId: string | null = null;
  /** Tells the topics of a group apart, which have one chat id. */
  #openView: string | undefined;
  /** The highest message id seen in the open view; null until its messages are there. Ids count upwards. */
  #newest: number | null = null;
  // A message id is unique only inside its chat, so these are kept by chat and message.
  readonly #states = new Map<string, MessageState>();
  readonly #texts = new Map<string, string>();
  #batch: { key: string; language: Language }[] = [];
  #batchTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(page: Page, view: View, language: () => Language | null, send: Send) {
    this.#page = page;
    this.#view = view;
    this.#language = language;
    this.#send = send;
  }

  /** To be called after every change of the page. */
  scan(): void {
    const chat = this.#page.openChat();
    if (chat?.view !== this.#openView) {
      this.#openView = chat?.view;
      this.#newest = null;
    }
    this.#chatId = chat?.id ?? null;
    const ids = this.#page.messageIds();
    if (!chat || !ids) return;

    // New messages are noted also without a language, so that choosing one later translates no history.
    const language = this.#language();
    this.#findNew(ids, language);
    for (const id of ids) {
      if (language) this.#draw(this.#key(id));
      else if (this.#states.has(this.#key(id))) this.#view.remove(id);
    }
  }

  #key(id: string): string {
    return `${this.#chatId}:${id}`;
  }

  /**
   * A message is new when its id is above all seen before in this view. Many at once are
   * not new: Telegram loads a piece of the history when the owner scrolls or jumps down.
   */
  #findNew(ids: string[], language: Language | null): void {
    // A message that is still being sent has a temporary id with a fraction.
    const numbers = ids.map(Number).filter(Number.isInteger);
    const before = this.#newest;
    this.#newest = Math.max(before ?? 0, ...numbers);
    if (before === null) return;
    const added = numbers.filter((number) => number > before);
    if (language && added.length <= MOST_AT_ONCE) for (const number of added) this.#read(String(number), language);
  }

  #read(id: string, language: Language): void {
    const message = this.#page.readMessage(id);
    if (message?.author !== 'partner' || message.text === null || !/\p{L}/u.test(message.text)) return;
    const key = this.#key(id);
    this.#texts.set(key, message.text);
    this.#enqueue(key, language);
  }

  #enqueue(key: string, language: Language): void {
    this.#set(key, { status: 'pending' });
    this.#batch.push({ key, language });
    this.#batchTimer ??= setTimeout(() => this.#flush(), BATCH_MS);
  }

  #flush(): void {
    this.#batchTimer = undefined;
    const batch = this.#batch;
    this.#batch = [];
    for (const [language, jobs] of Map.groupBy(batch, (job) => job.language)) {
      const keys = jobs.map(({ key }) => key);
      // The newest messages go first; they are the ones on screen.
      for (let end = keys.length; end > 0; end -= MAX_ITEMS) void this.#translate(keys.slice(Math.max(0, end - MAX_ITEMS), end), language);
    }
  }

  async #translate(keys: string[], language: Language): Promise<void> {
    // The request names its items by number; the chat id would tell who the partner is.
    const items = keys.map((key, index) => ({ key: String(index + 1), text: this.#texts.get(key)! }));
    const response = await this.#send(items, language);
    keys.forEach((key, index) => {
      if (response.type === 'result') {
        const text = response.items[index]!.text;
        this.#set(key, text.trim() === this.#texts.get(key) ? { status: 'same' } : { status: 'done', text });
      } else if (response.type === 'error') {
        this.#set(key, { status: 'failed', code: response.code, detail: response.message });
      }
    });
  }

  #set(key: string, state: MessageState): void {
    this.#states.set(key, state);
    this.#draw(key);
  }

  #draw(key: string): void {
    const state = this.#states.get(key);
    const chat = `${this.#chatId}:`;
    // The page may already show another chat, with a message of the same number.
    if (!state || !key.startsWith(chat) || this.#page.openChat()?.id !== this.#chatId) return;
    this.#view.draw(key.slice(chat.length), state, () => {
      const language = this.#language();
      if (language && this.#states.get(key)?.status !== 'pending') this.#enqueue(key, language);
    });
  }
}
