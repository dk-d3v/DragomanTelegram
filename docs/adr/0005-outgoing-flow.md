# ADR-0005: Enter translates and sends in one step, and fails closed

**Status:** Accepted
**Date:** 2026-12-16
**Deciders:** the owner
**Carried over from:** ADR-0005 of Tarayıcı Translate, the WhatsApp Web version of this product (see [ADR-0010](0010-separate-project.md)). The owner asked for the same product on Telegram Web on 2026-12-16; this question was not put to the owner again.

## Context

The owner writes Turkish and the partner must receive the chat language. The
question is what happens between pressing Enter and the message leaving. A
translation can be wrong, late or missing, and a message that has been sent
cannot be reliably taken back.

## Decision

In a chat with a language, Enter locks the message box, translates its text,
replaces the box content with the translation and sends it, with no second key
press. If the translation fails, times out (20 seconds), is cancelled with
Escape, or the box does not hold exactly the translation after the
replacement, nothing is sent and the Turkish text is left in the box with an
error. Ctrl+Enter sends the box content unchanged. Shift+Enter stays a new
line. The Turkish original is kept and shown under the sent message on the
owner's screen. This holds for the main message box only: while the owner edits a sent
message or writes a caption for a file, the extension does not intercept
anything (system design, section 3, "What the interceptor leaves alone").

Telegram Web has its own keyboard setting that chooses between "Enter sends"
and "Ctrl+Enter sends". The flow above is defined for "Enter sends", which is
Telegram's default. With the other setting the extension would change what
both keys mean, so the page self-check reads the setting where it can and the
README tells the owner to keep the default.

## Options considered

### Option A: Automatic send on Enter (chosen by the owner)

| Dimension | Assessment |
|---|---|
| Speed of chatting | One key press per message |
| Risk of a wrong message | A mistranslation goes out unseen |
| Complexity | Medium |

**Pros:** chatting feels normal apart from the delay.
**Cons:** the owner cannot catch a bad translation before it is sent.

### Option B: Preview, then a second Enter to send

| Dimension | Assessment |
|---|---|
| Speed of chatting | Two key presses per message |
| Risk of a wrong message | The owner sees the translation first |
| Complexity | Medium |

**Pros:** safest. This was the architect's recommendation.
**Cons:** slower; the owner may not be able to judge an Arabic translation anyway.

### Option C: A separate translate key, Enter unchanged

**Pros:** the least interference with Telegram.
**Cons:** easy to forget and send Turkish by mistake, which is the failure the owner most wants to avoid.

## Trade-off analysis

The owner preferred fluency over a preview. The design accepts that and removes
the failure that a preview does not address: an untranslated or half-replaced
message being sent. Every doubtful state ends with nothing sent. The Turkish
original under each sent message lets the owner at least see afterwards what
was meant.

## Consequences

- The outgoing interceptor must receive Enter before Telegram does. If the page self-check fails, interception is switched off and Telegram behaves normally, with a visible warning.
- An outgoing request has its own worker ([ADR-0003](0003-worker-model.md)) so it does not wait behind incoming translations.
- While the box is locked the owner cannot type. Escape gives the box back.
- A preview mode can be added later as a per-chat option without changing this flow.
- Telegram saves the text of the message box as a draft on its servers while the owner types. The Turkish text can therefore be stored by Telegram as a draft of that chat, and seen on the owner's other devices, even though it is never sent to the partner. The extension does not change this.
- Telegram lets a sent message be edited. An edit is not translated by the extension in this version; the owner edits the foreign-language text directly.

## Action items

1. [x] Choose and test the method for replacing the box content on the live page (phase 2, open question Q2).
2. [ ] Test the failure cases on the live page, in the test chat ([ADR-0009](0009-development-browser-tool.md)): native host stopped, time limit, Escape, chat switched during translation (phase 2).
