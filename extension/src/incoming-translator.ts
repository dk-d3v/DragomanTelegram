import { MAX_ITEMS, type ErrorCode, type HostResponse, type TranslationItem } from '../../shared/protocol.ts';

const BATCH_MS = 150;
/** The chat counts as loaded when no message was added for this long. */
const SETTLE_MS = 1000;

export type MessageState =
  | { status: 'pending' }
  | { status: 'done'; text: string }
  /** The translation equals the message, so there is nothing to add. */
  | { status: 'same' }
  | { status: 'failed'; code: ErrorCode; detail: string };

interface Page {
  openChat(): { id: string } | null;
  /** Null while the messages of the open chat are not on the page yet. */
  messageIds(): string[] | null;
  readMessage(id: string): { author: 'partner' | 'owner'; text: string | null } | null;
}
interface View {
  draw(id: string, state: MessageState, retry: () => void): void;
}

/** Translates each new message from a partner in the open chat. */
export class IncomingTranslator {
  readonly #page: Page;
  readonly #view: View;
  readonly #send: (items: TranslationItem[]) => Promise<HostResponse>;

  #chatId: string | null = null;
  #settled = false;
  #settleTimer: ReturnType<typeof setTimeout> | undefined;
  /** The highest message id seen in the open chat. Telegram counts upwards within a chat. */
  #newest = 0;
  // A message id is unique only inside its chat, so these are kept by chat and message.
  readonly #states = new Map<string, MessageState>();
  readonly #texts = new Map<string, string>();
  #batch: string[] = [];
  #batchTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(page: Page, view: View, send: (items: TranslationItem[]) => Promise<HostResponse>) {
    this.#page = page;
    this.#view = view;
    this.#send = send;
  }

  /** To be called after every change of the page. */
  scan(): void {
    const chatId = this.#page.openChat()?.id ?? null;
    if (chatId !== this.#chatId) {
      this.#chatId = chatId;
      this.#settled = false;
      this.#newest = 0;
      this.#stopWaiting();
    }
    if (chatId === null) return;

    const ids = this.#page.messageIds();
    if (!ids) {
      this.#stopWaiting(); // The time to settle runs from the first messages, not from the click on the chat.
      return;
    }
    if (!this.#settled && this.#settleTimer === undefined) this.#waitForRest();
    this.#findNew(ids);
    for (const id of ids) this.#draw(this.#key(id));
  }

  #key(id: string): string {
    return `${this.#chatId}:${id}`;
  }

  #waitForRest(): void {
    this.#stopWaiting();
    this.#settleTimer = setTimeout(() => { this.#settled = true; }, SETTLE_MS);
  }

  #stopWaiting(): void {
    clearTimeout(this.#settleTimer);
    this.#settleTimer = undefined;
  }

  /** A message is new when its id is above all seen before; anything else is history that scrolled in. */
  #findNew(ids: string[]): void {
    const before = this.#newest;
    for (const id of ids) {
      const number = Number(id);
      // A message that is still being sent has a temporary id with a fraction.
      if (!Number.isInteger(number) || number <= before) continue;
      this.#newest = Math.max(this.#newest, number);
      if (this.#settled) this.#read(id);
    }
    if (!this.#settled && this.#newest > before) this.#waitForRest();
  }

  #read(id: string): void {
    const message = this.#page.readMessage(id);
    if (message?.author !== 'partner' || message.text === null || !/\p{L}/u.test(message.text)) return;
    const key = this.#key(id);
    this.#texts.set(key, message.text);
    this.#enqueue(key);
  }

  #enqueue(key: string): void {
    this.#set(key, { status: 'pending' });
    this.#batch.push(key);
    this.#batchTimer ??= setTimeout(() => this.#flush(), BATCH_MS);
  }

  #flush(): void {
    this.#batchTimer = undefined;
    const keys = this.#batch;
    this.#batch = [];
    for (let i = 0; i < keys.length; i += MAX_ITEMS) void this.#translate(keys.slice(i, i + MAX_ITEMS));
  }

  async #translate(keys: string[]): Promise<void> {
    const response = await this.#send(keys.map((key) => ({ key, text: this.#texts.get(key)! })));
    if (response.type === 'result') {
      for (const { key, text } of response.items) {
        this.#set(key, text.trim() === this.#texts.get(key) ? { status: 'same' } : { status: 'done', text });
      }
    } else if (response.type === 'error') {
      for (const key of keys) this.#set(key, { status: 'failed', code: response.code, detail: response.message });
    }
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
      if (this.#states.get(key)?.status !== 'pending') this.#enqueue(key);
    });
  }
}
