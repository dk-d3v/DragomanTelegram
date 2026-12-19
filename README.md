# Dragoman — Telegram

The project is called Telegram Translate in its folder, its code and the
registration of its local program (`com.telegramtranslate.host`); Chrome and the
owner see it as Dragoman — Telegram.

A Chrome extension for one Turkish-speaking user, the owner. In a Telegram Web
chat that has a language assigned, it shows a Turkish translation under each
incoming message, and when the owner presses Enter it translates the Turkish
text in the message box into the chat's language and sends it. Translation is
done by the Claude Code command-line program (`claude`) on the owner's
computer, reached through Chrome Native Messaging and a small Node.js program.
Message text goes to Anthropic through `claude`; no names of people go with it.

**Status (2026-12-17):** all five phases of the plan are built and were checked
in the development profile; phases 1 and 3 also by the owner in the everyday
Chrome profile. What was not seen on the live page is listed in
[the system design](docs/system-design.md), section 3. `CLAUDE.md` holds the
working instructions for the coding agent that builds it.

This is the Telegram version of Tarayıcı Translate, the owner's extension for
WhatsApp Web, in `C:\Users\admin\tarayicitranslate`. The two are separate
projects with separate extensions, settings and local programs. This one
started from a copy of that project's code at commit
`403b90de5cbcde156279b41952d9c3e0dadba26a` (branch `phase-5-hardening`,
2026-12-16).

## Requirements

- Windows 11 and Google Chrome 130 or newer.
- Node.js 22 or newer.
- Claude Code (`claude`), installed with Anthropic's native installer, so that
  `claude.exe` is in `%USERPROFILE%\.local\bin` or on the PATH, and logged in
  with your Claude plan. Every
  translation counts against the plan's limits, which Claude Code's other work
  and Tarayıcı Translate share.

## Installation

1. In the project folder, install the build tools and build:

   ```powershell
   npm.cmd ci
   ```

   ```powershell
   npm.cmd run build
   ```

   `npm.cmd` and not `npm`: Windows PowerShell does not run scripts until it is
   allowed to, and `npm` alone would start one.

2. Register the translation program for Chrome, in your own terminal:

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\install.ps1
   ```

   It checks Node.js, Claude Code and the login, tries the program, and writes
   one registry entry for your Windows user. It ends with a green line. It does
   not touch the registration of Tarayıcı Translate.

3. In Chrome, open `chrome://extensions`, switch on **Developer mode**, choose
   **Load unpacked** and select the folder `dist\extension`.
4. Open <https://web.telegram.org/a/>. Use this address, with `/a/`, and keep it
   as your bookmark: `web.telegram.org` alone may open Telegram's other web
   client, Web K, in which the extension only shows a notice.

Keep the project folder where it is: Chrome runs the extension and the program
from its `dist` folder. After moving it, repeat steps 2 and 3.

Only one build with this extension's key can be installed at a time. A copy of
this project in another folder, such as `telegramtranslate_chatgpt`, uses the
same key and the same registration; whichever `install.ps1` ran last is the
one Chrome talks to.

## Use

- **Choose a language.** The list in the header of a chat, a group or a channel, to the left of Telegram's round buttons, switches translation on for that chat. "Çeviri kapalı" leaves the chat alone, and nothing of it is sent for translation. The choice belongs to the chat itself, so it stays when the chat is renamed. A group with topics has one language for all its topics.
- **Incoming messages.** New messages, and the newest 20 when you open the chat, get a Turkish translation under them. Older ones have a "Çevir" button, and the round arrow translates a message again. An edited message is translated again. Translations are kept, so a chat opened again shows them at once. When the sender hid part of a message, its translation stays blurred until you press "Göster".
- **Sending.** Write Turkish and press Enter: the text is translated and sent. Your Turkish text stays visible to you, faint, under the message.

  | Key | What it does |
  |---|---|
  | Enter | Translates and sends, also when the cursor is not in the box |
  | Ctrl+Enter | Sends the text as it is |
  | Shift+Enter | New line |
  | Esc | Cancels a running translation |

  Telegram's own send button sends the text as it is, without translation. If anything goes wrong, nothing is sent: your text stays in the box and the reason stands above it. Members mentioned with @ stay mentioned in the translated message; the translator learns neither their names nor their ids. When you reply to a message, the translator is told which message you are answering.
- **Contest answers.** Off by default; switched on under "Yarışma" on the settings page. It works only in the group International Friendship Chat (IFC) | English Group, and only for questions from Scramble Word Bot. A new question goes to Claude with the model chosen for translation, and the answer is sent as a plain message, without a reply or a mention. A note under the question shows what was sent, or why nothing was sent: the box held your text, the answer did not use the question's letters, the bot had already moved on.
- **Settings.** Click the extension's icon in the Chrome toolbar: the languages and your instructions for each (a language marked "Karma grup" is for a group whose members write in several languages: its instructions choose the language of each message you send, and marking a language with no instructions fills in the built-in ones from `docs/prompts/mixed-group.md`), the model, how many earlier messages go along for context, and the status of every part.

