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
 * - .MessageList names its chat in data-list-key, "<chat id>_<thread>_<type>". Its slide
 *   holds .messages-container, or .Loading until the messages are there.
 * - .message-list-item[data-message-id] is a message (class Message) or a service
 *   message (class ActionMessage). The marker .bottom-marker repeats the id.
 * - .content-inner is the inside of a bubble; .text-content in it holds the text, with
 *   the time in .MessageMeta at its end.
 * - An emoji is an <img> with the character in alt. A quoted message stands in
 *   .message-subheader, outside .text-content. An edited message has the class was-edited.
 * - The owner's messages have the class own. While one is being sent its id has a fraction.
 * - .Reactions can stand at the end of .text-content, before the time.
 * - In a group, .sender-group-container holds a run of messages of one sender and the
 *   sender's .Avatar[data-peer-id].
 * - The live page has no data-testid attributes, although the source has them.
 */
const CHAT = '.messages-layout';
const LOADING = ':scope > .Transition_slide > .Loading';
const MESSAGE = '.message-list-item';
const CONTENT = '.content-inner';
const TEXT = '.text-content';
const NOT_TEXT = '.MessageMeta, .Reactions';

export interface OpenChat {
  id: string;
}

export interface ChatMessage {
  author: 'partner' | 'owner';
  /** Null when the message has no text, for example a voice message. */
  text: string | null;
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

  /** The ids in the open chat, oldest first. Null while Telegram is still loading them. */
  messageIds(): string[] | null {
    const list = this.#list();
    if (!list || list.querySelector(LOADING)) return null;
    return [...list.querySelectorAll(`${MESSAGE}[data-message-id]`)].map((message) => message.getAttribute('data-message-id')!);
  }

  readMessage(id: string): ChatMessage | null {
    const message = this.#message(id);
    if (!message) return null;
    const text = message.querySelector(TEXT);
    return {
      author: message.classList.contains('own') ? 'owner' : 'partner',
      text: (text && textOf(text)) || null,
    };
  }

  /** The element inside the bubble that a translation can be appended to. */
  bubbleContent(id: string): Element | null {
    return this.#message(id)?.querySelector(CONTENT) ?? null;
  }

  /** Where a notice stands: in the open chat, or on the page when no chat is open. */
  noticePlace(): Element {
    return this.#chat() ?? this.#document.body;
  }

  #chat(): Element | null {
    return this.#document.querySelector(CHAT);
  }

  /** While Telegram changes chats, the list of the chat before can still be there. */
  #list(): Element | null {
    const id = this.openChat()?.id;
    return (id && this.#chat()!.querySelector(`.MessageList[data-list-key^="${id}_"]`)) || null;
  }

  #message(id: string): Element | null {
    return this.#list()?.querySelector(`${MESSAGE}[data-message-id=${JSON.stringify(id)}]`) ?? null;
  }
}

/** Text as the reader sees it: emoji can be images with the character in `alt`. */
function textOf(element: Element): string {
  const read = (node: Node): string => {
    if (node.nodeType === 3) return node.nodeValue ?? '';
    if (node.nodeType !== 1 || (node as Element).matches(NOT_TEXT)) return '';
    if (node.nodeName === 'IMG') return (node as Element).getAttribute('alt') ?? '';
    if (node.nodeName === 'BR') return '\n';
    return [...node.childNodes].map(read).join('');
  };
  return read(element).trim();
}
