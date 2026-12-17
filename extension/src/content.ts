import { keepButtonKeys } from './action-button.ts';
import { ChatLanguages } from './chat-languages.ts';
import { ComposeView } from './compose-view.ts';
import { drawLanguageControl, removeLanguageControl } from './language-control.ts';
import { IncomingTranslator } from './incoming-translator.ts';
import { MessageView } from './message-view.ts';
import { showNotice, type Notice } from './notice.ts';
import { Originals } from './originals.ts';
import { recordPageProblem } from './diagnostics.ts';
import { OutgoingInterceptor } from './outgoing-interceptor.ts';
import { PageCheck } from './page-check.ts';
import { isNeededForSending, TelegramPage } from './page-adapter.ts';
import type { Language } from './settings.ts';
import { TranslationCache } from './translation-cache.ts';
import { WorkerConnection } from './worker-connection.ts';

const SCAN_DELAY_MS = 50;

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
  let connectionNotice: Notice | null = null;
  let sendKeyNotice: Notice | null = null;
  let storageNotice: Notice | null = null;
  let limitNotice: Notice | null = null;
  let pageNotice: Notice | null = null;
  /** A chat without a language needs no word about translating. */
  const drawNotice = () => {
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
  const wording = ({ name, prompt }: Language) => ({ language: name, prompt, model: chats.settings.model });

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

  const translator = new IncomingTranslator({
    page,
    view,
    cache,
    language: currentLanguage,
    contextSize: () => chats.settings.contextSize,
    onLimit: (detail) => {
      const text = `Claude kullanım sınırına ulaşıldı${detail ? ` (${detail})` : ''}. Çevirmeden göndermek için Ctrl+Enter'a basın.`;
      limitNotice = detail === null ? null : { text };
      drawNotice();
    },
    send: (items, language, context) =>
      connection.request({ type: 'translate', priority: 'incoming', direction: 'toOwner', ...wording(language), context, items }),
  });

  const interceptor = new OutgoingInterceptor({
    window,
    page,
    view: new ComposeView(page),
    // While a part that sending needs is missing, Enter is left to Telegram, and the notice says so.
    language: () => (pageCheck.problem?.some(isNeededForSending) ? null : currentLanguage()),
    context: () => page.contextBefore(null, chats.settings.contextSize),
    translate: (text, language, context, signal) =>
      connection.request({ type: 'translate', priority: 'outgoing', direction: 'toPartner', ...wording(language), context, items: [{ key: 'box', text }] }, signal),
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
      connection.check();
      drawControl();
      // A tab whose extension was replaced can no longer translate; its notice asks for a reload.
      if (!connection.isOutdated) {
        translator.scan();
        originals.scan();
      }
      interceptor.checkChat();
      pageCheck.scan();
      drawNotice();
    }, SCAN_DELAY_MS);
  }

  chats.load().then(
    () => {
      new MutationObserver(scanSoon).observe(document.documentElement, { childList: true, subtree: true });
      connection.open();
      scanSoon();
      cache.trim().catch((error: unknown) => console.warn('Old translations could not be removed:', error));
    },
    () => {
      storageNotice = { text: 'Çeviri ayarları okunamadı.', action: reload };
      drawNotice();
    },
  );
}
