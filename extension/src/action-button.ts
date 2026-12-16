/** A small text button inside the Telegram page. Telegram does not learn that it was used. */
export function actionButton(document: Document, text: string, act: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'tt-action';
  button.textContent = text;
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    act();
  });
  button.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
  });
  return button;
}
