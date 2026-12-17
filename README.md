# Telegram Translate

A Chrome extension for one Turkish-speaking user, the owner. In a Telegram Web
chat that has a language assigned, it shows a Turkish translation under each
incoming message, and when the owner presses Enter it translates the Turkish
text in the message box into the chat's language and sends it. Translation is
done by the Claude Code command-line program (`claude`) on the owner's
computer, reached through Chrome Native Messaging and a small Node.js program.

**Status (2026-12-17):** phase 1 of the plan is done, checked in the development
profile and by the owner in the everyday Chrome profile: while a chat is open, each new message of a partner is translated from
English into Turkish, in every chat, with nothing stored. Phase 2 is done:
Enter translates the message box and sends it. Phase 3 is done, also tried by the owner in the everyday profile: each chat gets
its language from a control in the chat header, a chat without one is left
alone, and the options page holds the languages, their prompts, the model and
the number of earlier messages. Phase 4 is done in the development profile:
requests carry the earlier messages as context with every name hidden, the
newest 20 messages are translated when a chat opens and older ones on request,
translations are stored, and a sent message shows its Turkish original. `CLAUDE.md` holds the working instructions for the coding agent that builds it.

This is the Telegram version of Tarayıcı Translate, the owner's extension for
WhatsApp Web, in `C:\Users\admin\tarayicitranslate`. The two are separate
projects with separate extensions, settings and local programs. This one
started from a copy of that project's code at commit
`403b90de5cbcde156279b41952d9c3e0dadba26a` (branch `phase-5-hardening`,
2026-12-16).

The extension works in Telegram Web A (`web.telegram.org/a/`) only, not in the
second web client at `web.telegram.org/k/`.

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

## Development

`npm ci` installs the development packages, `npm test` runs the unit tests and
`npm run build` writes `dist/extension` and `dist/host`. After the first build,
`scripts/install.ps1` registers the native host for Chrome.

Installation, use and troubleshooting are written in phase 5 of the plan.
