/**
 * The only module that knows the structure of the page of Telegram Web A (ADR-0004).
 *
 * Recorded from the live page on 2026-12-16 (system design, Q1):
 * - The part of the address after "#" names the open chat: its number, with
 *   "_<thread>" or "_<view>" behind it in a topic or a special view. Writing to the
 *   address does not open a chat; Telegram clears it again.
 * - .messages-layout is the open chat. It is absent when no chat is open.
 * - .MiddleHeader floats over the messages. Its .ChatInfo h3 holds the title, and its
 *   .header-tools the round buttons (40 px, transparent until hovered).
 *   .MiddleHeaderPanesIsland under it holds the pinned message and similar panes, and has
 *   no height when there are none.
 * - .MessageList names its chat in data-list-key, "<chat id>_<thread>_<type>", with the
 *   thread -1 outside of topics. Its slide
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
 * - While the owner replies, the .Composer holds .ComposerEmbeddedMessage.open with an
 *   .icon-reply, and .icon-quote as well for a reply with a quote. Its .embedded-text-wrapper
 *   shows the replied text cut to about 256 characters with "…", or only the quoted part.
 *   Neither it nor the replied message carries a mark that links the two, except the text.
 * - #editable-message-text is the message box, a ProseMirror editor. A line is a <p>;
 *   Shift+Enter makes a <br>. An empty line holds br.ProseMirror-trailingBreak, and after an
 *   emoji at the end of a line there is an img.ProseMirror-separator as well. Typing
 *   "1. " or "- " makes a real list, and **x** real bold text.
 * - A paste of text/plain is read as Markdown, one of text/html is not, except for marks
 *   inside a line such as **x**. A paste over a selection replaces lines but not a list;
 *   Backspace over the selection empties the box in every case. The editor learns of a
 *   selection with the selectionchange event. Its own copy, pasted back, restores the box
 *   with all formatting.
 * - button.main-button has the state as a class: send, record (empty box), edit, schedule.
 *   Its label ends with the key that sends, "(Enter)" or "(Ctrl+Enter)".
 * - .rich-editor-tooltips-host.is-suggestion holds a .composer-tooltip with entries while a
 *   list is open in which Enter picks one. The class alone does not mean that: it also stays
 *   after an emoji was typed, and then Enter sends. The picked or typed word is wrapped in a
 *   span[data-decoration-id]. .composer-wrapper has rich-input-expanded while the box is
 *   enlarged.
 * - A mention in the box is a span with a [contenteditable=false] avatar and the name in
 *   [data-node-view-content]; its copy is <a href="tg://user?id=…">. A pasted link of that
 *   kind becomes a mention only for a member Telegram has loaded. A label "@name" is a user name.
 * - From the source: body has has-open-dialog while a dialog is open. Dialogs of the older
 *   kind (.Modal) take Enter on the document. Those of the newer kind, such as "Open link?",
 *   do not, and then Telegram sends the box although the dialog has the focus.
 * - From the source: Telegram sends the box on Enter also when the focus is outside of it,
 *   unless it is in another field. Only Shift and composition keep Enter from sending.
 * - The message box is the same element in every chat.
 * - The live page has no data-testid attributes, although the source has them.
 */
import type { ContextMessage } from '../../shared/protocol.ts';
import { shown, type BoxPart, type Mention } from './mentions.ts';

