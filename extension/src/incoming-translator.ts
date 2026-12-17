import { MAX_ITEMS, type ContextMessage, type ErrorCode, type HostResponse, type TranslationItem } from '../../shared/protocol.ts';
import { MentionMask } from './mentions.ts';
import type { ChatMessage, ContextLine, TelegramPage } from './page-adapter.ts';
import type { Language } from './settings.ts';
import type { TranslationCache } from './translation-cache.ts';

const BATCH_MS = 150;
/** How many messages are translated without being asked when a chat is opened (F4). */
const NEWEST = 20;
/** More messages than this added in one step are history that was loaded, not messages that arrived. */
const MOST_AT_ONCE = 10;

export type MessageState =
  /** Not translated; the owner can ask for it. */
  | { status: 'offer' }
  | { status: 'pending' }
  | { status: 'done'; text: string }
  /** The translation equals the message. Said only when the owner asked for it. */
  | { status: 'same'; asked?: true }
  | { status: 'failed'; code: ErrorCode; detail: string }
  /** The Turkish text of a message the owner sent. */
  | { status: 'original'; text: string };

interface Parts {
  page: Pick<TelegramPage, 'openChat' | 'messageIds' | 'readMessage' | 'contextBefore'>;
  view: {
    /** `act` is the button of the state: translate, translate again, try again. */
    draw(id: string, state: MessageState, act: () => void): void;
    remove(id: string): void;
  };
  cache: TranslationCache;
  /** The language of the open chat, or null when it is left alone. */
  language: () => Language | null;
  contextSize: () => number;
  /** Told once when the usage limit is reached, and with null when translating works again. */
  onLimit: (detail: string | null) => void;
  send: (items: TranslationItem[], language: Language, context: ContextMessage[]) => Promise<HostResponse>;
}

interface Job {
  key: string;
  language: Language;
  context: ContextLine[];
  mentions: string[];
  /** The owner pressed a button for it. */
  asked: boolean;
}

/**
 * Shows the translation of the partner's messages in an open chat that has a language:
 * new messages and the newest ones by itself, older ones on request (F3, F4).
 */
