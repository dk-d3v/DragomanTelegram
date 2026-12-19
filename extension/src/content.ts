import { keepButtonKeys } from './action-button.ts';
import { ChatLanguages } from './chat-languages.ts';
import { ComposeView } from './compose-view.ts';
import { ContestAnswerer } from './contest.ts';
import { drawLanguageControl, removeLanguageControl } from './language-control.ts';
import { IncomingTranslator } from './incoming-translator.ts';
import { MessageView } from './message-view.ts';
import { showNotice, type Notice } from './notice.ts';
import { Originals } from './originals.ts';
import { recordError, recordPageProblem } from './diagnostics.ts';
import { OutgoingInterceptor } from './outgoing-interceptor.ts';
import { PageCheck } from './page-check.ts';
import { isNeededForSending, TelegramPage } from './page-adapter.ts';
import type { Language } from './settings.ts';
import { TranslationCache } from './translation-cache.ts';
import { UsageLimit } from './usage-limit.ts';
import { WorkerConnection } from './worker-connection.ts';

const SCAN_DELAY_MS = 50;

const page = new TelegramPage(document);
const reload = { text: 'Sayfayı yenile', run: () => location.reload() };

/** This script runs before the page is built, so that no Enter reaches Telegram before it; drawing waits for the page. */
function whenReady(run: () => void): void {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run, { once: true });
  else run();
}

keepButtonKeys(window);
if (location.pathname.startsWith('/a/')) start();
else if (location.pathname.startsWith('/k/')) {
  whenReady(() => showNotice(page, {
    text: "Dragoman, Telegram'ın bu sürümünde (Web K) çalışmaz.",
    action: { text: "Web A'yı aç", run: () => location.assign('https://web.telegram.org/a/') },
  }));
}

/** True for a plain Enter that Telegram would take as "send", which is anywhere but in another field. */
function isSendKey(event: KeyboardEvent): boolean {
  const isOtherField = event.target instanceof Element && event.target.closest('input, textarea') !== null;
  return event.key === 'Enter' && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey && !isOtherField;
}

