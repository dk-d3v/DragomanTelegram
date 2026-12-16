# ADR-0010: A separate project that starts from a copy of Tarayıcı Translate

**Status:** Accepted
**Date:** 2026-12-16
**Deciders:** a separate project: the owner; how the code is carried over: architect's judgment, open to the owner's objection

## Context

The owner already uses Tarayıcı Translate, a Chrome extension that translates
chats on WhatsApp Web. Its source is in `C:\Users\admin\tarayicitranslate`. On
2026-12-16 the owner asked for the same product on Telegram Web
(`web.telegram.org`), as a separate project.

Most of Tarayıcı Translate does not depend on the chat site. Its native host,
message protocol, settings, options page, translation cache, incoming
translator and outgoing interceptor work on a small interface, the page adapter,
and only the module behind that interface knows WhatsApp's page. The parts tied
to WhatsApp are the page adapter, the drawing of translations into the page,
the handling of mentions, the saved page fragments used as test fixtures, and
the address in `manifest.json`.

On 2026-12-16 Tarayıcı Translate was on its branch `phase-5-hardening`, with
all five phases built and some checks still open (the comparison of Haiku and
Sonnet, the trial of later phases in the owner's everyday Chrome profile).

## Decision

Telegram Translate is its own repository in `C:\Users\admin\telegramtranslate`,
with its own extension, extension id, native host, settings and documents. It
starts from a copy of the site-independent source of Tarayıcı Translate, taken
once at the commit that is current when phase 1 begins and recorded in the
README. After the copy the two projects change independently. The parts tied to
the chat site are written new for Telegram Web.

## Options considered

### Option A: Separate repository, started from a copy (chosen)

| Dimension | Assessment |
|---|---|
| Effort to start | Low: the copied parts already work and have tests |
| Independence | Complete |
| Cost of a later fix | A fix to shared logic is made twice, by hand |
| Fit with the owner's request | Exact |

**Pros:** the proven parts are reused on the first day; neither product can break the other; each can follow its site's changes at its own pace.
**Cons:** the copies drift apart; a bug found in one has to be remembered for the other.

### Option B: One extension that supports both sites

| Dimension | Assessment |
|---|---|
| Effort to start | Medium: a second page adapter and a choice of adapter by address |
| Independence | None: one build, one version |
| Cost of a later fix | Made once |
| Fit with the owner's request | Against it |

**Pros:** one settings page, one language list and one set of language prompts for both sites; one native host and two `claude` workers instead of four; no duplicated code. On technical grounds alone this is the stronger design.
**Cons:** not what the owner asked for; work on Telegram would happen inside a product that is still being tried in the everyday profile; a page change on either site needs a release of the whole extension.

### Option C: Separate repositories with a shared package for the common code

| Dimension | Assessment |
|---|---|
| Effort to start | High: the common code has to be extracted from Tarayıcı Translate first |
| Independence | Partial: both depend on the package's version |
| Cost of a later fix | Made once, then taken up by both |

**Pros:** no duplicated logic while keeping two extensions.
**Cons:** a third thing to version and build for a one-person tool; requires restructuring a project that is not finished being checked.

### Option D: Separate repository, written from the design documents without copying code

**Pros:** no hidden WhatsApp assumptions carried along.
**Cons:** rebuilds and re-tests a native host and a protocol that already work, for no gain.

## Trade-off analysis

The owner decided on a separate project, which rules out option B; it is
recorded because it would halve the processes and the settings to maintain, and
the owner may want to merge the two later. Between A, C and D the question is
how much machinery a shared code base is worth for one user and two small
extensions. A copy costs a second fix now and then. A shared package costs a
restructuring today and a release step forever. The copy is the cheaper trade
at this size.

## Consequences

- The names in the copied code are changed where they name the site or the product: the product name, the native host name `com.telegramtranslate.host`, the extension key, the page address in `manifest.json`.
- Copied code is read for WhatsApp assumptions before it is trusted. Known ones: the chat id built from the chat title, message ids used as cache keys without the chat id, mentions pasted in WhatsApp's copy format, the send button found by an icon title.
- The owner enters the languages and language prompts again in this extension. Export and import of settings is not part of this version.
- A fix to copied logic in one project is offered to the other by hand. Each project's README names the other.
- If the owner later wants one product, option B is reachable: the page adapter interface is the same in both.

## Action items

1. [x] Record the commit of Tarayıcı Translate that the copy was taken from in the README (phase 1).
2. [x] Rename the product, the native host and the extension key in the copied files (phase 1).
3. [ ] Review each copied module for WhatsApp assumptions when the phase that uses it starts (phases 1 to 4).
