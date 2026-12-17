import { HOST_NAME } from '../../shared/protocol.ts';
import { recordError } from './diagnostics.ts';
import { takeLastError } from './last-error.ts';
import { HostLink } from './host-link.ts';
import type { TabRequest, WorkerMessage } from './tab-messages.ts';

const tabs = new Set<chrome.runtime.Port>();
/** Why Chrome closed the connection to the native host last. */
let disconnectReason = '';

const link = new HostLink(
  () => {
    const port = chrome.runtime.connectNative(HOST_NAME);
    port.onDisconnect.addListener(() => {
      disconnectReason = takeLastError();
      console.warn('Native host disconnected:', disconnectReason || 'no reason given');
    });
    return port;
  },
  (state) => {
    for (const tab of tabs) post(tab, { kind: 'state', state });
  },
);

function post(tab: chrome.runtime.Port, message: WorkerMessage): void {
  if (tabs.has(tab)) tab.postMessage(message);
}

chrome.action.onClicked.addListener(() => void chrome.runtime.openOptionsPage());

// The host runs only while a tab with Telegram Web A, or the options page, is open.
chrome.runtime.onConnect.addListener((tab) => {
  tabs.add(tab);
  link.open();
  if (link.state) post(tab, { kind: 'state', state: link.state });
  const running = new Map<number, AbortController>();
  tab.onMessage.addListener(async (message: TabRequest) => {
    if ('openStatus' in message) return void chrome.tabs.create({ url: chrome.runtime.getURL('options.html#status') });
    const { ref } = message;
    if ('cancel' in message) return running.get(ref)?.abort();
    const abort = new AbortController();
    running.set(ref, abort);
    const response = await link.request(message.request, abort.signal);
    running.delete(ref);
    post(tab, { kind: 'response', ref, response });
    if (response.type === 'error') {
      const detail = response.code === 'HOST_UNREACHABLE' ? disconnectReason : response.message;
      recordError(chrome.storage.local, response.code, detail).catch(() => {});
    }
  });
  tab.onDisconnect.addListener(() => {
    takeLastError(); // Such as a page that went into the back/forward cache.
    tabs.delete(tab);
    if (tabs.size === 0) link.close();
  });
});
