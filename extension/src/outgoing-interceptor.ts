import type { ContextMessage, HostResponse } from '../../shared/protocol.ts';
import type { ComposeView } from './compose-view.ts';
import { hideMentions, MentionMask, shown, type BoxPart } from './mentions.ts';
import { PROBLEMS } from './message-view.ts';
import type { ContextLine, TelegramPage } from './page-adapter.ts';
import type { Language } from './settings.ts';

/** A little more than the native host's own limit, for a host that does not answer at all. */
const ANSWER_LIMIT_MS = 25_000;
const UNCLEAR = 'Mesajın gidip gitmediği anlaşılamadı. Yeniden göndermeden önce sohbete bakın.';
const MOVED = 'Çeviri sürerken sohbet değişti. Yazınız önceki sohbette duruyor.';

interface Parts {
  window: Window;
  /** True while something else, the contest answer, is putting text in the box and sending it. */
  isBoxTaken?: () => boolean;
  page: TelegramPage;
  view: ComposeView;
  /** The language of the open chat, or null when the chat is left alone. */
  language: () => Language | null;
  /** The earlier messages of the open chat, for the context of a request. */
  context: () => ContextLine[];
  translate: (text: string, language: Language, context: ContextMessage[], signal: AbortSignal) => Promise<HostResponse>;
  /** Told at each Enter whether Telegram is set to send with it. */
  onSendKey: (isEnter: boolean) => void;
  /** Told just before a translated message is sent; the answer takes it back when it did not go out. */
  onSending: (chatId: string, translation: string, original: string) => () => void;
  answerLimitMs?: number;
  /** Hears that a translation for sending did not come in time; the host does not know of it. */
  onTimeout?: () => void;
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
  /** The chat whose translation is awaited, and how to give it up. */
  #waitingIn: { chat: string; leave: () => void } | null = null;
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

  /** True while the box holds the owner's text that is being translated and sent. */
  get isBusy(): boolean {
    return this.#running !== null;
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
    // Enter would send the contest answer that is being put in the box, or mix the two.
    if (this.#parts.isBoxTaken?.() && event.key === 'Enter' && page.isForBox(event.target)) return stop(event);
    if (!page.isForBox(event.target)) return;
    view.clear();
    // Ctrl+Enter sends the text as it is; Telegram does that by itself. It would also send with Alt or the Windows key.
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing || (event.ctrlKey && !event.altKey)) return;
    const language = this.#parts.language();
    if (!language || page.isEnlarged() || page.hasOtherUse()) return;
    const content = page.readBox();
    if (!content || !/\p{L}/u.test(content.text)) return;
    if (page.isDialogOpen()) return this.#leaveToDialog(event, listsHadTheirTurn);
    if (!listsHadTheirTurn && this.#isInBox(event) && page.isSuggesting()) return;
    const isEnter = page.sendsWithEnter();
    this.#parts.onSendKey(isEnter);
    if (!isEnter) return;

    stop(event);
    if (event.repeat) return;
    if (page.isBoxCovered()) view.failed('Gönderilmedi. Yazı kutusunun üstü kapalıydı. Yeniden deneyin.');
    else if (page.isBotWriting()) view.failed('Gönderilmedi. Bot yanıtını yazıyor. Bitince yeniden deneyin.');
    else if (!content.isWhole) view.failed('Gönderilmedi. Kutuda çevrilemeyen bir öğe var (etiket, özel emoji, tablo gibi). Olduğu gibi göndermek için Ctrl+Enter.');
    else void this.#translateAndSend(content.parts, language);
  }

  /** Enter is meant for the dialog, but with some dialogs Telegram would send the box as well. */
  #leaveToDialog(event: KeyboardEvent, documentHadItsTurn: boolean): void {
    const isDialogs = this.#parts.page.dialogTakesEnter();
    if (this.#isInBox(event)) {
      if (documentHadItsTurn || !isDialogs) stop(event);
    } else if (!isDialogs) {
      event.stopImmediatePropagation(); // The browser still presses the button that has the focus.
    }
  }