const CHAT = '.messages-layout';
const HEADER_TITLE = '.MiddleHeader .ChatInfo h3';
const HEADER_TOOLS = '.MiddleHeader .header-tools';
const CONTENT_OF_LIST = ':scope > .Transition_slide > *';
const LOADING = ':scope > .Transition_slide > .Loading';
const MESSAGE = '.message-list-item';
const CONTENT = '.content-inner';
const TEXT = '.text-content';
const NOT_TEXT = '.MessageMeta, .Reactions';
/** Text that the sender hid until the reader asks. */
const SPOILER = '[data-entity-type="MessageEntitySpoiler"]';
const SENDER_GROUP = '.sender-group-container';
const MESSAGE_TIME = '.MessageMeta .message-time';
/** Telegram's marks on a mention in a message: by user name, and of a member without one. */
const MENTION_IN_MESSAGE = '[data-entity-type="MessageEntityMention"], [data-entity-type="MessageEntityMentionName"]';
const SENDER = '.Avatar[data-peer-id]';
/** A very long message adds cost to every request and little to the understanding. */
const CONTEXT_TEXT_LIMIT = 600;
const COMPOSER = '.Composer';
const BOX = '#editable-message-text';
const SEND_BUTTON = 'button.main-button';
const SUGGESTIONS = '.rich-editor-tooltips-host.is-suggestion .composer-tooltip > *';
const ENLARGED = '.rich-input-expanded';
const COMPOSER_VISIBLE = '.composer-wrapper';
const DIALOG_OPEN = 'has-open-dialog';
const OLDER_DIALOG = '.Modal:not(.not-open)';
/** What the editor adds for its own use; not part of the content. */
/** The name inside a mention in the message box; the node also holds the member's avatar. */
const MENTION_NAME = '[data-node-view-content]';
const MENTION_LINK = 'a[href^="tg://user?id="]';
/** The panel over the box while the owner replies, and what it holds. */
const REPLY_PANEL = '.ComposerEmbeddedMessage.open';
const REPLY_ICON = '.embedded-left-icon .icon-reply';
const QUOTE_ICON = '.embedded-left-icon .icon-quote';
const REPLY_TEXT = '.embedded-text-wrapper';
const EDITOR_HELPERS ='.ProseMirror-trailingBreak, .ProseMirror-separator';
const NO_COMPOSER = '.middle-column-footer.no-composer';
/** A chat that Telegram keeps in the page while another one is on screen. */
const HIDDEN_COPY = '.Transition_slide-inactive';
/**
 * The bubble of a message that has text, as Telegram marks it. Polls, places and fact checks
 * carry the mark without the text element, and a photo's caption is not needed to judge.
 */
const TEXT_BUBBLE = '.message-content.text:not(.poll):not(.media):not(.has-fact-check)';
/** A chat, or a topic of it; other views such as pinned or scheduled messages have lists of their own. */
const PLAIN_VIEW = /^#-?\d+(?:_-?\d+)?$/;
/** Parts without which a translated message cannot be put in the box and sent. */
const PARTS_FOR_SENDING = new Set(['açık sohbet', 'sohbet adresi', 'mesaj kutusu', 'gönder düğmesi']);

/** True for a missing part without which Enter cannot translate and send safely. */
export function isNeededForSending(part: string): boolean {
  return PARTS_FOR_SENDING.has(part);
}
const OTHER_FIELD = 'input, textarea, select, [contenteditable="true"]';

const SELECTION_LIMIT_MS = 200;
const REPLACE_LIMIT_MS = 800;
const BUTTON_LIMIT_MS = 500;
const SEND_LIMIT_MS = 2000;
const EMPTY_LIMIT_MS = 5000;

export interface OpenChat {
  id: string;
  /** What is open of the chat: all of it, a topic, or a special view such as the pinned messages. */
  view: string;
  /** The name in the header, kept with the chat's language for the owner's sake. */
  title: string;
}

export interface ChatMessage {
  author: 'partner' | 'owner';
  /** Null when the message has no text, for example a voice message. */
  text: string | null;
  /** The names of the people mentioned in the text, which the translator must not learn. */
  mentions: string[];
}

/** A message for the context of a request, with its mentions still to be hidden. */
export type ContextLine = ContextMessage & { mentions: string[] };

export interface BoxContent {
  text: string;
  /** False when the box holds something the text leaves out, such as a table. */
  isWhole: boolean;
  /** The text with the mentions as parts of their own. */
  parts: BoxPart[];
}