function start(): void {
  // Until the chats' languages are read, it is not known whether Enter must translate, so it is held back.
  const holdEnter = (event: KeyboardEvent) => {
    if (!isSendKey(event)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  window.addEventListener('keydown', holdEnter, true);

  let connectionNotice: Notice | null = null;
  let sendKeyNotice: Notice | null = null;
  let storageNotice: Notice | null = null;
  let limitNotice: Notice | null = null;
  let pageNotice: Notice | null = null;
  /** A chat without a language needs no word about translating. */
  const drawNotice = () => {
    if (!document.body) return; // Drawn again once the page is there.
    const forTranslation = currentLanguage() ? (connectionNotice ?? sendKeyNotice ?? limitNotice) : null;
    // A page notice stands also where the chat itself was not found; a replaced extension comes first.
    const outdated = connection.isOutdated ? connectionNotice : null;
    showNotice(page, storageNotice ?? outdated ?? pageNotice ?? (page.openChat() ? forTranslation : null));
  };

  const chats = new ChatLanguages(chrome.storage.local, () => scanSoon());
  const currentLanguage = (): Language | null => {
    const chat = page.openChat();
    return chat ? chats.languageOf(chat.id) : null;
  };
  const wording = ({ name, prompt, mixed }: Language) => ({ language: name, prompt, model: chats.settings.model, ...(mixed ? { mixed: true as const } : {}) });

  const connection = new WorkerConnection(
    () => chrome.runtime.connect(),
    (state) => {
      connectionNotice = {
        connected: null,
        unreachable: { text: 'Çeviri programına ulaşılamıyor. Yeniden bağlanılıyor…' },
        outdated: { text: 'Çeviri eklentisi güncellendi.', action: reload },
      }[state];
      drawNotice();
    },
    () => chrome.runtime?.id !== undefined,
  );

  const toStatus = { text: 'Durumu göster', run: () => connection.openStatus() };
  // Only a translated chat is checked, known by its address so that a changed page cannot hide it.
  const pageCheck = new PageCheck(
    () => {
      const id = page.addressChatId();
      const isTranslated = id ? chats.languageOf(id) !== null : chats.hasAnyLanguage;
      return isTranslated ? page.missingParts() : null;
    },
    (missing) => {
      const effect = missing?.some(isNeededForSending)
        ? "Enter'a basarsanız mesaj çevrilmeden gider."
        : 'Gelen mesajların çevirisi eksik kalabilir; Enter yine çevirip gönderir.';
      const text = `Telegram sayfası değişmiş olabilir: ${missing?.join(', ')} bulunamadı. ${effect}`;
      pageNotice = missing && { text, action: toStatus };
      recordPageProblem(chrome.storage.local, missing).catch(() => {});
      drawNotice();
    },
  );

  const view = new MessageView(page);
  const cache = new TranslationCache(chrome.storage.local, () => scanSoon());
  const originals = new Originals(page, view, cache, () => currentLanguage() !== null);

  // Shown once in the header, and gone as soon as a translation either way works again.
  const usage = new UsageLimit((detail) => {
    const text = `Claude kullanım sınırına ulaşıldı${detail ? ` (${detail})` : ''}. Çevirmeden göndermek için Ctrl+Enter'a basın.`;
    limitNotice = detail === null ? null : { text };
    drawNotice();
  });

  const translator = new IncomingTranslator({
    page,
    view,
    cache,
    language: currentLanguage,
    contextSize: () => chats.settings.contextSize,
    onAnswer: (response) => usage.see(response),
    send: (items, language, context) =>
      connection.request({ type: 'translate', priority: 'incoming', direction: 'toOwner', ...wording(language), context, items }),
  });

  // Only in the one group and for the one bot it is made for, and only when the owner turned it on.
  const contest = new ContestAnswerer({
    page,
    isOn: () => chats.settings.contestAnswers,
    isBoxBusy: () => interceptor.isBusy,
    now: () => new Date(),
    ask: async (text) => {
      const response = await connection.request({ type: 'contest', model: chats.settings.model, text });
      usage.see(response);
      return response;
    },
    note: (id, text) => view.note(id, text),
  });

  const interceptor = new OutgoingInterceptor({
    window,
    isBoxTaken: () => contest.isFilling,
    page,
    view: new ComposeView(page),
    // While a part that sending needs is missing, Enter is left to Telegram, and the notice says so.
    language: () => (pageCheck.problem?.some(isNeededForSending) ? null : currentLanguage()),
    context: () => page.contextBefore(null, chats.settings.contextSize, page.repliedMessageId()),
    translate: async (text, language, context, signal) => {
      const response = await connection.request({ type: 'translate', priority: 'outgoing', direction: 'toPartner', ...wording(language), context, items: [{ key: 'box', text }] }, signal);
      usage.see(response);
      return response;
    },
    onTimeout: () => {
      recordError(chrome.storage.local, 'TIMEOUT', 'Gönderilecek mesajın çevirisi zamanında gelmedi.').catch(() => {});
    },
    onSendKey: (isEnter) => {
      sendKeyNotice = isEnter ? null : { text: 'Telegram, mesajı Ctrl+Enter ile gönderecek biçimde ayarlı. Çeviri için Telegram ayarlarından Enter ile göndermeyi seçin.' };
      drawNotice();
    },
    onSending: (chatId, translation, original) => originals.expect(chatId, translation, original),
  });
  interceptor.attach();

  const drawControl = () => {
    const chat = page.openChat();
    if (!chat) return removeLanguageControl(page);
    drawLanguageControl(page, chats.settings.languages, chats.languageOf(chat.id)?.id ?? null, (languageId) => {
      chats.assign(chat, languageId).catch(() => {
        storageNotice = { text: 'Dil seçimi kaydedilemedi.', action: reload };
        removeLanguageControl(page); // Drawn again with the choice that is in effect.
        drawControl();
        drawNotice();
      });
    });
  };

  let scanTimer: ReturnType<typeof setTimeout> | undefined;
  function scanSoon(): void {
    scanTimer ??= setTimeout(() => {
      scanTimer = undefined;
      if (!document.body) return; // The page is still being built; DOMContentLoaded scans again.
      connection.check();
      drawControl();
      // A tab whose extension was replaced can no longer translate; its notice asks for a reload.
      if (!connection.isOutdated) {
        translator.scan();
        originals.scan();
        contest.scan();
      }
      interceptor.checkChat();
      pageCheck.scan();
      drawNotice();
    }, SCAN_DELAY_MS);
  }

  chats.load().then(
    () => {
      window.removeEventListener('keydown', holdEnter, true);
      new MutationObserver(scanSoon).observe(document.documentElement, { childList: true, subtree: true });
      connection.open();
      whenReady(scanSoon);
      cache.trim().catch((error: unknown) => console.warn('Old translations could not be removed:', error));
    },
    () => {
      // Without the settings nothing is translated; Enter goes back to Telegram, and the notice says why.
      window.removeEventListener('keydown', holdEnter, true);
      storageNotice = { text: 'Çeviri ayarları okunamadı.', action: reload };
      whenReady(drawNotice);
    },
  );
}
