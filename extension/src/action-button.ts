const CLASS = 'tt-action';

/** A small text button inside the Telegram page. Telegram does not learn that it was used. */
export function actionButton(document: Document, text: string, act: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = CLASS;
  button.textContent = text;
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    act();
  });
  return button;
}

/**
 * Telegram takes Enter in a capturing handler on the document, even when a button
 * has the focus, so the keys of our buttons have to be held back on the window.
 */
export function keepButtonKeys(window: Window): void {
  window.addEventListener('keydown', (event) => {
    const isOurs = (event.target as Element | null)?.classList?.contains(CLASS);
    if (isOurs && (event.key === 'Enter' || event.key === ' ')) event.stopPropagation();
  }, true);
}
