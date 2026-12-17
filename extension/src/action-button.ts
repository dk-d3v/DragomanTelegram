const CLASS = 'tt-action';
/** The language control in the chat header takes every key but Tab. */
const CONTROL = 'tt-language';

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
 * has the focus, so the keys of our buttons have to be held back on the window. To be
 * called before any other key handler of the extension is added there.
 */
export function keepButtonKeys(window: Window): void {
  window.addEventListener('keydown', (event) => {
    const classes = (event.target as Element | null)?.classList;
    if (classes?.contains(CLASS) && (event.key === 'Enter' || event.key === ' ')) event.stopImmediatePropagation();
    // Telegram would move a key to the message box, and send the box on Enter.
    if (classes?.contains(CONTROL) && event.key !== 'Tab') event.stopImmediatePropagation();
  }, true);
}
