import { openOptions } from './options-page.ts';
import { openStatusPanel } from './status-panel.ts';
import { WorkerConnection } from './worker-connection.ts';

// While this page is open it keeps the native host running, as a Telegram tab does.
const connection = new WorkerConnection(() => chrome.runtime.connect(), () => {}, () => true);

void openOptions(document, chrome.storage.local);
void openStatusPanel(document, chrome.storage.local, () => connection.request({ type: 'status' }));
