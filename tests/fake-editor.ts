/**
 * Acts like the message box of Telegram Web A as recorded on 2026-12-17: a ProseMirror
 * editor that takes pasted HTML, deletes a selection on Backspace and copies its own
 * content, and a main button that changes with the content.
 */
export class FakeEditor {
  readonly box = document.querySelector<HTMLElement>('#editable-message-text')!;
  readonly button = document.querySelector<HTMLButtonElement>('button.main-button')!;
  readonly sent: string[] = [];
  /** Keys that reached Telegram. */
  readonly keys: string[] = [];
  distort: ((html: string) => string) | null = (html) => html;
  blocked = false;
  /** Asks before it sends. */
  asks = false;
  sendKey = 'Enter';
  state = 'send';
  /** The editor learns of a selection only with the event that follows it. */
  #selected = false;

  constructor() {
    this.set('');
    document.addEventListener('selectionchange', this.#onSelection);
    this.box.addEventListener('paste', (event) => {
      event.preventDefault();
      const data = (event as ClipboardEvent).clipboardData!;
      if (this.distort && (this.#selected || this.isEmpty)) this.setHtml(this.distort(data.getData('text/html')));
    });
    this.box.addEventListener('copy', (event) => {
      event.preventDefault();
      if (this.#selected && document.activeElement === this.box) (event as ClipboardEvent).clipboardData!.setData('text/html', this.box.innerHTML);
    });
    this.box.addEventListener('keydown', (event) => {
      if (event.key === 'Backspace' && this.#selected && document.activeElement === this.box) this.set('');
    });
    this.box.tabIndex = 0;
    document.addEventListener('keydown', this.#onKey, true);
    this.box.parentElement!.addEventListener('keydown', this.#onKeyAtBox, true);
    this.button.addEventListener('click', () => this.#send());
  }

  stop(): void {
    document.removeEventListener('selectionchange', this.#onSelection);
    document.removeEventListener('keydown', this.#onKey, true);
  }

  get isEmpty(): boolean {
    return this.text === '' && this.box.children.length === 1;
  }

  get text(): string {
    return [...this.box.children].map((line) => line.textContent).join('\n');
  }

  set(text: string): void {
    this.setHtml(text.split('\n').map((line) => `<p>${line.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>`).join(''));
  }

  setHtml(html: string): void {
    this.box.innerHTML = html;
    for (const line of this.box.querySelectorAll('p:empty')) line.innerHTML = '<br class="ProseMirror-trailingBreak">';
    this.#selected = false;
    const state = this.isEmpty ? 'record' : this.state;
    this.button.className = `Button ${state} main-button default secondary round click-allowed`;
    this.button.setAttribute('aria-label', this.isEmpty ? 'Record voice message' : `Send Message (${this.sendKey})`);
  }

  press(key: string, more: KeyboardEventInit = {}, target: Element = this.box): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more });
    target.dispatchEvent(event);
    return event;
  }

  readonly #onSelection = () => { this.#selected = getSelection()!.toString() !== ''; };

  /** A list of suggestions takes Enter on the document, before the box. */
  listTakesEnter = false;

  /** Telegram sends on Enter wherever the focus is, except in another field or a dialog. */
  readonly #onKey = (event: KeyboardEvent) => {
    if (event.key === 'Backspace') return;
    this.keys.push((event.ctrlKey ? 'Ctrl+' : '') + (event.shiftKey ? 'Shift+' : '') + event.key);
    if (event.key === 'Enter' && this.listTakesEnter) return event.stopPropagation();
    const isElsewhere = (event.target as Element).matches('input, textarea') || document.body.classList.contains('has-open-dialog');
    if (event.key === 'Enter' && !event.shiftKey && !isElsewhere && !this.box.contains(event.target as Node)) this.#send();
  };

  /** With the focus in the box, sending happens later, around the box. */
  readonly #onKeyAtBox = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && !event.shiftKey) this.#send();
  };

  #send(): void {
    if (this.isEmpty || this.blocked) return;
    if (this.asks) return document.body.classList.add('has-open-dialog');
    this.sent.push(this.text);
    setTimeout(() => this.set(''), 5);
  }
}

/** jsdom has neither DataTransfer nor ClipboardEvent. */
export function installClipboard(): void {
  class Transfer {
    #data = new Map<string, string>();
    setData(type: string, value: string) { this.#data.set(type, value); }
    getData(type: string) { return this.#data.get(type) ?? ''; }
  }
  class Clipboard extends Event {
    clipboardData: unknown;
    constructor(type: string, init: ClipboardEventInit) { super(type, init); this.clipboardData = init.clipboardData; }
  }
  Object.assign(globalThis, { DataTransfer: Transfer, ClipboardEvent: Clipboard });
}
