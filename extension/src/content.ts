import { showNotice, type Notice } from './notice.ts';
import { TelegramPage } from './page-adapter.ts';
import { WorkerConnection } from './worker-connection.ts';

const SCAN_DELAY_MS = 50;

const page = new TelegramPage(document);
const reload = { text: 'Sayfayı yenile', run: () => location.reload() };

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

  let scanTimer: ReturnType<typeof setTimeout> | undefined;
  const scanSoon = () => {
    scanTimer ??= setTimeout(() => {
      scanTimer = undefined;
      connection.check();
      drawNotice();
    }, SCAN_DELAY_MS);
  };
  new MutationObserver(scanSoon).observe(document.documentElement, { childList: true, subtree: true });
  connection.open();
  scanSoon();
}
