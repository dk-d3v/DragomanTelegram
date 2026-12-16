import type { HostResponse } from '../../shared/protocol.ts';
import type { ComposeView } from './compose-view.ts';
import { PROBLEMS } from './message-view.ts';
import type { TelegramPage } from './page-adapter.ts';

/** A little more than the native host's own limit, for a host that does not answer at all. */
const ANSWER_LIMIT_MS = 25_000;

interface Parts {
  window: Window;
  page: TelegramPage;
  view: ComposeView;
  /** Whether messages of the open chat are translated. */
  isOn: () => boolean;
  translate: (text: string, signal: AbortSignal) => Promise<HostResponse>;
  /** Told at each Enter whether Telegram is set to send with it. */
  onSendKey: (isEnter: boolean) => void;
  answerLimitMs?: number;
}

/**
 * Translates the message box on Enter and sends the translation (ADR-0005).
 * Every doubtful state ends with nothing sent and the Turkish text in the box.
 */
export class OutgoingInterceptor {
  readonly #parts: Parts;
  /** Set while the box is locked; aborting it gives the box back. */
  #running: AbortController | null = null;
  /** True while the translation is written and sent, when it is too late to cancel. */
  #isSending = false;
  readonly #listeners: [string, (event: Event) => void][] = [
    ['keydown', (event) => this.#onKey(event as KeyboardEvent, false)],
    ...['beforeinput', 'paste', 'cut', 'drop'].map((type): [string, (event: Event) => void] => [type, (event) => this.#guardBox(event)]),
    ...['pointerdown', 'mousedown', 'click'].map((type): [string, (event: Event) => void] => [type, (event) => this.#guardButtons(event)]),
  ];

  /** On <html> a key comes after the document, where an open list takes it, and before the box, where Telegram sends. */
  readonly #onKeyPastLists = (event: KeyboardEvent): void => {
    if (event.key === 'Enter') this.#onKey(event, true);
  };

  constructor(parts: Parts) {
    this.#parts = parts;
  }

  /** Capturing on the window comes before every handler Telegram has on the page. */
  attach(): void {
    for (const [type, listener] of this.#listeners) this.#parts.window.addEventListener(type, listener, true);
    this.#parts.window.document.documentElement.addEventListener('keydown', this.#onKeyPastLists, true);
  }

  detach(): void {
    for (const [type, listener] of this.#listeners) this.#parts.window.removeEventListener(type, listener, true);
    this.#parts.window.document.documentElement.removeEventListener('keydown', this.#onKeyPastLists, true);
  }

  #onKey(event: KeyboardEvent, listsHadTheirTurn: boolean): void {
    const { page, view } = this.#parts;
    if (page.isOwnEvent(event)) return;
    if (this.#running) return this.#onKeyWhileLocked(event, this.#running);
    if (!page.isForBox(event.target)) return;
    view.clear();
    // Ctrl+Enter sends the text as it is; Telegram does that by itself.
    if (event.key !== 'Enter' || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
    if (!this.#parts.isOn() || page.isEnlarged() || !page.isNewMessage()) return;
    if (!listsHadTheirTurn && page.isSuggesting()) return;
    const content = page.readBox();
    if (!content || !/\p{L}/u.test(content.text)) return;
    const isEnter = page.sendsWithEnter();
    this.#parts.onSendKey(isEnter);
    if (!isEnter) return;

    stop(event);
    if (event.repeat || page.isBoxCovered()) return;
    if (!content.isWhole) {
      view.failed('Kutuda çevrilemeyen bir öğe var (etiket, özel emoji, tablo gibi). Olduğu gibi göndermek için Ctrl+Enter.');
      return;
    }
    void this.#translateAndSend(content.text);
  }

  #onKeyWhileLocked(event: KeyboardEvent, running: AbortController): void {
    if (event.key === 'Escape') {
      stop(event);
      if (!this.#isSending) running.abort();
    } else if (this.#isInBox(event) || (event.key === 'Enter' && this.#parts.page.isForBox(event.target))) {
      event.stopImmediatePropagation();
      // Shortcuts of the browser itself, such as F5, keep working.
      const isShortcut = event.key !== 'Enter' && (event.ctrlKey || event.metaKey || event.altKey || /^F\d+$/.test(event.key));
      if (!isShortcut) event.preventDefault();
    }
  }

  async #translateAndSend(original: string): Promise<void> {
    const { page, view } = this.#parts;
    const chat = page.openChat()?.view;
    if (chat === undefined) return;
    const running = new AbortController();
    this.#running = running;
    view.translating();
    const problem = await this.#run(original, chat, running.signal).catch(() => PROBLEMS.BAD_REQUEST);
    if (this.#running !== running) return; // Cancelled, and perhaps started again since.
    this.#running = null;
    if (problem === null) view.clear();
    else view.failed(problem);
  }

  /** Returns what went wrong, or null when the message was sent or the owner cancelled. */
  async #run(original: string, chat: string, cancelled: AbortSignal): Promise<string | null> {
    const { page } = this.#parts;
    const response = await this.#ask(original, cancelled);
    if (response === 'cancelled') return null;
    if (response === 'timeout') return PROBLEMS.TIMEOUT;
    if (response.type === 'error') return PROBLEMS[response.code];
    const translation = response.type === 'result' ? response.items[0]?.text : undefined;
    if (!translation) return PROBLEMS.BAD_OUTPUT;

    const isSameChat = () => page.openChat()?.view === chat;
    if (!isSameChat()) return 'Çeviri sürerken sohbet değişti. Yazınız önceki sohbette duruyor.';
    if (page.readBox()?.text !== original) return 'Çeviri sürerken yazı değişti.';

    this.#isSending = true;
    try {
      const saved = await page.saveBox();
      if (saved === null) return 'Yazı kutusu okunamadı.';
      const isReplaced = await page.replaceBox(translation);
      const result = isReplaced && isSameChat() ? await page.send() : 'failed';
      if (result === 'sent') return null;
      if (!isSameChat()) return 'Gönderirken sohbet değişti. Önceki sohbetin yazı kutusuna bakın.';
      // The Turkish text must not come back now: a yes in the dialog would send it.
      if (result === 'asking') return 'Telegram göndermeden önce onay istiyor. Kutuda çeviri duruyor.';
      const reason = isReplaced ? 'Telegram mesajı göndermedi.' : 'Çeviri yazı kutusuna yerleştirilemedi.';
      const isRestored = (await page.restoreBox(saved)) && page.readBox()?.text === original;
      return isRestored ? reason : `${reason} Göndermeden önce kutudaki yazıyı kontrol edin.`;
    } finally {
      this.#isSending = false;
    }
  }

  /** The answer of the translator, unless the owner cancels or time runs out before it. */
  #ask(text: string, cancelled: AbortSignal): Promise<HostResponse | 'cancelled' | 'timeout'> {
    const request = new AbortController();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        request.abort();
        resolve('timeout');
      }, this.#parts.answerLimitMs ?? ANSWER_LIMIT_MS);
      cancelled.addEventListener('abort', () => {
        clearTimeout(timer);
        request.abort();
        this.#running = null;
        this.#parts.view.clear();
        resolve('cancelled');
      });
      this.#parts.translate(text, request.signal).then(resolve, reject).finally(() => clearTimeout(timer));
    });
  }

  #isInBox(event: Event): boolean {
    return event.target instanceof Node && (this.#parts.page.messageBox()?.contains(event.target) ?? false);
  }

  #guardBox(event: Event): void {
    if (this.#running && !this.#parts.page.isOwnEvent(event) && this.#isInBox(event)) stop(event);
  }

  #guardButtons(event: Event): void {
    if (!this.#running || this.#parts.page.isOwnEvent(event)) return;
    if (event.target instanceof Node && this.#parts.page.composeArea()?.contains(event.target)) stop(event);
  }
}

function stop(event: Event): void {
  event.preventDefault();
  event.stopImmediatePropagation();
}