export class TelegramPage {
  readonly #document: Document;
  readonly #ownEvents = new WeakSet<Event>();

  constructor(document: Document) {
    this.#document = document;
  }

  /** The id of the chat named by the address, read without the page, so that it is known when the page changed. */
  addressChatId(): string | null {
    return /^#(-?\d+)(?:_.*)?$/.exec(this.#document.location.hash)?.[1] ?? null;
  }

  openChat(): OpenChat | null {
    const [, view, id] = /^#((-?\d+)(?:_.*)?)$/.exec(this.#document.location.hash) ?? [];
    const chat = this.#chat();
    if (!view || !id || !chat) return null;
    return { id, view, title: onScreen(chat, HEADER_TITLE)?.textContent?.trim() ?? '' };
  }

  /** The ids in the open view, oldest first. Null while Telegram is still loading them. */
  messageIds(): string[] | null {
    const list = this.#list();
    if (!list?.querySelector(CONTENT_OF_LIST) || list.querySelector(LOADING)) return null;
    return [...list.querySelectorAll(`${MESSAGE}[data-message-id]`)].map((message) => message.getAttribute('data-message-id')!);
  }

  readMessage(id: string): ChatMessage | null {
    const message = this.#message(id);
    if (!message) return null;
    const text = message.querySelector(TEXT);
    return {
      author: message.classList.contains('own') ? 'owner' : 'partner',
      text: (text && textOf(text)) || null,
      // Read like the text, emoji included, so that each name is found in it.
      mentions: text ? [...text.querySelectorAll(MENTION_IN_MESSAGE)].map(textOf).filter(Boolean) : [],
    };
  }

  /**
   * The last messages with text before the given one, or before the end of the chat, oldest
   * first. Several partners are told apart by number, so that no name or id is passed on.
   */
  contextBefore(id: string | null, size: number, repliedTo: string | null = null): ContextLine[] {
    const ids = this.messageIds() ?? [];
    const picked: string[] = [];
    for (let i = (id === null ? ids.length : ids.indexOf(id)) - 1; i >= 0 && picked.length < size; i--) {
      if (this.readMessage(ids[i]!)?.text) picked.unshift(ids[i]!);
    }
    // The message replied to says what the item answers, so it comes along even when it is
    // older than the last messages; it is then the oldest of them.
    if (size > 0 && repliedTo !== null && !picked.includes(repliedTo) && this.readMessage(repliedTo)?.text) picked.unshift(repliedTo);
    const context: ContextLine[] = [];
    const senders: (string | null)[] = [];
    for (const messageId of picked) {
      const message = this.readMessage(messageId)!;
      const text = message.text!.length > CONTEXT_TEXT_LIMIT ? `${message.text!.slice(0, CONTEXT_TEXT_LIMIT)}…` : message.text!;
      context.push({ from: message.author, ...(messageId === repliedTo ? { repliedTo: true as const } : {}), text, mentions: message.mentions });
      senders.push(message.author === 'partner' ? this.senderOf(messageId) : null);
    }
    const partners = [...new Set(senders.filter((sender) => sender !== null))];
    if (partners.length < 2) return context;
    return context.map((message, index) => {
      const sender = senders[index];
      return sender ? { ...message, speaker: partners.indexOf(sender) + 1 } : message;
    });
  }

  /**
   * The message in the open list that the box replies to, or null. Telegram links the two
   * only by the text, so the newest message whose text the panel shows is taken: the same
   * text, its start when the panel cut it, or any part of it for a quote.
   */
  repliedMessageId(): string | null {
    const panel = this.composeArea()?.querySelector(REPLY_PANEL);
    const shown = panel?.querySelector(REPLY_TEXT);
    if (!panel?.querySelector(REPLY_ICON) || !shown) return null;
    let wanted = flat(textOf(shown));
    const isCut = wanted.endsWith('…');
    if (isCut) wanted = wanted.slice(0, -1).trimEnd();
    if (wanted === '') return null;
    const isQuote = Boolean(panel.querySelector(QUOTE_ICON));
    const matches = (text: string) => (isQuote ? text.includes(wanted) : isCut ? text.startsWith(wanted) : text === wanted);
    const ids = this.messageIds() ?? [];
    for (let i = ids.length - 1; i >= 0; i--) {
      const text = this.readMessage(ids[i]!)?.text;
      if (text && matches(flat(text))) return ids[i]!;
    }
    return null;
  }

