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
 *   enlarged. body has has-open-dialog while a dialog is open (from the source).
 * - Telegram sends the box on Enter also when the focus is outside of it, unless it is in
 *   another field or a dialog is open (from the source).
 * - The live page has no data-testid attributes, although the source has them.
 */
const CHAT = '.messages-layout';
const CONTENT_OF_LIST = ':scope > .Transition_slide > *';
const LOADING = ':scope > .Transition_slide > .Loading';
const MESSAGE = '.message-list-item';
const CONTENT = '.content-inner';
const TEXT = '.text-content';
const NOT_TEXT = '.MessageMeta, .Reactions';
const COMPOSER = '.Composer';
const BOX = '#editable-message-text';
const SEND_BUTTON = 'button.main-button';
const SUGGESTIONS = '.rich-editor-tooltips-host.is-suggestion .composer-tooltip > *';
const ENLARGED = '.rich-input-expanded';
const DIALOG_OPEN = 'has-open-dialog';
/** What the editor adds for its own use; not part of the content. */
const EDITOR_HELPERS = '.ProseMirror-trailingBreak, .ProseMirror-separator';
const OTHER_FIELD = 'input, textarea, select, [contenteditable="true"]';

const SELECTION_LIMIT_MS = 200;
const REPLACE_LIMIT_MS = 800;
const SEND_LIMIT_MS = 2000;

export interface OpenChat {
  id: string;
  /** What is open of the chat: all of it, a topic, or a special view such as the pinned messages. */
  view: string;
}

export interface ChatMessage {
  author: 'partner' | 'owner';
  /** Null when the message has no text, for example a voice message. */
  text: string | null;
}

export interface BoxContent {
  text: string;
  /** False when the box holds something the text leaves out, such as a mention or a table. */
  isWhole: boolean;
}

export class TelegramPage {
  readonly #document: Document;
  readonly #ownEvents = new WeakSet<Event>();

  constructor(document: Document) {
    this.#document = document;
  }

