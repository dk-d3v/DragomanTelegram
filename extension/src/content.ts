import { WorkerConnection } from './worker-connection.ts';

// Skeleton of phase 1: it only proves that the native host starts. The page
// adapter and the incoming translator are connected here once the live page is recorded.
if (location.pathname.startsWith('/a/')) {
  new WorkerConnection(
    () => chrome.runtime.connect(),
    (state) => console.info('Telegram Translate:', state),
    () => chrome.runtime?.id !== undefined,
  ).open();
}
