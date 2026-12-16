import { keepButtonKeys } from './action-button.ts';
import { IncomingTranslator } from './incoming-translator.ts';
import { MessageView } from './message-view.ts';
import { showNotice, type Notice } from './notice.ts';
import { TelegramPage } from './page-adapter.ts';
import { WorkerConnection } from './worker-connection.ts';

const SCAN_DELAY_MS = 50;
// Phase 1 has one fixed language; phase 3 replaces this with the language of the chat.
const LANGUAGE = { language: 'English', prompt: '', model: 'haiku' };

const page = new TelegramPage(document);
const reload = { text: 'Sayfayı yenile', run: () => location.reload() };

keepButtonKeys(window);
if (location.pathname.startsWith('/a/')) start();
else if (location.pathname.startsWith('/k/')) {
  showNotice(page, {
    text: 'Telegram Translate bu Telegram sürümünde (Web K) çalışmaz.',
    action: { text: "Web A'yı aç", run: () => location.assign('https://web.telegram.org/a/') },
  });
}

function start(): void {
  let notice: Notice | null = null;
  const drawNotice = () => showNotice(page, page.openChat() ? notice : null);

  const connection = new WorkerConnection(
    () => chrome.runtime.connect(),
    (state) => {
      notice = {
        connected: null,
        unreachable: { text: 'Çeviri programına ulaşılamıyor. Yeniden bağlanılıyor…' },
        outdated: { text: 'Çeviri eklentisi güncellendi.', action: reload },
      }[state];
      drawNotice();
    },
    () => chrome.runtime?.id !== undefined,
  );

  const translator = new IncomingTranslator(page, new MessageView(page), (items) =>
    connection.request({ type: 'translate', priority: 'incoming', direction: 'toOwner', ...LANGUAGE, context: [], items }),
  );

  let scanTimer: ReturnType<typeof setTimeout> | undefined;
  const scanSoon = () => {
    scanTimer ??= setTimeout(() => {
      scanTimer = undefined;
      connection.check();
      translator.scan();
      drawNotice();
    }, SCAN_DELAY_MS);
  };
  new MutationObserver(scanSoon).observe(document.documentElement, { childList: true, subtree: true });
  connection.open();
  scanSoon();
}
