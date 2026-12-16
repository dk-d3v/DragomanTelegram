import type { TelegramPage } from './page-adapter.ts';

export interface Notice {
  text: string;
  action?: { text: string; run: () => void };
}

/** Shows one notice, which stays until it is replaced or, with null, removed. */
export function showNotice(page: Pick<TelegramPage, 'noticePlace'>, notice: Notice | null): void {
  const place = page.noticePlace();
  const document = place.ownerDocument;
  const current = document.querySelector<HTMLElement>('.tt-notice');
  if (notice && current?.parentElement === place && current.dataset.text === notice.text) return;
  current?.remove();
  if (!notice) return;

  const element = document.createElement('div');
  element.className = 'tt-notice';
  element.dataset.text = notice.text;
  element.setAttribute('role', 'status');
  element.lang = 'tr';
  element.textContent = notice.text;
  if (notice.action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'tt-action';
    button.textContent = notice.action.text;
    button.addEventListener('click', notice.action.run);
    element.append(' ', button);
  }
  place.append(element);
}