export class IncomingTranslator {
  readonly #parts: Parts;
  #chatId: string | null = null;
  /** Tells the topics of a group apart, which have one chat id. */
  #openView: string | undefined;
  #isOn = false;
  /** The highest message id seen in the open view; null until its messages are there. Ids count upwards. */
  #newest: number | null = null;
  /** Messages to be translated without being asked, by key. */
  readonly #automatic = new Set<string>();
  // A message id is unique only inside its chat, so these are kept by `<chat id>:<message id>`.
  readonly #states = new Map<string, MessageState>();
  /** The wording each state belongs to. */
  readonly #texts = new Map<string, string>();
  #isLimited = false;
  #batch: Job[] = [];
  #batchTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(parts: Parts) {
    this.#parts = parts;
  }

  /** To be called after every change of the page, of the chat's language and of the stored translations. */
  scan(): void {
    const { page, view, cache } = this.#parts;
    const chat = page.openChat();
    if (chat?.view !== this.#openView) {
      this.#openView = chat?.view;
      this.#newest = null;
      this.#automatic.clear();
    }
    this.#chatId = chat?.id ?? null;
    const ids = page.messageIds();
    if (!chat || !ids) return;

    const language = this.#parts.language();
    const isOn = language !== null;
    const isNewlyOn = isOn && !this.#isOn;
    this.#isOn = isOn;
    // New messages are noted also without a language, so that choosing one later translates no history.
    const isFirstLook = this.#newest === null;
    this.#findNew(ids);
    if (!language) {
      for (const id of ids) if (this.#states.has(this.#key(id))) view.remove(id);
      return;
    }
    if (isFirstLook || isNewlyOn) this.#pickNewest(ids);
    cache.need(ids.map((id) => this.#key(id)));
    for (const id of ids) this.#decide(id, language);
    for (const id of ids) this.#draw(this.#key(id));
  }

  #key(id: string): string {
    return `${this.#chatId}:${id}`;
  }

  /**
   * A message is new when its id is above all seen before in this view. Many at once are
   * not new: Telegram loads a piece of the history when the owner scrolls or jumps down.
   */
  #findNew(ids: string[]): void {
    // A message that is still being sent has a temporary id with a fraction.
    const numbers = ids.map(Number).filter(Number.isInteger);
    const before = this.#newest;
    this.#newest = Math.max(before ?? 0, ...numbers);
    if (before === null) return;
    const added = numbers.filter((number) => number > before);
    if (added.length <= MOST_AT_ONCE) for (const number of added) this.#automatic.add(this.#key(String(number)));
  }

  #pickNewest(ids: string[]): void {
    let count = 0;
    for (const id of [...ids].reverse()) {
      if (count === NEWEST) return;
      const message = this.#parts.page.readMessage(id);
      if (!message || !isTranslatable(message)) continue;
      this.#automatic.add(this.#key(id));
      count++;
    }
  }

  /** Gives a message its first state, or a new one when it was edited. */
  #decide(id: string, language: Language): void {
    const { page, cache } = this.#parts;
    const key = this.#key(id);
    const state = this.#states.get(key);
    if (state?.status === 'pending' || !cache.isKnown(key)) return;
    const message = page.readMessage(id);
    if (!message || !isTranslatable(message)) return;
    if (state && this.#texts.get(key) === message.text) return;

    const isEdited = state?.status === 'done' || state?.status === 'same';
    this.#texts.set(key, message.text);
    const stored = cache.translation(key, message.text);
    if (stored !== null) this.#states.set(key, finished(message.text, stored));
    else if (isEdited || this.#automatic.has(key)) this.#enqueue(id, key, language);
    else this.#states.set(key, { status: 'offer' });
  }

  #enqueue(id: string, key: string, language: Language, asked = false): void {
    this.#states.set(key, { status: 'pending' });
    // The context is read now, because another chat may be open when the batch goes out.
    const context = this.#parts.page.contextBefore(id, this.#parts.contextSize());
    const mentions = this.#parts.page.readMessage(id)?.mentions ?? [];
    this.#batch.push({ key, language, context, mentions, asked });
    this.#batchTimer ??= setTimeout(() => this.#flush(), BATCH_MS);
  }

  #flush(): void {
    this.#batchTimer = undefined;
    const batch = this.#batch;
    this.#batch = [];
    // Jobs of one request share a language and a chat, since the context belongs to one chat.
    const groups = Map.groupBy(batch, (job) => `${job.language.id}|${job.key.slice(0, job.key.lastIndexOf(':'))}|${job.language.name}`);
    for (const jobs of groups.values()) {
      // The newest messages go first; they are the ones on screen.
      for (let end = jobs.length; end > 0; end -= MAX_ITEMS) void this.#translate(jobs.slice(Math.max(0, end - MAX_ITEMS), end));
    }
  }

  async #translate(jobs: Job[]): Promise<void> {
    const { language } = jobs[0]!;
    // Nothing in a request tells who anyone is: items are numbered, and mentioned names are hidden.
    const mask = new MentionMask();
    const items = jobs.map(({ key, mentions }, index) => ({ key: String(index + 1), text: mask.hide(this.#texts.get(key)!, mentions) }));
    const context = jobs[0]!.context.map(({ mentions, ...line }) => ({ ...line, text: mask.hide(line.text, mentions) }));
    const response = await this.#parts.send(items, language, context);
    const isLimited = response.type === 'error' && response.code === 'USAGE_LIMIT';
    if (isLimited !== this.#isLimited && (isLimited || response.type === 'result')) {
      this.#isLimited = isLimited;
      this.#parts.onLimit(isLimited ? response.message : null);
    }
    jobs.forEach(({ key, asked }, index) => {
      const text = this.#texts.get(key)!;
      if (response.type === 'result') {
        const translation = mask.show(response.items[index]!.text);
        this.#parts.cache.putTranslation(key, text, translation, language.id);
        const state = finished(text, translation);
        this.#states.set(key, state.status === 'same' && asked ? { status: 'same', asked } : state);
      } else if (isLimited) {
        this.#states.set(key, { status: 'offer' }); // The notice in the header says why.
      } else if (response.type === 'error') {
        this.#states.set(key, { status: 'failed', code: response.code, detail: response.message });
      }
      this.#draw(key);
    });
  }

  #draw(key: string): void {
    const state = this.#states.get(key);
    const chat = `${this.#chatId}:`;
    // The page may already show another chat, with a message of the same number.
    if (!state || !key.startsWith(chat) || !this.#parts.language()) return;
    const id = key.slice(chat.length);
    this.#parts.view.draw(id, state, () => {
      const language = this.#parts.language();
      if (!language || this.#states.get(key)?.status === 'pending' || !key.startsWith(`${this.#chatId}:`)) return;
      this.#enqueue(id, key, language, true);
      this.#draw(key);
    });
  }
}

function isTranslatable(message: ChatMessage): message is ChatMessage & { text: string } {
  return message.author === 'partner' && message.text !== null && /\p{L}/u.test(message.text);
}

function finished(message: string, translation: string): MessageState {
  return translation.trim() === message ? { status: 'same' } : { status: 'done', text: translation };
}
