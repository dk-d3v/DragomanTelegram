import type { ErrorCode } from '../../shared/protocol.ts';
import { actionButton } from './action-button.ts';
import type { MessageState } from './incoming-translator.ts';
import type { TelegramPage } from './page-adapter.ts';

export const PROBLEMS: Record<ErrorCode, string> = {
  HOST_UNREACHABLE: 'Çeviri programına ulaşılamadı.',
  CLAUDE_NOT_FOUND: 'Claude Code bu bilgisayarda bulunamadı.',
  NOT_LOGGED_IN: "Claude Code'da oturum açın, sonra tekrar deneyin.",
  USAGE_LIMIT: 'Claude kullanım sınırına ulaşıldı.',
  TIMEOUT: 'Çeviri çok uzun sürdü.',
  BAD_OUTPUT: 'Çeviri yapılamadı.',
  WORKER_CRASHED: 'Çeviri yapılamadı.',
  CANCELLED: 'Çeviri iptal edildi.',
  BAD_REQUEST: 'Eklentide bir hata oluştu.',
};

/** Draws the state of a translation inside the bubble, under the text of the message. */
export class MessageView {
  readonly #page: Pick<TelegramPage, 'bubbleContent'>;
  readonly #drawn = new WeakMap<Element, MessageState>();

  constructor(page: Pick<TelegramPage, 'bubbleContent'>) {
    this.#page = page;
  }

  remove(id: string): void {
    this.#page.bubbleContent(id)?.querySelector(':scope > .tt-translation')?.remove();
  }

  draw(id: string, state: MessageState, retry: () => void): void {
    const content = this.#page.bubbleContent(id);
    if (!content) return;
    const current = content.querySelector(':scope > .tt-translation');
    if (state.status === 'same') {
      current?.remove();
      return;
    }
    if (current && JSON.stringify(this.#drawn.get(current)) === JSON.stringify(state)) return;

    const block = content.ownerDocument.createElement('div');
    block.className = 'tt-translation';
    block.dataset.status = state.status;
    block.lang = 'tr';
    if (state.status === 'pending') block.textContent = 'Çevriliyor…';
    if (state.status === 'done') block.textContent = state.text;
    if (state.status === 'failed') {
      const detail = state.code === 'USAGE_LIMIT' && state.detail ? ` (${state.detail})` : '';
      block.append(`${PROBLEMS[state.code]}${detail} `, actionButton(content.ownerDocument, 'Tekrar dene', retry));
    }
    this.#drawn.set(block, state);
    if (current) current.replaceWith(block);
    else content.append(block);
  }
}
