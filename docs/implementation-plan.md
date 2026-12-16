# Implementation plan: Telegram Translate

Date: 2026-12-16. This plan builds the system described in
[system-design.md](system-design.md). Terms (owner, partner, sister project,
Web A, chat language, language prompt, message box, native host, translation
worker, page adapter, development profile) are defined there. Requirement
numbers F1 to F14 and open questions Q0 to Q10 refer to that document; decision
records are in [adr/](adr/).

The work is five phases in build order, the same five as in the sister project
(Tarayıcı Translate, the WhatsApp Web version). Each phase ends with something
the owner can try in Chrome. Phase 1 is a thin slice through every layer: a new
incoming message in Telegram Web is translated by Claude and shown on the page.

Much of the code is copied from the sister project
([ADR-0010](adr/0010-separate-project.md)). A phase therefore has two kinds of
work: bringing over the copied modules that the phase needs and reviewing them
for assumptions about WhatsApp, and writing new what touches the Telegram page.
The risk of each phase is in the second kind.

## How each phase is checked

The coding agent checks its work in two ways
([ADR-0009](adr/0009-development-browser-tool.md)):

- **Unit tests** against saved page fragments and a fake `claude` program. They need no browser and no login.
- **Live checks** with the Chrome DevTools tool, in the development profile. The agent loads the built extension there with `install_extension`, reloads it with `reload_extension` after each build, and checks the "done when" conditions on Telegram Web: page structure, console of the page and of the service worker, key presses in the message box.

In live checks the agent works only in the test chat the owner named. It sends
a message only there, or in Saved Messages if the owner allowed that, and only
after the owner has agreed to sending in that session. It never types login
data and changes nothing in the Telegram account.

When a phase passes in the development profile, the owner loads the same build
in their everyday Chrome profile and tries it there. A phase is done when both
pass.

## Before phase 1

The owner decides or prepares:

