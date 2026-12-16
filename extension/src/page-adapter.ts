/**
 * The only module that knows the structure of the page of Telegram Web A (ADR-0004).
 *
 * Recorded from the live page on 2026-12-16 (system design, Q1):
 * - The part of the address after "#" names the open chat: its number, with
 *   "_<thread>" or "_<view>" behind it in a topic or a special view. Writing to the
 *   address does not open a chat; Telegram clears it again.
 * - .messages-layout is the open chat. It is absent when no chat is open.
 * - .MiddleHeader floats over the messages. .MiddleHeaderPanesIsland under it holds
 *   the pinned message and similar panes, and has no height when there are none.
 * - The live page has no data-testid attributes, although the source has them.
 */
const CHAT = '.messages-layout';

export interface OpenChat {
  id: string;
}

export class TelegramPage {
  readonly #document: Document;

  constructor(document: Document) {
    this.#document = document;
  }

  openChat(): OpenChat | null {
    const id = /^#(-?\d+)(?:_|$)/.exec(this.#document.location.hash)?.[1];
    return id && this.#chat() ? { id } : null;
  }

  /** Where a notice stands: in the open chat, or on the page when no chat is open. */
  noticePlace(): Element {
    return this.#chat() ?? this.#document.body;
  }

  #chat(): Element | null {
    return this.#document.querySelector(CHAT);
  }
}
