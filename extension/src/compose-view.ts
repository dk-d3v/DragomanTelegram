import type { TelegramPage } from './page-adapter.ts';

const LOCKED = 'data-tt-locked';

/** Shows above the message box what happens to the text in it. */
export class ComposeView {
  readonly #page: Pick<TelegramPage, 'composeArea'>;

  constructor(page: Pick<TelegramPage, 'composeArea'>) {
    this.#page = page;
  }

  translating(): void {
    this.#show('Çevriliyor… Vazgeçmek için Esc', 'pending');
    this.#page.composeArea()?.setAttribute(LOCKED, '');
  }

  failed(reason: string): void {
    this.#show(`Gönderilmedi. ${reason}`, 'failed');
  }

  clear(): void {
    for (const area of document.querySelectorAll(`[${LOCKED}]`)) area.removeAttribute(LOCKED);
    for (const line of document.querySelectorAll('.tt-compose')) line.remove();
  }

  #show(text: string, status: 'pending' | 'failed'): void {
    this.clear();
    const area = this.#page.composeArea();
    if (!area) return;
    const line = document.createElement('div');
    line.className = 'tt-compose';
    line.dataset.status = status;
    line.lang = 'tr';
    line.setAttribute('role', status === 'failed' ? 'alert' : 'status');
    area.append(line);
    line.textContent = text; // After it is on the page, so that a screen reader says it.
  }
}