  /** The time on the bubble as Telegram shows it, such as "18:08". */
  messageTime(id: string): string | null {
    return this.#message(id)?.querySelector(MESSAGE_TIME)?.textContent?.trim() ?? null;
  }

  /** True when the sender hid part of the text, which a translation must not show at once. */
  hasHiddenText(id: string): boolean {
    return Boolean(this.#message(id)?.querySelector(`${TEXT} ${SPOILER}`));
  }

  /** The element inside the bubble that a translation can be appended to. */
  bubbleContent(id: string): Element | null {
    return this.#message(id)?.querySelector(CONTENT) ?? null;
  }

  /** Where the language control stands: before the buttons of the chat header. */
  languageControlPlace(): Element | null {
    const chat = this.#chat();
    return chat ? onScreen(chat, HEADER_TOOLS) : null;
  }

  messageBox(): HTMLElement | null {
    const chat = this.#chat();
    return chat ? onScreen<HTMLElement>(chat, BOX) : null;
  }

  /** The area with the message box and its buttons. */
  composeArea(): HTMLElement | null {
    return this.messageBox()?.closest<HTMLElement>(COMPOSER) ?? null;
  }

  /** True when Telegram would take a key pressed there as meant for the message box. */
  isForBox(target: EventTarget | null): boolean {
    const box = this.messageBox();
    if (!box || !(target instanceof Node)) return false;
    return box.contains(target) || !(target instanceof Element && target.closest(OTHER_FIELD));
  }

  /** True while something else lies over the message box, such as a photo in full size. */
  isBoxCovered(): boolean {
    const area = this.composeArea();
    if (!area || !this.#document.elementFromPoint) return false;
    // The box itself can be taller than the part of it that is shown.
    const { x, y, width, height } = (area.querySelector(COMPOSER_VISIBLE) ?? area).getBoundingClientRect();
    const top = this.#document.elementFromPoint(x + width / 2, y + height / 2);
    return top !== null && !area.contains(top);
  }

  isDialogOpen(): boolean {
    return this.#document.body.classList.contains(DIALOG_OPEN);
  }

  /** True when the open dialog handles Enter itself, on the document. */
  dialogTakesEnter(): boolean {
    return this.#document.querySelector(OLDER_DIALOG) !== null;
  }

  /** True while a list of names, emoji or commands is open and Enter picks from it. */
  isSuggesting(): boolean {
    return Boolean(this.composeArea()?.querySelector(SUGGESTIONS));
  }

  /** In the enlarged box Enter makes a new line. */
  isEnlarged(): boolean {
    return Boolean(this.composeArea()?.querySelector(ENLARGED));
  }

  /** True while Enter saves an edit, schedules or forwards. In any state not known here it sends. */
  hasOtherUse(): boolean {
    return /(^|\s)(edit|schedule|forward)(\s|$)/.test(this.#sendButton()?.className ?? '');
  }

  /** True while the answer of a bot is being written; the button then stops it. */
  isBotWriting(): boolean {
    return this.#sendButton()?.classList.contains('stop') ?? false;
  }

  /** False when Telegram is set to send with Ctrl+Enter. Only known while there is something to send. */
  sendsWithEnter(): boolean {
    return !/\([^()]*\+[^()]*\)\s*$/.test(this.#sendButton()?.getAttribute('aria-label') ?? '');
  }

  readBox(): BoxContent | null {
    const box = this.messageBox();
    return box && contentOf(box);
  }

  /** The content with its formatting, for restoreBox. Null when the editor gives none. */
  async saveBox(): Promise<string | null> {
    const box = this.messageBox();
    if (!box) return null;
    box.focus(); // The editor copies nothing without the focus.
    await selectAll(box);
    const data = new DataTransfer();
    this.#dispatch(box, new ClipboardEvent('copy', { clipboardData: data, bubbles: true, cancelable: true }));
    return data.getData('text/html') || null;
  }

  /** Puts back what saveBox returned. `isHere` tells whether the chat is still the same. */
  async restoreBox(saved: string, isHere: () => boolean): Promise<boolean> {
    const box = this.messageBox();
    if (!box || (await this.#fill(box, saved, isHere)) !== 'filled') return false;
    return until(() => this.messageBox() === box && !isEmpty(box), REPLACE_LIMIT_MS);
  }

  /**
   * Replaces the whole content. `failed` means that the box was changed but does not hold
   * exactly the text, `untouched` that the chat or the text changed first.
   */
  async replaceBox(content: string | BoxPart[], isHere: () => boolean): Promise<'replaced' | 'untouched' | 'failed'> {
    const box = this.messageBox();
    if (!box) return 'untouched';
    const wanted = evenOutParts(typeof content === 'string' ? [content] : content);
    const names = (list: BoxPart[], asText: (mention: Mention) => boolean) =>
      JSON.stringify(list.filter((part): part is Mention => typeof part !== 'string' && !asText(part)).map(({ name }) => name));
    const attempt = async (asText: (mention: Mention) => boolean) => {
      const filled = await this.#fill(box, asHtml(wanted, asText), isHere);
      if (filled !== 'filled') return filled;
      const isReplaced = () => {
        const now = contentOf(box);
        return now.text === shown(wanted) && names(now.parts, asText) === names(wanted, asText) && [...box.children].every((line) => line.nodeName === 'P');
      };
      return (await until(() => this.messageBox() === box && isReplaced(), REPLACE_LIMIT_MS)) ? 'replaced' : 'failed';
    };
    // Every mention goes in as the member it was, by id. Telegram's editor takes that only for a
    // member it knows in full; a mention by user name then goes back as "@name" text, which
    // Telegram turns into a mention when it sends. A label that cannot be a user name never does.
    const first = await attempt(() => false);
    const hasUserName = wanted.some((part) => typeof part !== 'string' && isUserName(part.name));
    return first === 'failed' && hasUserName && isHere() ? attempt((mention) => isUserName(mention.name)) : first;
  }

  /** Empties the box. False when it could not be emptied, or the chat changed first. */
  async clearBox(isHere: () => boolean): Promise<boolean> {
    const box = this.messageBox();
    if (!box) return false;
    const emptied = await this.#empty(box, isHere);
    return emptied === 'empty';
  }

  /** The links of the mentions in a saved box, in order. */
  mentionsIn(saved: string): string[] {
    const copy = this.#document.createElement('template');
    copy.innerHTML = saved;
    return [...copy.content.querySelectorAll(MENTION_LINK)].map((link) => link.getAttribute('href')!);
  }

  /**
   * Presses Telegram's send button when the box holds the text. `asking` means that Telegram
   * wants a confirmation first, `unclear` that the message may have gone out.
   */
  async send(text: string, isHere: () => boolean): Promise<'sent' | 'asking' | 'unclear' | 'failed'> {
    const box = this.messageBox();
    const isReady = () => this.#sendButton()?.classList.contains('send') ?? false;
    await until(isReady, BUTTON_LIMIT_MS); // It follows the new text a moment later.
    if (!box || this.messageBox() !== box || !isReady() || this.isDialogOpen()) return 'failed';
    if (!isHere() || contentOf(box).text !== evenOut(text)) return 'failed';

    const before = new Set(this.#ownIds());
    this.#dispatch(this.#sendButton()!, new MouseEvent('click', { bubbles: true, cancelable: true }));
    // Telegram shows the message first and empties the box after that, at times much later.
    const isOut = () => isEmpty(box) || this.#ownIds().some((id) => !before.has(id));
    await until(() => isOut() || this.isDialogOpen(), SEND_LIMIT_MS);
    if (isOut()) {
      await until(() => isEmpty(box), EMPTY_LIMIT_MS);
      return 'sent';
    }
    if (this.isDialogOpen()) return 'asking';
    return this.#document.hidden ? 'unclear' : 'failed'; // A hidden page is drawn late.
  }

  /** True for an event that this class made to work the message box. */
  isOwnEvent(event: Event): boolean {
    return this.#ownEvents.has(event);
  }

  /**
   * The parts of the open chat that this module cannot find, in the owner's words (system
   * design, "Page self-check"). A chat that is loading or empty, and a channel in which the
   * owner cannot write, are in order.
   */
  missingParts(): string[] {
    const { hash } = this.#document.location;
    if (!this.addressChatId()) {
      // An address that no longer names a chat by its number, while a chat is on screen.
      return hash.length > 1 && this.#document.querySelector(BOX) ? ['sohbet adresi'] : [];
    }
    if (!PLAIN_VIEW.test(hash)) return [];
    const chat = this.#chat();
    if (!chat) return ['açık sohbet'];
    const missing: string[] = [];
    if (!onScreen(chat, HEADER_TITLE) || !onScreen(chat, HEADER_TOOLS)) missing.push('sohbet başlığı');

    if (!onScreen(chat, NO_COMPOSER)) {
      if (!this.messageBox()) missing.push('mesaj kutusu');
      else if (!this.#sendButton()) missing.push('gönder düğmesi');
    }

    const list = this.#list();
    if (!list) return [...missing, 'mesaj listesi'];
    const content = list.querySelector(':scope > .Transition_slide > .messages-container');
    if (!content) return missing; // Loading, or a chat without messages.
    // A chat may hold few messages, so a verdict on them needs enough of them.
    const rows = content.querySelectorAll(':scope > * > *:not(.sticky-date)');
    const messages = [...list.querySelectorAll(`${MESSAGE}[data-message-id]`)];
    if (rows.length >= 3 && messages.length === 0) return [...missing, 'mesajlar'];
    const bubbles = messages.filter((message) => message.classList.contains('Message'));
    // Ten, so that a run of photos or stickers without text raises no alarm.
    if (bubbles.length >= 10 && !bubbles.some((message) => message.querySelector(CONTENT))) missing.push('mesajların içeriği');
    else {
      // Only bubbles that Telegram itself marks as holding text are expected to show it.
      const withText = bubbles.filter((message) => message.querySelector(TEXT_BUBBLE));
      if (withText.length >= 3 && !withText.some((message) => message.querySelector(TEXT))) missing.push('mesajların metni');
    }
    return missing;
  }

  /** Where a notice stands: in the open chat, or on the page when no chat is open. */
  noticePlace(): Element {
    return this.#chat() ?? this.#document.body;
  }

  #chat(): Element | null {
    return this.#document.querySelector(CHAT);
  }

  #sendButton(): HTMLElement | null {
    return this.composeArea()?.querySelector<HTMLElement>(SEND_BUTTON) ?? null;
  }

  #ownIds(): string[] {
    return [...(this.#list()?.querySelectorAll(`${MESSAGE}.own[data-message-id]`) ?? [])].map((message) => message.getAttribute('data-message-id')!);
  }

  #dispatch(target: Element, event: Event): void {
    this.#ownEvents.add(event);
    target.dispatchEvent(event);
  }

  #paste(box: Element, html: string): void {
    const data = new DataTransfer();
    data.setData('text/html', html);
    this.#dispatch(box, new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }

  /**
   * Empties the box and pastes. Other chats use the same element, so after each wait it
   * must still be the same chat with the same text.
   */
  async #fill(box: HTMLElement, html: string, isHere: () => boolean): Promise<'filled' | 'untouched' | 'failed'> {
    const emptied = await this.#empty(box, isHere);
    if (emptied !== 'empty') return emptied;
    this.#paste(box, html);
    return 'filled';
  }

  async #empty(box: HTMLElement, isHere: () => boolean): Promise<'empty' | 'untouched' | 'failed'> {
    for (let attempt = 0; attempt < 5 && !isEmpty(box); attempt++) {
      const { text } = contentOf(box);
      box.focus();
      await selectAll(box);
      if (this.messageBox() !== box || !isHere() || contentOf(box).text !== text) return attempt === 0 ? 'untouched' : 'failed';
      this.#dispatch(box, new KeyboardEvent('keydown', { key: 'Backspace', code: 'Backspace', keyCode: 8, bubbles: true, cancelable: true }));
    }
    return isEmpty(box) ? 'empty' : 'failed';
  }

  /**
   * The list that belongs to the address; while Telegram changes chats, the one before can
   * still be there. Null in the views of pinned and scheduled messages, which have another type.
   */
  #list(): Element | null {
    const [, chat, thread = '-1'] = /^(-?\d+)(?:_(-?\d+))?$/.exec(this.openChat()?.view ?? '') ?? [];
    return (chat && this.#chat()!.querySelector(`.MessageList[data-list-key="${chat}_${thread}_thread"]`)) || null;
  }

  /** In a group, the run of messages of one sender carries the sender's avatar. */
  senderOf(id: string): string | null {
    return this.#message(id)?.closest(SENDER_GROUP)?.querySelector(SENDER)?.getAttribute('data-peer-id') ?? null;
  }

  #message(id: string): Element | null {
    return this.#list()?.querySelector(`${MESSAGE}[data-message-id=${JSON.stringify(id)}]`) ?? null;
  }
}

/** Text as the reader sees it: emoji can be images with the character in `alt`. */
/**
 * The first match that belongs to the chat on screen. After the owner moves between chats,
 * Telegram keeps the chat before as a hidden copy with its own header, box and send button,
 * in a slide marked inactive, and that copy can come first in the page.
 */
function onScreen<T extends Element = Element>(root: ParentNode, selector: string): T | null {
  return [...root.querySelectorAll<T>(selector)].find((element) => !element.closest(HIDDEN_COPY)) ?? null;
}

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

/** Text with every run of white space as one space: the reply panel joins lines differently. */
function flat(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** Elements inside a line that only format it. */
const FORMATTING = new Set(['A', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'DEL', 'CODE', 'SUB', 'SUP', 'MARK', 'TG-SPOILER']);

/** The box as text and mentions; a list keeps its numbers or dashes. */
function contentOf(box: Element): BoxContent {
  let isWhole = true;

  const inline = (node: Node): BoxPart[] => {
    if (node.nodeType === 3) return [node.nodeValue ?? ''];
    if (node.nodeType !== 1) return [];
    const element = node as Element;
    if (element.matches(EDITOR_HELPERS)) return [];
    if (element.nodeName === 'BR') return ['\n'];
    const alt = element.nodeName === 'IMG' && element.getAttribute('alt');
    if (alt) return [alt];
    const name = element.querySelector(`:scope > ${MENTION_NAME}`);
    if (name && element.querySelector(':scope > [contenteditable="false"]')) return [{ name: name.textContent ?? '' }];
    if (!FORMATTING.has(element.nodeName) && !element.hasAttribute('data-decoration-id')) isWhole = false;
    return [...element.childNodes].flatMap(inline);
  };

  const lines = (block: Element): BoxPart[][] => {
    if (block.hasAttribute('hidden') || block.getAttribute('contenteditable') === 'false') return [];
    const children = [...block.children];
    if (/^(P|PRE|H[1-6])$/.test(block.nodeName)) return [[...block.childNodes].flatMap(inline)];
    if (/^(OL|UL)$/.test(block.nodeName)) {
      const start = Number(block.getAttribute('start') ?? 1);
      return children.flatMap((item, index) => {
        const [first = [], ...rest] = lines(item);
        return [[(block.nodeName === 'OL' ? `${start + index}. ` : '- '), ...first], ...rest];
      });
    }
    if (!/^(LI|DIV|BLOCKQUOTE)$/.test(block.nodeName)) isWhole = false;
    return children.flatMap(lines);
  };

  const blocks = [...box.children];
  if (blocks.some((block) => block.getAttribute('contenteditable') === 'false')) isWhole = false;
  const parts = evenOutParts(blocks.flatMap(lines).flatMap((line, index) => (index === 0 ? line : ['\n', ...line])));
  return { text: shown(parts), isWhole, parts };
}

/** Joins neighbouring text and trims the whole, as evenOut does for plain text. */
function evenOutParts(parts: BoxPart[]): BoxPart[] {
  const joined: BoxPart[] = [];
  for (const part of parts) {
    const previous = joined.at(-1);
    if (typeof part === 'string' && typeof previous === 'string') joined[joined.length - 1] = previous + part;
    else joined.push(typeof part === 'string' ? part : { ...part });
  }
  const evened = joined.map((part) => (typeof part === 'string' ? part.replace(/\r\n?/g, '\n').replace(/[\t\u00a0]/g, ' ') : part));
  if (typeof evened[0] === 'string') evened[0] = evened[0].trimStart();
  if (typeof evened.at(-1) === 'string') evened[evened.length - 1] = (evened.at(-1) as string).trimEnd();
  return evened.filter((part) => part !== '');
}

function isEmpty(box: Element): boolean {
  const { text, isWhole } = contentOf(box);
  return text === '' && isWhole && box.children.length <= 1 && box.firstElementChild?.nodeName === 'P';
}

function evenOut(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/[\t\u00a0]/g, ' ').trim();
}

/** True for "@name" where name has the form of a Telegram user name, which a display name may only imitate. */
function isUserName(label: string): boolean {
  return /^@[A-Za-z](?:[A-Za-z0-9_]{3,30})[A-Za-z0-9]$/.test(label);
}

/** One paragraph per line, mentions as Telegram's links. Spaces that HTML would drop are made ones that it keeps. */
function asHtml(parts: BoxPart[], asText: (mention: Mention) => boolean = () => false): string {
  const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const keepSpaces = (text: string) => text.replace(/^ | (?= )| $/g, '\u00a0');
  const lines: string[] = [''];
  for (const part of parts) {
    if (typeof part !== 'string') {
      lines[lines.length - 1] += asText(part) ? escape(part.name) : `<a href="${escape(part.link ?? '')}">${escape(part.name)}</a>`;
      continue;
    }
    part.split('\n').forEach((piece, index) => {
      if (index > 0) lines.push('');
      lines[lines.length - 1] += escape(piece);
    });
  }
  return lines.map((line) => `<p>${keepSpaces(line)}</p>`).join('');
}

/** Resolves when the editor has heard of the selection. */
async function selectAll(box: Element): Promise<void> {
  const document = box.ownerDocument;
  const selection = document.getSelection()!;
  const ends = () => [selection.anchorNode, selection.anchorOffset, selection.focusNode, selection.focusOffset];
  const before = ends();
  await new Promise<void>((resolve) => {
    const timer = setTimeout(done, SELECTION_LIMIT_MS);
    document.addEventListener('selectionchange', done);
    function done(): void {
      clearTimeout(timer);
      document.removeEventListener('selectionchange', done);
      resolve();
    }
    selection.selectAllChildren(box);
    // Selected already: the editor has heard of it, and no event will come.
    if (ends().every((end, index) => end === before[index])) done();
  });
}

async function until(condition: () => boolean, limitMs: number): Promise<boolean> {
  const end = Date.now() + limitMs;
  while (!condition()) {
    if (Date.now() >= end) return false;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return true;
}
