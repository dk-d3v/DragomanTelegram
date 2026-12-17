import type { TelegramPage } from './page-adapter.ts';
import type { Language } from './settings.ts';

const LABEL = 'Bu sohbetin çeviri dili';
const drawn = new WeakMap<Element, string>();

/** The choice of the chat's language in the chat header (F1). Safe to call after every change of the page. */
export function drawLanguageControl(
  page: Pick<TelegramPage, 'languageControlPlace' | 'openChat'>,
  languages: Language[],
  selected: string | null,
  onChoose: (languageId: string | null) => void,
): void {
  const place = page.languageControlPlace();
  if (!place) return;
  const current = place.querySelector<HTMLSelectElement>(':scope > .tt-language');
  const state = JSON.stringify([languages.map(({ id, name }) => [id, name]), selected, page.openChat()?.id]);
  if (current && drawn.get(current) === state) return;

  const document = place.ownerDocument;
  const select = document.createElement('select');
  select.className = 'tt-language';
  select.lang = 'tr';
  select.setAttribute('aria-label', LABEL);
  select.title = LABEL;
  select.append(new Option('Çeviri kapalı', ''), ...languages.map(({ id, name }) => new Option(name, id)));
  select.value = selected ?? '';
  select.dataset.on = String(selected !== null);
  select.addEventListener('change', () => onChoose(select.value || null));
  // A click in the header opens the chat's profile.
  for (const type of ['click', 'mousedown', 'pointerdown']) select.addEventListener(type, (event) => event.stopPropagation());
  drawn.set(select, state);

  const isFocused = current !== null && current === document.activeElement;
  if (current) current.replaceWith(select);
  else place.prepend(select);
  if (isFocused) select.focus();
}

export function removeLanguageControl(page: Pick<TelegramPage, 'languageControlPlace'>): void {
  page.languageControlPlace()?.querySelector(':scope > .tt-language')?.remove();
}
