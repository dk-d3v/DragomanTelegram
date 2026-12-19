# ADR-0011: A language can stand for a group whose members write in several languages

**Status:** Accepted
**Date:** 2026-12-19
**Deciders:** the owner asked for the option; its form is the architect's judgment, open to the owner's objection

## Context

ADR-0006 gives each chat one language. The fixed frame names that language in
every request as `translateInto`, and it says that the owner's language prompt
may narrow how that language is written but never replaces it. The sister
project added that rule after Haiku answered some sentences in the language of
the message instead of the target.

The owner chats in public groups whose members write English, Arabic, Russian,
Persian, Spanish, Chinese, German, Indonesian and more. For such a group the
owner wrote a language prompt that chooses the language of each outgoing
message from the context: the partner the message replies to, the person it
names, or the language most partners write. With one language name in
`translateInto` that prompt contradicts the frame, and which of the two the
model follows is not predictable. The system design had listed "several
languages in one group" as out of scope for the first version.

## Decision

A language in the settings can be marked "Karma grup" (`mixed: true`). The
owner assigns it to a group like any other language, and its prompt is the
owner's rules for choosing the language.

A request for such a language carries `"mixed": true`. The native host then
names no language for the partners:

- outgoing: `"translateInto": "chosen by the guidance"`;
- incoming: `"from": "several languages"`, translating into Turkish as before.

The extension carries the owner's prompt for such a group, kept in
`docs/prompts/mixed-group.md` and copied word for word into
`extension/src/settings.ts` as `MIXED_PROMPT` (a unit test checks they match).
When a language is marked "Karma grup" and its prompt is empty, the options
page fills in that prompt; where the owner's own prompt stands, it is never
overwritten, and a "Hazır talimatı yaz" button offers the built-in one. Taking
the mark off before the filled prompt was edited empties it again (owner's
choice, 2026-12-19).

The fixed frame says that "chosen by the guidance" is the one case in which
the guidance chooses the language, and that each item is still written in one
language. For every other language the rule that guidance never replaces the
target stays as it was.

## Options considered

### Option A: A mark on the language, the frame allows the choice only then (chosen)

**Pros:** no contradiction between frame and prompt; chats with one language keep their guard; the owner's existing prompt works as written.
**Cons:** the language of an outgoing message rests on the owner's prompt and the model's reading of the context, and nothing checks it.

### Option B: Leave the frame as it is and write the rules into the prompt

**Pros:** no code.
**Cons:** the contradiction stays; the result depends on the model and on the name of the language.

### Option C: Detect the language of each partner in the extension and send it as the target

**Pros:** the target is named in every request again.
**Cons:** needs a language detector in the extension or a first request to the model; still has to decide whom a message answers, which the context and the reply mark already let the model judge.

### Option D: Ask the owner for the language of each outgoing message

**Pros:** the owner decides.
**Cons:** the owner cannot read most of these languages and wants Enter to send.

## Consequences

- The language of an outgoing message in a mixed group is not checked before it is sent. The owner's prompt and the context are all the model has: the reply mark (`repliedTo`, see the system design) and the numbers that tell partners apart are its strongest hints.
- A cached incoming translation does not depend on the mark, so turning the mark on or off keeps the cache.
- The name of a mixed language is shown in the chat header like any other but is not sent to the model as a language.

## Checked live

2026-12-19, in a public group with English and Chinese speakers, with Opus,
the owner's mixed-group prompt and the send held back on the page. The request
carried `"mixed": true`, the 10,277-character prompt and the reply mark. The
same Turkish sentence, as a reply:

- to a Chinese message: written in Chinese;
- to "okay" from the partner whose other messages are Chinese: Chinese, as the
  prompt's rule for a partner who writes in more than one language asks;
- to an English message from an English-writing partner: written in English.

Three replies are a smoke test, not the measurement the action item below asks for.

## Action items

1. [x] The mark in the settings, the protocol, the native host and the frame, with unit tests (2026-12-19).
2. [ ] Measure with Opus and Haiku, on example groups, how often the chosen language is the right one.