## What this version leaves out

- Telegram's other web client (Web K) and Telegram's desktop and mobile apps.
- Formatting in what you send: bold, italic, links behind text and code blocks become plain text with the same words. A numbered or bulleted list is sent as lines with its numbers or dashes.
- A box that holds something the text cannot carry, such as a table or a custom emoji, is not translated; Enter says so, and Ctrl+Enter sends it as it is.
- Editing a sent message, the caption of a photo or file, scheduled messages and the enlarged message box: there Enter does what Telegram does, without translation.
- Voice messages and text in pictures.
- Telegram's setting "send with Ctrl+Enter": with it on, the extension does not catch Enter and says so in the chat. Keep Telegram's default, "send with Enter".

## Troubleshooting

Start with the **Durum** section at the end of the settings page.

| What you see | What to do |
|---|---|
| "Çeviri programına ulaşılamıyor" or "ulaşılamadı" | Run `scripts\install.ps1` again. If it succeeds, reload the Telegram tab. |
| "Claude Code bu bilgisayarda bulunamadı" | Install Claude Code, then press "Yeniden denetle" on the settings page. |
| "Claude Code'da oturum açın" | Run `claude` in a terminal, log in, then press "Tekrar dene". |
| "Claude kullanım sınırına ulaşıldı" | Wait for the reset of your plan's limit. Ctrl+Enter still sends without translation. Haiku and fewer earlier messages use less. |
| "Telegram sayfası değişmiş olabilir" | Telegram changed its page; the notice names the part that was not found. When it is the message box, the send button or the chat itself, Enter sends without translation until `extension/src/page-adapter.ts` is adapted; for other parts Enter still translates. |
| "Çeviri eklentisi güncellendi" | Reload the Telegram tab. |
| "Telegram, mesajı Ctrl+Enter ile gönderecek biçimde ayarlı" | In Telegram's settings, choose sending with Enter. |
| A notice about Web K | Open <https://web.telegram.org/a/>. |
| No language list in a chat | Reload the tab. |

For a closer look, create an empty file named `log.on` in `dist\host`, close
every Telegram tab and the settings page, and open Telegram again. The program then writes `host.log` there, with times and
error codes and without message text. Delete `log.on` to switch it off.

## Update and removal

After a change of the code: `npm.cmd run build`, then the reload arrow of the
extension in `chrome://extensions`, then reload the Telegram tab.

To remove it, run

```powershell
powershell -ExecutionPolicy Bypass -File scripts\uninstall.ps1
```

and remove the extension in `chrome://extensions`. That also deletes its
settings and stored translations. Tarayıcı Translate is not touched.

## Development

`npm.cmd ci` installs the development packages, `npm.cmd test` runs the unit
tests and `npm.cmd run build` writes `dist/extension` and `dist/host`.

## Documents

| Document | Content |
|---|---|
| [docs/system-design.md](docs/system-design.md) | Requirements, components, the message protocol, what is known about the Telegram page, assumptions and open questions |
| [docs/implementation-plan.md](docs/implementation-plan.md) | The five build phases, what done means for each, and what the owner prepares before phase 1 |
| [docs/adr/](docs/adr/) | One decision record per significant choice, with the alternatives |

Decision records:

| # | Decision |
|---|---|
| [0001](docs/adr/0001-translation-engine.md) | Claude Code on the owner's subscription is the translation engine |
| [0002](docs/adr/0002-native-messaging.md) | Chrome Native Messaging, with a native host of its own |
| [0003](docs/adr/0003-worker-model.md) | Two long-lived `claude` workers, replaced after 20 requests |
| [0004](docs/adr/0004-telegram-integration.md) | The extension works on the page of Telegram Web A through one page adapter |
| [0005](docs/adr/0005-outgoing-flow.md) | Enter translates and sends in one step, and fails closed |
| [0006](docs/adr/0006-prompts-and-chat-language.md) | One prompt per language, and a language assigned to each chat |
| [0007](docs/adr/0007-language-and-tooling.md) | TypeScript, bundled with esbuild, tested with Vitest |
| [0008](docs/adr/0008-browser-storage.md) | Settings, chat languages and the translation cache live in `chrome.storage.local` |
| [0009](docs/adr/0009-development-browser-tool.md) | The coding agent inspects and checks the product with the Chrome DevTools tool |
| [0010](docs/adr/0010-separate-project.md) | A separate project that starts from a copy of Tarayıcı Translate |
