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

  /** `act` is the button of the state: translate, translate again, try again. */
  draw(id: string, state: MessageState, act: () => void): void {
    const content = this.#page.bubbleContent(id);
    if (!content) return;
    const current = content.querySelector(':scope > .tt-translation');
    if (state.status === 'same' && !state.asked) {
      current?.remove();
      return;
    }
    if (current && JSON.stringify(this.#drawn.get(current)) === JSON.stringify(state)) return;

    const document = content.ownerDocument;
    const block = document.createElement('div');
    block.className = 'tt-translation';
    block.dataset.status = state.status;
    block.lang = 'tr';
    if (state.status === 'pending') block.textContent = 'Çevriliyor…';
    if (state.status === 'same') block.textContent = 'Zaten Türkçe';
    if (state.status === 'offer') block.append(actionButton(document, 'Çevir', act));
    if (state.status === 'done' || state.status === 'original') {
      // Heard before the text, so that it is not taken for the partner's own words.
      const label = document.createElement('span');
      label.className = 'tt-label';
      label.textContent = state.status === 'done' ? 'Çeviri: ' : 'Türkçe aslı: ';
      const text = document.createElement('span');
      text.className = 'tt-text';
      text.textContent = state.text;
      block.append(label, text);
    }
    if (state.status === 'done') {
      const again = actionButton(document, '', act);
      again.classList.add('tt-again');
      again.title = 'Yeniden çevir';
      again.setAttribute('aria-label', 'Yeniden çevir');
      block.append(again);
    }
    if (state.status === 'failed') {
      const detail = state.code === 'USAGE_LIMIT' && state.detail ? ` (${state.detail})` : '';
      block.append(`${PROBLEMS[state.code]}${detail} `, actionButton(document, 'Tekrar dene', act));
    }
    this.#drawn.set(block, state);
    if (current) current.replaceWith(block);
    else content.append(block);
  }
}
