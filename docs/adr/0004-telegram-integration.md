# ADR-0004: The extension works on the page of Telegram Web A through one page adapter

**Status:** Accepted
**Date:** 2026-12-16
**Deciders:** working on the visible page: carried over from ADR-0004 of Tarayıcı Translate; the choice of Web A: the architect. On 2026-12-16 the owner first chose Web K, then left the choice to the architect with the words "whichever is more advantageous".

## Context

The product has to read incoming messages, draw text under them, read the
message box, replace its content and send. Telegram offers several ways to
reach a person's chats, and `web.telegram.org` itself is two different
programs:

- **Web A**, at `web.telegram.org/a/`, source `github.com/Ajaxy/telegram-tt`.
- **Web K**, at `web.telegram.org/k/`, source `github.com/morethanwords/tweb`.

Both are official and both show the same account. Which one opens at
`web.telegram.org/` is remembered in the browser (local storage key
`kz_version`, value `Z` for Web A or `K`); the first time, Telegram's server
picks one, and in six trial requests on 2026-12-16 it answered A twice and K
four times. Each client has a menu entry to switch to the other.

The two clients have different page structures, so a page adapter written for
one does not work on the other. Their source was read on 2026-12-16 (Web A at
commit `37a8b9b`, version 13.0.6; Web K at commit `e37907d`, version 2.3 (691)).
Nothing was tried on a live, logged-in page. What the source shows:

| | Web A | Web K |
|---|---|---|
| Open chat in the address | `#<chat id>`, always a number; a topic or thread adds `_<thread id>` | `#@username` when the chat has a user name, otherwise `#<chat id>` |
| Message element | `div.Message` with `data-message-id` and `data-testid="message"` | `div.bubble` with `data-mid` and `data-peer-id` |
| Who wrote it | class `own` on the owner's messages | classes `is-out` and `is-in` |
| Message text | `.text-content` | `div.message` |
| Edited message | class `was-edited` | an icon inside the time |
| Message box | `div#editable-message-text`, `data-testid="message-input"` | `div.input-message-input` |
| Send button | `Button.main-button` with class `send`, `edit`, `record`, `schedule` or another state | `.btn-send` with the state as a class |
| Where Enter is handled | a capturing key handler on the wrapper of the box, and one on `document` | a handler of the editor on the box itself |
| "Enter sends" or "Ctrl+Enter sends" | setting `messageSendKeyCombo`, default Enter | setting `sendShortcut`, default Enter |
| Message list | only a window of 80 to 120 messages is on the page | messages off screen are removed |

In both clients the message box is a ProseMirror editor (through the Tiptap
library), not a plain editable element. Text written straight into its elements
is not taken up by the editor; both editors read `text/plain` and `text/html`
from a paste event.

Correction from the live page, 2026-12-16: the served page of Web A has no
`data-testid` attributes. The sturdier markers are the ids
(`#editable-message-text`), `data-message-id` and `data-list-key`. The chat id
in the address is a number for a chat with a user name, as the source says.

Seen on the live page of Web A, 2026-12-19, in Saved Messages: while the owner
replies to a message, the composer holds `.ComposerEmbeddedMessage.open` with
`.embedded-left-icon .icon-reply` (a reply with a quote adds `.icon-quote`).
Its `.embedded-text-wrapper` shows the replied text with line breaks and emoji
images, cut to about 256 characters with "…"; for a quote it shows only the
quoted part. `.embedded-sender` holds the sender's name ("Reply to quote by …"
for a quote). The panel carries no message id, and the replied message has no
mark in the list, so the extension finds it by its text. Cancelling the reply
removes the panel from the page.

## Decision

The extension works as a content script on the visible page of **Web A**. It
reads message elements and the message box from the page, and it sends by
putting text into the box the way a paste does and pressing Telegram's own send
button. Every selector and every assumption about the page lives in one module,
the page adapter, behind the same small interface as in Tarayıcı Translate
(open chat and its id, messages, box content, replace box content, send). The
adapter runs a self-check and, when a part of the page is missing, the
extension stops intercepting Enter in that tab and names the missing part.

On `web.telegram.org/k/` the extension changes nothing and shows one small
notice that it works in Web A, with a link to `web.telegram.org/a/`.

The choice rests on source code, not on the live page. The first steps of
phases 1 and 2 test the three points it depends on (the chat id in the address,
receiving Enter first, replacing the box content). If one of them fails on
Web A, the adapter is written for Web K instead. Nothing outside the page
adapter, its fixtures and this record changes in that case.

## Options considered

### Which way into Telegram

#### Option A: A content script on the web client's page, through one adapter (chosen)

| Dimension | Assessment |
|---|---|
| Complexity | Medium |
| Stability | Breaks when the client changes its page structure; repair is confined to one file |
| Account risk | Low: nothing happens that a person could not do by hand |
| Fit | The same product as on WhatsApp Web, inside the Telegram the owner already uses |