  openChat(): OpenChat | null {
    const [, view, id] = /^#((-?\d+)(?:_.*)?)$/.exec(this.#document.location.hash) ?? [];
    return view && id && this.#chat() ? { id, view } : null;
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
    };
  }

  /** The element inside the bubble that a translation can be appended to. */
  bubbleContent(id: string): Element | null {
    return this.#message(id)?.querySelector(CONTENT) ?? null;
  }

  messageBox(): HTMLElement | null {
    return this.#chat()?.querySelector<HTMLElement>(BOX) ?? null;
  }

  /** The area with the message box and its buttons. */
  composeArea(): HTMLElement | null {
    return this.messageBox()?.closest<HTMLElement>(COMPOSER) ?? null;
  }

  /** True when Telegram would take a key pressed there as meant for the message box. */
  isForBox(target: EventTarget | null): boolean {
    const box = this.messageBox();
    if (!box || !(target instanceof Node)) return false;
    if (box.contains(target)) return true;
    if (this.#isDialogOpen()) return false;
    return !(target instanceof Element && target.closest(OTHER_FIELD));
  }

  /** True while something else lies over the message box, such as a photo in full size. */
  isBoxCovered(): boolean {
    const box = this.messageBox();
    if (!box || !this.#document.elementFromPoint) return false;
    const { x, y, width, height } = box.getBoundingClientRect();
    const top = this.#document.elementFromPoint(x + width / 2, y + height / 2);
    return top !== null && !this.composeArea()!.contains(top);
  }

  /** True while a list of names, emoji or commands is open and Enter picks from it. */
  isSuggesting(): boolean {
    return Boolean(this.composeArea()?.querySelector(SUGGESTIONS));
  }

  /** In the enlarged box Enter makes a new line. */
  isEnlarged(): boolean {
    return Boolean(this.composeArea()?.querySelector(ENLARGED));
  }

  /**
   * False while the button saves an edit, schedules or forwards. Right after the first
   * letters it can still be the one for voice messages, which stands for an empty box.
   */
  isNewMessage(): boolean {
    const button = this.#sendButton();
    return button !== null && (button.classList.contains('send') || button.classList.contains('record'));
  }

  /** False when Telegram is set to send with Ctrl+Enter. Only known while there is something to send. */
  sendsWithEnter(): boolean {
    return !/\(\S+\+Enter\)\s*$/.test(this.#sendButton()?.getAttribute('aria-label') ?? '');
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

  /** Puts back what saveBox returned. */
  async restoreBox(saved: string): Promise<boolean> {
    const box = this.messageBox();
    if (!box || !(await this.#empty(box))) return false;
    this.#paste(box, saved);
    return until(() => this.messageBox() === box && !isEmpty(box), REPLACE_LIMIT_MS);
  }

  /** Replaces the whole content. False when the box does not hold exactly the text afterwards. */
  async replaceBox(text: string): Promise<boolean> {
    const box = this.messageBox();
    if (!box || !(await this.#empty(box))) return false;
    const wanted = evenOut(text);
    this.#paste(box, asHtml(wanted));
    const isReplaced = () => contentOf(box).text === wanted && [...box.children].every((line) => line.nodeName === 'P');
    return until(() => this.messageBox() === box && isReplaced(), REPLACE_LIMIT_MS);
  }

  /** Presses Telegram's send button. `asking` means that Telegram wants a confirmation first. */
  async send(): Promise<'sent' | 'asking' | 'failed'> {
    const box = this.messageBox();
    const button = this.#sendButton();
    if (!box || !button?.classList.contains('send')) return 'failed';
    this.#dispatch(button, new MouseEvent('click', { bubbles: true, cancelable: true }));
    const isSent = () => this.messageBox() === box && isEmpty(box);
    await until(() => isSent() || this.#isDialogOpen(), SEND_LIMIT_MS);
    if (isSent()) return 'sent';
    return this.#isDialogOpen() ? 'asking' : 'failed';
  }

  /** True for an event that this class made to work the message box. */
  isOwnEvent(event: Event): boolean {
    return this.#ownEvents.has(event);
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

  #isDialogOpen(): boolean {
    return this.#document.body.classList.contains(DIALOG_OPEN);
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

  async #empty(box: HTMLElement): Promise<boolean> {
    for (let attempt = 0; attempt < 5 && !isEmpty(box); attempt++) {
      box.focus();
      await selectAll(box);
      if (this.messageBox() !== box) return false;
      this.#dispatch(box, new KeyboardEvent('keydown', { key: 'Backspace', code: 'Backspace', keyCode: 8, bubbles: true, cancelable: true }));
    }
    return isEmpty(box);
  }

  /**
   * The list that belongs to the address; while Telegram changes chats, the one before can
   * still be there. Null in the views of pinned and scheduled messages, which have another type.
   */
  #list(): Element | null {
    const [, chat, thread = '-1'] = /^(-?\d+)(?:_(-?\d+))?$/.exec(this.openChat()?.view ?? '') ?? [];
    return (chat && this.#chat()!.querySelector(`.MessageList[data-list-key="${chat}_${thread}_thread"]`)) || null;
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

/** Elements inside a line that only format it. */
const FORMATTING = new Set(['A', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'DEL', 'CODE', 'SUB', 'SUP', 'MARK', 'TG-SPOILER']);

/** The box as plain text; a list keeps its numbers or dashes. */
function contentOf(box: Element): BoxContent {
  let isWhole = true;

  const inline = (node: Node): string => {
    if (node.nodeType === 3) return node.nodeValue ?? '';
    if (node.nodeType !== 1) return '';
    const element = node as Element;
    if (element.matches(EDITOR_HELPERS)) return '';
    if (element.nodeName === 'BR') return '\n';
    const alt = element.nodeName === 'IMG' && element.getAttribute('alt');
    if (alt) return alt;
    if (!FORMATTING.has(element.nodeName) && !element.hasAttribute('data-decoration-id')) isWhole = false;
    return [...element.childNodes].map(inline).join('');
  };

  const lines = (block: Element): string[] => {
    if (block.hasAttribute('hidden') || block.getAttribute('contenteditable') === 'false') return [];
    const children = [...block.children];
    if (/^(P|PRE|H[1-6])$/.test(block.nodeName)) return [[...block.childNodes].map(inline).join('')];
    if (/^(OL|UL)$/.test(block.nodeName)) {
      const start = Number(block.getAttribute('start') ?? 1);
      return children.flatMap((item, index) => {
        const [first = '', ...rest] = lines(item);
        return [(block.nodeName === 'OL' ? `${start + index}. ` : '- ') + first, ...rest];
      });
    }
    if (!/^(LI|DIV|BLOCKQUOTE)$/.test(block.nodeName)) isWhole = false;
    return children.flatMap(lines);
  };

  const text = evenOut([...box.children].flatMap(lines).join('\n'));
  return { text, isWhole };
}

function isEmpty(box: Element): boolean {
  const { text, isWhole } = contentOf(box);
  return text === '' && isWhole && box.children.length <= 1 && box.firstElementChild?.nodeName === 'P';
}

function evenOut(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').trim();
}

/** One paragraph per line. Spaces that HTML would drop are made ones that it keeps. */
function asHtml(text: string): string {
  const escaped = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return escaped.split('\n').map((line) => `<p>${line.replace(/^ | (?= )| $/g, '\u00a0')}</p>`).join('');
}

/** Resolves when the editor has heard of the selection. */
async function selectAll(box: Element): Promise<void> {
  const document = box.ownerDocument;
  await new Promise<void>((resolve) => {
    // There is no event when everything was selected already.
    const timer = setTimeout(done, SELECTION_LIMIT_MS);
    document.addEventListener('selectionchange', done);
    function done(): void {
      clearTimeout(timer);
      document.removeEventListener('selectionchange', done);
      resolve();
    }
    document.getSelection()?.selectAllChildren(box);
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
