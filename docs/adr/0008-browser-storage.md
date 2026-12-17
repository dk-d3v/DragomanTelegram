# ADR-0008: Settings, chat languages and the translation cache live in `chrome.storage.local`

**Status:** Accepted
**Date:** 2026-12-16
**Deciders:** architect's judgment, open to the owner's objection
**Carried over from:** ADR-0008 of Tarayıcı Translate, the WhatsApp Web version of this product (see [ADR-0010](0010-separate-project.md)). The owner asked for the same product on Telegram Web on 2026-12-16; this question was not put to the owner again.

## Context

The product stores four kinds of data: the settings (languages, prompts, model,
context size), the language assigned to each chat, translations of incoming
messages, and the Turkish originals of outgoing messages. The content script,
the service worker and the options page all need them. The translations and
originals are private chat text.

## Decision

All four are stored in `chrome.storage.local`, with the `unlimitedStorage`
permission. Keys are prefixed by kind (`settings`, `chat:`, `tr:`, `orig:`). The keys of
translations and originals contain the chat id as well as the message id,
because a Telegram message id is unique only inside its chat.
Translations and originals are removed oldest first when their number passes
20,000. Nothing is synchronised to the owner's Google account and nothing is
stored by the native host.

## Options considered

### Option A: `chrome.storage.local` for everything (chosen)

| Dimension | Assessment |
|---|---|
| Complexity | Low: one interface, available in all three parts of the extension |
| Capacity | 10 MB by default, unlimited with the permission |
| Privacy | Stays in the Chrome profile on this computer |

**Pros:** one mechanism; change events let the page react at once when a setting changes.
**Cons:** no queries; removing old entries needs a scan of the keys.

### Option B: IndexedDB for the cache, `chrome.storage.local` for settings

**Pros:** better suited to many records and to removing by age.
**Cons:** two mechanisms; a content script's IndexedDB belongs to the Telegram page's origin, so the cache would have to be reached through the service worker anyway.

### Option C: `chrome.storage.sync` for settings

**Pros:** settings follow the owner to another computer.
**Cons:** prompts and chat names would be copied to Google's servers; small size limits; the native host has to be installed on each computer anyway.

### Option D: Files written by the native host

**Pros:** easy to back up.
**Cons:** private chat text on disk outside the browser profile; every read becomes a message to the native host.

## Trade-off analysis

For one user and a cache of some thousands of short texts, the simplest option
is enough, and it keeps private text in one place. If the cache grows to where
scanning keys is slow, option B can replace the cache part behind the same
functions.

## Consequences

- Removing the extension removes all of its data.
- The data is separate from Tarayıcı Translate's: each extension has its own storage, so the language list and the language prompts are entered once in each.
- Settings are not carried to another computer or Chrome profile. Export and import of the settings as a file is a possible later addition; it is not part of this version.
- The cache limit (20,000) is a constant in the shared folder.

## Action items

1. [x] Implement the storage functions for settings and chat assignments (phase 3).
2. [x] Implement the cache functions with the removal of old entries (phase 4).
