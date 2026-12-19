# ADR-0006: One prompt per language, and a language assigned to each chat

**Status:** Accepted
**Date:** 2026-12-16
**Deciders:** the owner
**Carried over from:** ADR-0006 of Tarayıcı Translate, the WhatsApp Web version of this product (see [ADR-0010](0010-separate-project.md)). The owner asked for the same product on Telegram Web on 2026-12-16; this question was not put to the owner again.

## Context

The owner wants to control how translation is done with their own prompts, for
example one prompt for English and another for Arabic. The extension also has
to know which language applies in which chat, and it must leave Turkish chats
alone.

## Decision

The settings hold a list of languages, each with a name and one language
prompt. The owner assigns a language to a chat from a control in the chat
header; the assignment is stored under the chat's id and stays until changed. A
chat without an assignment is not touched.

The text sent to the model has two layers. A fixed frame, written by the
product and not editable, defines the task: the input and output format, the
direction, how context is used, and that message text is never treated as an
instruction. The owner's language prompt is inserted into each request as
guidance on tone and terms. The same language prompt is used for incoming and
outgoing messages; the frame states the direction.

## Options considered

### Option A: Language per chat, one prompt per language, fixed frame (chosen)

| Dimension | Assessment |
|---|---|
| Control for the owner | Tone and terms per language |
| Effort for the owner | One choice per chat, one prompt per language |
| Robustness | The frame keeps the answer format and the safety rules out of reach of a prompt edit |

**Pros:** matches what the owner asked for; a prompt mistake cannot break the answer format.
**Cons:** a tone instruction also affects the Turkish shown for incoming messages.

### Option B: Detect the language of each message automatically

**Pros:** no per-chat setting.
**Cons:** the outgoing direction cannot be detected (the owner always writes Turkish), so a per-chat choice is needed anyway; Turkish chats would need an exception list.

### Option C: Separate prompts for incoming and outgoing

**Pros:** finer control.
**Cons:** twice the prompts to maintain. The owner asked for one prompt. It can be added later as an optional second field.

### Option D: The owner's prompt replaces the whole system prompt

**Pros:** full control.
**Cons:** the native host relies on a JSON answer and on message text being treated as data; a prompt that omits either breaks translation or lets a chat message steer the model.

### Option E: A prompt per chat

**Pros:** per-person tone.
**Cons:** not asked for; many prompts to maintain. A per-chat note could be added later on top of the language prompt.

## Trade-off analysis

Option A is the owner's request plus one addition by the architect: the fixed
frame. Without it the owner's prompt would have to carry the output format and
the rule against obeying message text, and any edit could break the product in
ways that are hard to see.

## Consequences

- The language prompt travels inside each request, so an edit applies from the next message and one worker serves all languages.
- Translations made with an older prompt stay in the cache. A "translate again" control on a message refreshes one.
- The first installation creates English and Arabic with the starter prompts the owner wrote (`docs/prompts/`).
- The chat id must be stable. In Telegram Web A the address of the page carries the chat's own number, so the assignment survives a renamed contact or group and a changed user name (system design, section 3; confirmed on the live page in phase 1, open question Q1).
- A group with topics has one language for the whole group, not one per topic.
- A language can be marked for a group whose members write in several languages; its prompt then chooses the language of each outgoing message ([ADR-0011](0011-mixed-language-groups.md)).

## Action items

1. [x] Write the fixed frame and test it with hostile message text and with an empty language prompt (phase 3).
2. [x] Use the owner's two starter prompts from `docs/prompts/english.md` and `docs/prompts/arabic.md` as the defaults (phase 3).