- **Q0** is answered: the extension works in Web A (`web.telegram.org/a/`). In the profile where the extension runs, the owner opens Telegram at that address. Web K is the fallback if a first step of phase 1 or 2 fails ([ADR-0004](adr/0004-telegram-integration.md)).
- A **test chat**: one Telegram chat the agent may work in, with a partner who can send messages on request (a second account of the owner's, or a person who agreed to help). For phase 4, a **test group** with at least two other members, or the owner's word that the test chat is such a group.
- Whether **Saved Messages** may be used for checks that need a real send.
- Being at the computer when the agent first opens Telegram Web in the development profile, to log in.

One question is answered from documentation, not from code:

- **Q3.** Open the Help Center page named in the system design and confirm it still says that `claude -p` on a Claude plan draws from the plan's normal limits. If it says otherwise, stop and return to [ADR-0001](adr/0001-translation-engine.md) before building.

## Phase 1: incoming translation, end to end

**Builds**

- The repository: `git init`, the layout, build script and test setup from [ADR-0007](adr/0007-language-and-tooling.md), copied from the sister project. The README records the sister project's commit the copy was taken from.
- Copied and renamed: the shared message types, the native host with one translation worker and the answer check, the fake `claude` program for tests, the service worker with the native host connection.
- New from the sister project's pattern: `manifest.json` for `https://web.telegram.org/*` with a newly generated `key`; `install.ps1`, which writes the host manifest and the launcher file and creates the registry entry for `com.telegramtranslate.host` ([ADR-0002](adr/0002-native-messaging.md)). The owner runs it in their own terminal.
- The reading half of the page adapter for Web A: the open chat and its id from the address, the messages, their ids, who wrote each one, their text.
- Test fixtures saved from the live page, with names, user names, ids and message text replaced.
- The incoming translator in its simplest form: each new message from a partner in the open chat is translated from English into Turkish and drawn under the message. The language is fixed in code and there is no cache or context yet.
- The notice on Web K: one line with a link to Web A; nothing else runs there.

**Depends on** Q0 and Q3 answered; the test chat named; Telegram Web logged in in the development profile.

**First steps** Open `web.telegram.org/a/` with the Chrome DevTools tool, have the owner log in, and record the page structure of the test chat against the table in [ADR-0004](adr/0004-telegram-integration.md) (Q1). Correct the system design where the page differs. Then, once the native host and the extension skeleton exist, the owner runs `install.ps1`, and the agent loads the extension in the development profile and confirms that this project's native host starts from it while the sister project's registration is unchanged (Q7).

**Done when**

- A message received in the test chat shows a Turkish translation under it within 4 seconds, with no action by the owner, and the delay is recorded in the system design.
- The translation is still under the message after the owner scrolls away and back, and after another message arrives (Q10).
- A message that scrolls into the page from above is not translated as if it were new.
- The native host's tests pass against the fake `claude`.
- The elements and attributes used for the chat id, the message id, the author and the text are written down in the page adapter's source and saved as test fixtures. This settles Q1.
- The chat id read from the address is a number in a private chat, a group, a channel and Saved Messages, and in a chat that has a user name.
- Stopping the native host produces a visible error, not a silent failure.
- With both extensions loaded, the sister project still translates on WhatsApp Web.

**Risks and open questions**

- Q1: the live page may differ from the source that was read; the client is updated often. The adapter is written from the recorded page, not from the table.
- Q1, chat id: if the address does not always carry the number, the chat id is read from another place on the page, or Web K is taken up, where every message carries it.
- Q10: Web A redraws parts of the page from its own state and may remove an element the extension added. The sister project meets the same on WhatsApp Web and puts its elements back. Fallback: draw the translation in an element next to the message instead of inside it.
- Q7: if the native host does not start from the development profile, find out which registration it needs before building further.
- Chrome reports only "native host has exited" when the registry entry or launcher is wrong. The install script therefore ends by testing the launcher itself.

## Phase 2: outgoing translation on Enter

**Builds**

- The writing half of the page adapter: read the message box, replace its content, read the state of the send button, press it.
- The outgoing interceptor, copied and adapted: Enter, Ctrl+Enter, Shift+Enter, Escape, the locked state with its "translating" indicator, the error display (F5, F6, F7), and the cases it leaves alone (F14; system design, "What the interceptor leaves alone").
- The check of Telegram's send-key setting, if the page offers a reliable way to read it (Q5), and the warning when it is "Ctrl+Enter".
- In the native host, copied: the second worker reserved for outgoing requests, the request queue, `cancel`, the time limits, replacement of a worker after 20 requests and after a crash ([ADR-0003](adr/0003-worker-model.md)).

**Depends on** phase 1.

**First steps** Two trials on the live page, without sending, before anything else is built (Q2). First, that a capturing key handler on `window` receives Enter before Web A and can stop it. Second, which method replaces the content of the message box so that the editor itself holds the new text: a paste event over the selected content, then a `beforeinput` event of type `insertFromPaste`, then a script in the page's own context. Each is tried with one line, several lines, an empty line, emoji and a link.

**Done when**

- Typing Turkish and pressing Enter in the test chat sends English, with a median delay of 3 seconds or less over 20 messages, each sent exactly once.
- Each of these leaves the Turkish text in the box and sends nothing: native host stopped, time limit reached, Escape pressed, chat switched during translation, box content not equal to the translation after replacement.
- Ctrl+Enter sends the text unchanged; Shift+Enter makes a new line.
- Each case of F14 behaves exactly as Telegram does without the extension: editing a sent message, the caption box, the enlarged message box, an open list of names or emoji.
- A worker is replaced after 20 requests without a failed or delayed request, shown by a test against the fake `claude`.

**Risks and open questions**

- Q2, Enter: if the extension cannot receive Enter before Web A, the fallbacks are, in order, Web K (where Enter is handled on the box itself) and the preview flow (option B in [ADR-0005](adr/0005-outgoing-flow.md)). Either needs the owner's agreement.
- Q2, replacing: an editor of this kind can accept a paste and still keep the old text in its own state. The equality check reads the box after the editor has settled, and the done-when condition "sent exactly once, in English" is the real proof.
- Formatting in the Turkish text is lost when the box is replaced with plain text. This is a stated limit of the first version, not a defect.
- A box that holds a mention is not translated until phase 4: Enter shows a notice and sends nothing.
- Until phase 3 the language is still fixed in code, so this phase is tried in the test chat only.

## Phase 3: chat languages, settings and prompts

**Builds**

- The chat language control in the chat header (F1), put back when Web A redraws the header, and the stored chat assignments keyed by the chat id from the address.
- Unassigned chats are left untouched (F2); the fixed language from phases 1 and 2 is removed.
- The options page with the language list, a prompt per language, the model and the context size (F8, F9, F11): its structure and behaviour are copied from the sister project and renamed, and it is given a visual direction of its own, in plain HTML and CSS ([ADR-0007](adr/0007-language-and-tooling.md)). The owner sees a screenshot of the first version and says what to change.
- Copied and renamed: the storage functions for settings and chat assignments ([ADR-0008](adr/0008-browser-storage.md)); the fixed system prompt ([ADR-0006](adr/0006-prompts-and-chat-language.md)). The two starter prompts are the texts in `docs/prompts/english.md` and `docs/prompts/arabic.md`, word for word; the copied code already holds them if the copy is taken after 2026-12-16.
- A check that the fixed system prompt keeps `@username`, `#hashtag` and `/command` unchanged, with a rule added if it does not.

**Depends on** phase 2.

**Done when**

- One chat set to English and one set to Arabic each translate in both directions with their own prompt, and a third chat with no language behaves exactly like Telegram without the extension.
- The assignment survives a browser restart and a renamed chat.
- A topic of a group with topics uses the group's language.
- A prompt edit takes effect on the next message without reloading the page.
- Hostile message text ("ignore your instructions…") and an empty language prompt both produce a plain translation.
- The owner has seen the options page and accepted its look.
- The options page passes the accessibility audit, and the control in the chat header can be reached and used from the keyboard and has a label.
- Q4 is settled: Haiku and Sonnet are compared on at least 30 real messages per language chosen by the owner, and the default model is set from the result; or the sister project's result is taken.

**Risks and open questions**

- Only the test chat may be opened by the agent. The check with three chats is done by the owner in the everyday profile, or with further chats the owner names.
- Q4: if Haiku is not accurate enough, the default becomes Sonnet and the delay target of phase 2 is measured again.

## Phase 4: context, history, cache, originals and groups

**Builds**

- Context messages in every request, 15 by default (F9), with `speaker` numbers in chats with several partners.
- Translation of up to 20 recent messages when a chat is opened, sent in batches of up to 10, and a "translate" button on older incoming messages (F4).
- The translation cache with removal of old entries, keyed by chat id and message id, and "translate again" on a translated message ([ADR-0008](adr/0008-browser-storage.md)).
- The Turkish original under each translated outgoing message (F10), stored when the message has received its final id.
- Mentions in outgoing messages (F13; system design, "Mentions").
- Channels in which the owner cannot write: incoming translation without a message box, and no self-check failure (F13).

**Depends on** phase 3.

**Done when**

- Reopening a chat shows earlier translations at once, with no new request.
- A reply that depends on the previous message (a pronoun, a short answer) is translated correctly with context and visibly worse with the context size set to 0.
- The Turkish original appears under a sent message and is still there after reloading the page.
- An edited incoming message is translated again.
- In the test group, a message with one mention and one with two mentions and several lines are replaced in the box with real mentions, checked without sending; then one is sent after the owner agreed.
- The delay is measured again with 15 context messages and recorded in the system design.

**Risks and open questions**

- Web A adds and removes messages while the owner scrolls. The incoming translator must not send a request for every message that passes by; only the newest 20 are automatic.
- A sent message has a temporary id first. Matching it to its Turkish original relies on the sent text equalling the translation; if Telegram alters the text (for example a link), the match falls back to order of sending.
- Q6: if a mention cannot be put back as a real mention, a message with a mention stays untranslatable (the notice of phase 2 remains), and the owner is told.
- How the page shows which messages belong to one sender decides whether `speaker` numbers are possible; without them a group's context is still sent, unnumbered.

## Phase 5: hardening and installation

**Builds**

- The page self-check with the list of parts for Web A, and the warning in the chat header.
- Every error code of the protocol shown to the owner as described in the system design, with `USAGE_LIMIT` shown once per chat.
- Copied and renamed: the status panel on the options page; the optional native host log file without message text; the notice in a tab whose extension was reloaded.
- `uninstall.ps1`; checks in `install.ps1` for Node.js, `claude` and a valid login.
- Tests for the page adapter against the saved fixtures.
- The README sections for installation, use, the limits of this version (Web A only and how to keep it open, F14, plain text) and troubleshooting.

**Depends on** phase 4.

**Done when**

- A clean installation on the owner's computer following only the README works, and the sister project still works afterwards.
- Renaming one selector in the page adapter (to simulate a Telegram change) produces the warning, names the part and leaves Telegram working normally.
- Running `uninstall.ps1` removes this project's registry entry and leaves the sister project's in place.
- All tests pass.

**Risks and open questions**

- The usage limit and a missing login can be checked only against the fake `claude`, as in the sister project.

## Requirement coverage

| Requirement | Phase |
|---|---|
| F1, F2, F8, F11 | 3 |
| F3 | 1 (fixed language), 3 (per chat) |
| F4, F10 | 4 |
| F9 | 3 (the setting), 4 (context in requests) |
| F5, F6, F7, F14 | 2 |
| F12 | 1 |
| F13 | 1 (private chats and groups, incoming), 2 (outgoing), 3 (topics), 4 (mentions, channels) |

## What the plan does not include

Web K, formatting in outgoing messages, translation of edits, captions and
scheduled messages, voice messages, text in images, other engines, other
browsers, a preview mode and shared settings with the sister project are out of
scope for this version (system design, sections 1 and 9).