**Pros:** the design, the code and the working method of Tarayıcı Translate carry over; the client's source is public, so a selector can be looked up and a page change traced to a commit.
**Cons:** selectors need maintenance; the clients are updated often.

#### Option B: Hook the web client's internal state or its connection to Telegram

**Pros:** exact data without reading the page; sending without touching the box.
**Cons:** code injected into the page's own script context; breaks silently on client updates; far more than this product needs.

#### Option C: A separate program that logs in to the owner's account through Telegram's API (TDLib or an MTProto library)

| Dimension | Assessment |
|---|---|
| Complexity | High: it is a second Telegram client, with its own login and its own user interface or a way to show results in the web client |
| Stability | High: the API is documented and versioned |
| Account risk | Low when used for one's own account, with an `api_id` registered by the owner |

**Pros:** independent of the page structure; works for every chat without the page being open.
**Cons:** the owner asked for the same product in the web client, not a new client; translations would have to be shown somewhere; a full account session held by a home-made program.

#### Option D: A bot through the Bot API

Rejected: a bot cannot read the owner's private chats or send as the owner.

#### Option E: Telegram's built-in translation

Both web clients can translate a message, and a whole chat for Premium
accounts. Rejected as a replacement: it translates incoming messages only, uses
Telegram's own translator without the owner's language prompts or chat context,
and does nothing for outgoing messages, which is the half the owner needs most.
It stays available next to the extension.

### Which web client

#### Option 1: Web A only (chosen)

**Pros:** the chat id in the address is always the chat's number, so a chat's language survives a changed name or user name; messages and the message box carry `data-testid` attributes, which are less likely to change than style classes; an edited message and the state of the send button are plain classes.
**Cons:** Enter is handled by capturing handlers, so the extension has to receive the key on the window before them, which is to be shown on the live page (Q2); the owner has to use Web A.

#### Option 2: Web K only

**Pros:** each message carries the chat's number (`data-peer-id`); Enter is handled on the box itself, so receiving it first is straightforward.
**Cons:** the address shows a user name instead of the number when the chat has one, so the chat id has to come from the page content, and a chat that shows no message yet needs another place to read it from; no attributes made for finding elements, so the selectors rest on style classes.

#### Option 3: Both clients, one adapter each

**Pros:** works whichever client opens.
**Cons:** twice the part of the product that breaks most often, with two sets of fixtures and two live checks for every phase. Switching client is one click for the owner.

## Trade-off analysis

Options B and C give cleaner data at the price of either a hidden kind of
failure or a different product. For a personal tool the adapter approach is the
cautious choice: when it breaks, the owner sees a warning and normal Telegram
behaviour returns.

Between the clients, both are workable, and the difference is not large. It
is decided by which weakness is easier to live with.

Web A's weakness is that it handles Enter in capturing handlers. A handler on
the window still comes before them, and this is the same situation the sister
project met on WhatsApp Web, where a handler on the window receives Enter
first. Web A is also built like WhatsApp Web, as a page redrawn from the
program's own state, and the sister project draws its translations into such a
page without trouble. So Web A's risks are ones this code base has already
handled once.

Web K's weaknesses are new ones. The address cannot serve as the chat id, the
chat's number has to be found in the page content, and where it stands when no
message is shown is unknown. Its elements are found by style classes only, with
no attributes made for the purpose, so a restyling can break the adapter.

Web A is chosen because its chat id is always available and its markers are
sturdier, and because its risks are known ones. Web K stays the fallback: what
it does better, the handling of Enter, is exactly what would have failed if
Web A has to be given up.

## Consequences

- The page structure is recorded from the live page before the adapter is written. The table above comes from source code and is a starting point, not a record of the page (Q1, Q2).
- Saved copies of the relevant page parts become test fixtures, with names, user names, ids and message text replaced.
- The owner uses Web A in the profile where the extension runs. The README says how to switch and how to keep it (`web.telegram.org/a/` as the bookmark).
- The extension will need small repairs from time to time. The commit history of `telegram-tt` shows what changed.
- Telegram's terms were not read for this decision. Telegram publishes its web clients' source and permits third-party clients; that a content script which reads the page and types on the owner's key press is acceptable is the architect's reading.
- Telegram's own translation should stay off in chats that have a chat language. If it replaces the text of a message, the extension would translate the replaced text.
- A switch to Web K after phase 1 has started costs the page adapter and its fixtures written so far, and needs the owner's agreement.

## Action items

1. [x] Choose the web client (Q0). Web A, by the architect on the owner's instruction, 2026-12-16.
2. [x] With the Chrome DevTools tool, in the test chat of the development profile ([ADR-0009](0009-development-browser-tool.md)), record the elements for the chat header, messages, message ids, message box and send button, and compare them with the table above (phase 1).
3. [x] Save anonymised page fragments as test fixtures (phase 1).
4. [x] Show on the live page that a key handler on the window receives Enter before Web A's own handlers (first step of phase 2).