  #onKeyWhileLocked(event: KeyboardEvent, running: AbortController): void {
    const { page } = this.#parts;
    if (event.key === 'Escape') {
      stop(event);
      if (!this.#isSending) running.abort();
    } else if (event.key === 'Enter' && page.isForBox(event.target)) {
      if (page.isDialogOpen() && !this.#isInBox(event)) event.stopImmediatePropagation();
      else stop(event);
    } else if (this.#isInBox(event)) {
      event.stopImmediatePropagation();
      // Shortcuts of the browser itself, such as F5, keep working.
      if (!event.ctrlKey && !event.metaKey && !event.altKey && !/^F\d+$/.test(event.key)) event.preventDefault();
    }
  }

  /** To be called after changes of the page. Gives up a translation whose chat is no longer open. */
  checkChat(): void {
    if (!this.#isSending && this.#waitingIn !== null && this.#parts.page.openChat()?.view !== this.#waitingIn.chat) this.#waitingIn.leave();
  }

  async #translateAndSend(original: BoxPart[], language: Language): Promise<void> {
    const { page, view } = this.#parts;
    const open = page.openChat();
    if (!open) return;
    const chat = open.view;
    const running = new AbortController();
    this.#running = running;
    view.translating();
    const problem = await this.#run(original, language, chat, running.signal, open.id).catch(() => PROBLEMS.BAD_REQUEST);
    if (this.#running !== running) return; // Cancelled, and perhaps started again since.
    this.#running = null;
    if (problem === null) view.clear();
    else view.failed(problem === UNCLEAR ? problem : `Gönderilmedi. ${problem}`);
  }

  /** Returns what went wrong, or null when the message was sent or the owner cancelled. */
  async #run(parts: BoxPart[], language: Language, chat: string, cancelled: AbortSignal, chatId: string): Promise<string | null> {
    const { page } = this.#parts;
    const original = shown(parts);
    // The translator learns no one's name or id: mentions in the box become "@member1" and so on,
    // and so do user names typed as text and mentions in the context.
    const { text, restore } = hideMentions(parts);
    const mask = new MentionMask(parts.filter((part) => typeof part !== 'string').length);
    const masked = mask.hide(text, []);
    const context = this.#parts.context().map(({ mentions, ...line }) => ({ ...line, text: mask.hide(line.text, mentions) }));
    const response = await this.#ask(masked, language, context, chat, cancelled);
    if (response === 'cancelled') return null;
    if (response === 'moved') return MOVED;
    if (response === 'timeout') {
      this.#parts.onTimeout?.();
      return PROBLEMS.TIMEOUT;
    }
    if (response.type === 'error') return PROBLEMS[response.code];
    const answer = response.type === 'result' ? response.items[0]?.text : undefined;
    if (!answer) return PROBLEMS.BAD_OUTPUT;
    const translation = restore(mask.show(answer));
    if (!translation) return 'Çeviride bir etiket kayboldu ya da iki kez geçti. Yeniden deneyin.';

    const isHere = () => page.openChat()?.view === chat;
    if (!isHere()) return MOVED;
    if (page.readBox()?.text !== original) return 'Çeviri sürerken yazı değişti.';

    this.#isSending = true;
    try {
      const saved = await page.saveBox();
      if (!isHere()) return MOVED;
      if (saved === null || page.readBox()?.text !== original) return 'Yazı kutusu okunamadı.';
      // Who each mention is, in the order of the Turkish text, from the box's own copy.
      const mentions = parts.filter((part) => typeof part !== 'string');
      const links = page.mentionsIn(saved);
      if (links.length !== mentions.length) return 'Kutudaki etiketler okunamadı.';
      mentions.forEach((mention, index) => { mention.link = links[index]; });
      const replaced = await page.replaceBox(translation, isHere);
      if (replaced === 'untouched') return isHere() ? 'Çeviri sürerken yazı değişti.' : MOVED;
      // Expected before the button is pressed, since Telegram may give the message its id at once.
      const takeBack = replaced === 'replaced' ? this.#parts.onSending(chatId, shown(translation), original) : () => {};
      const result = replaced === 'replaced' ? await page.send(shown(translation), isHere) : 'failed';
      if (result === 'sent') return null;
      if (result !== 'unclear') takeBack();
      if (!isHere()) return `Gönderirken sohbet değişti. Önceki sohbete bakın. Türkçe yazınız: “${original}”`;
      // The Turkish text must not come back in these two cases: a yes would send it, or the owner would send twice.
      if (result === 'asking') return 'Telegram göndermeden önce onay istiyor. Kutuda çeviri duruyor.';
      if (result === 'unclear') return UNCLEAR;
      const reason = replaced === 'replaced' ? 'Telegram mesajı göndermedi.' : 'Çeviri yazı kutusuna yerleştirilemedi.';
      const mentionNames = (list: BoxPart[]) => JSON.stringify(list.filter((part) => typeof part !== 'string').map(({ name }) => name));
      const back = (await page.restoreBox(saved, isHere)) ? page.readBox() : null;
      // Back means back with its mentions, which a plain name would not be.
      const isRestored = back?.text === original && mentionNames(back.parts) === mentionNames(parts);
      return isRestored ? reason : `${reason} Göndermeden önce kutuyu kontrol edin. Türkçe yazınız: “${original}”`;
    } finally {
      this.#isSending = false;
    }
  }

  /** The answer of the translator, unless the owner cancels, opens another chat or time runs out before it. */
  #ask(text: string, language: Language, context: ContextMessage[], chat: string, cancelled: AbortSignal): Promise<HostResponse | 'cancelled' | 'moved' | 'timeout'> {
    const request = new AbortController();
    const answer = new Promise<HostResponse | 'cancelled' | 'moved' | 'timeout'>((resolve, reject) => {
      this.#waitingIn = {
        chat,
        leave: () => {
          request.abort();
          resolve('moved');
        },
      };
      const timer = setTimeout(() => {
        request.abort();
        resolve('timeout');
      }, this.#parts.answerLimitMs ?? ANSWER_LIMIT_MS);
      const waiting = this.#waitingIn;
      cancelled.addEventListener('abort', () => {
        clearTimeout(timer);
        if (this.#waitingIn === waiting) this.#waitingIn = null;
        request.abort();
        this.#running = null;
        this.#parts.view.clear();
        resolve('cancelled');
      });
      this.#parts.translate(text, language, context, request.signal).then(resolve, reject).finally(() => clearTimeout(timer));
    });
    const waiting = this.#waitingIn;
    return answer.finally(() => {
      if (this.#waitingIn === waiting) this.#waitingIn = null;
    });
  }

  #isInBox(event: Event): boolean {
    return event.target instanceof Node && (this.#parts.page.messageBox()?.contains(event.target) ?? false);
  }

  #guardBox(event: Event): void {
    const isLocked = this.#running !== null || (this.#parts.isBoxTaken?.() ?? false);
    if (isLocked && !this.#parts.page.isOwnEvent(event) && this.#isInBox(event)) stop(event);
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
