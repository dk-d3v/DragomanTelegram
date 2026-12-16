# ADR-0009: The coding agent inspects and checks the product with the Chrome DevTools tool

**Status:** Accepted
**Date:** 2026-12-16
**Deciders:** the owner, in Tarayıcı Translate
**Carried over from:** ADR-0009 of Tarayıcı Translate, the WhatsApp Web version of this product (see [ADR-0010](0010-separate-project.md)). The owner asked for the same product on Telegram Web on 2026-12-16; this question was not put to the owner again. The rules for the Telegram account are new.

## Context

Two parts of the design depend on the live Telegram Web page and cannot be
settled on paper: which parts of the page give the chat id, the message id and
the author of a message (system design, open question Q1), and how the content
of the message box is replaced and sent (Q2). Beyond that, every build phase
ends with a check in a real Chrome where Telegram Web is logged in and the
extension and the native host are installed.

The product will be built by a Claude coding agent. The owner's Claude Code has
the Chrome DevTools plugin installed (`chrome-devtools-mcp`). Through it the
agent can open pages, read their structure, run a script in a page, read the
console and network requests, click, type and press keys. What Tarayıcı
Translate established about it on this computer:

- It starts the Google Chrome installed on the computer with its own Chrome profile in `%USERPROFILE%\.cache\chrome-devtools-mcp\chrome-profile`. This development profile is separate from the owner's everyday Chrome profile, is kept between runs, and can be used by one browser at a time.
- `install_extension` loads an unpacked extension from a folder, `reload_extension` reloads it, `list_extensions` lists what is loaded, and `evaluate_script` can run inside an extension's service worker. An extension loaded this way does not survive a full browser restart and has to be loaded again.
- A native host registered for Google Chrome under the current Windows user is also started from the development profile.
- The development profile already holds the owner's WhatsApp Web login. Tarayıcı Translate uses the same profile.

This record is about how the product is developed and checked. It does not
change how the product translates.

Nothing was tried on the live Telegram page during design.

## Decision

The coding agent uses the Chrome DevTools tool, in the development profile it
starts by default, for four things:

1. Recording the structure of the Telegram Web page for the page adapter (Q1) and trying the methods for replacing the box content and for receiving Enter first (Q2).
2. Loading the built extension with `install_extension` and reloading it with `reload_extension` after each build.
3. Checking each phase's "done when" conditions on the live page: the page structure after the content script ran, the console of the page and of the service worker, and key presses in the message box.
4. Reproducing a problem the owner reports.

The owner logs in to Telegram Web once in the development profile. The agent
never types a phone number, a login code or a password; when Telegram Web shows
its login page, the agent asks the owner to log in and waits. Telegram then
shows all of the owner's chats in that profile, so the agent works under these
rules:

- It works only in the test chat that the owner names. It does not open other chats, and it reads the chat list only as far as needed to find the test chat.
- It sends a message only in the test chat and only after the owner has agreed to sending in that session. Every other check is done without sending.
- It does not change anything in the Telegram account: no settings, no folders, no profile data, no joined or left chats, no deleted messages. Where a check needs a Telegram setting changed (for example the key that sends a message), it asks the owner to change it.
- Page fragments saved as test fixtures contain no real names, user names, phone numbers, chat ids or message text; the agent replaces them before saving.
- Unit tests do not depend on the tool. They run against the saved fixtures and a fake `claude` program, so they pass with no browser open.

For everyday use the owner loads the same built extension once, by hand, in
their everyday Chrome profile.

## Options considered

### Option A: Chrome DevTools tool with its own development profile (chosen)

| Dimension | Assessment |
|---|---|
| Access to the real page | Yes, after the owner logs in to Telegram Web once in the development profile |
| Loading the product's extension | Built in: install, reload, list, run code in the service worker |
| Debugging depth | Page structure, console, network, scripts in the page |
| Privacy | The agent sees whatever is on screen in the tab it works in |
| Setup | Already in use for Tarayıcı Translate; one Telegram login by the owner |

**Pros:** made for debugging pages and extensions; the agent can rebuild, reload and check without the owner clicking; the owner's everyday Chrome is left alone while the agent works; the working method is already proven on this computer.
**Cons:** one more active session on the owner's Telegram account; the product is checked in a second profile, so the final check in the everyday profile is a separate step; the owner's chats are visible in the development profile, which is why the rules above exist; the profile is shared with Tarayıcı Translate, so work on the two projects cannot use the browser at the same time.

### Option B: A second development profile only for this project

**Pros:** work on both projects could run side by side; the Telegram session would not sit next to the WhatsApp session.
**Cons:** the tool has to be configured with another profile folder for this project only; a second place to keep logged in. Not needed while one agent works at a time.

### Option C: Chrome DevTools tool attached to the owner's everyday Chrome

**Pros:** the product is checked in exactly the profile it will run in; no second Telegram session.
**Cons:** the owner's whole everyday browser, with every logged-in site, is opened to the tool; needs a changed way of starting Chrome.

### Option D: Claude in Chrome, or the browser pane built into the Claude desktop app

**Pros:** nothing to set up.
**Cons:** neither offers loading and reloading an unpacked extension with a native host, which every phase check needs.

### Option E: The owner checks everything by hand and reports back

**Pros:** the agent never sees the page.
**Cons:** slow; the page structure would reach the agent only as descriptions or pasted fragments; failures are hard to describe precisely.

## Trade-off analysis

Option A is the method that already works for the sister project, and it keeps
the agent out of the owner's everyday browser. Its costs are a second Telegram
session and a second place where the product must work. Sharing the profile
with Tarayıcı Translate is acceptable because only one browser can use the
profile at a time anyway; option B becomes worth its setup only if both projects
are developed at the same time.

## Consequences

- Before phase 1 the owner logs in to Telegram Web in the development profile and names a test chat. For checking incoming messages the test chat needs a partner who can send messages on request: a second Telegram account of the owner's, or a person who agreed to help.
- Telegram's Saved Messages chat reaches no other person. With the owner's agreement it is a second place for checks of the outgoing flow that need a real send, so that fewer test messages go to the partner. It has no incoming messages, so it cannot replace the test chat.
- The owner can end the development profile's session at any time from another device, under Telegram's list of active sessions.
- Each phase is checked twice: by the agent in the development profile, then by the owner in the everyday profile.
- The agent's system prompt (`CLAUDE.md`, written in the next stage of the project kickoff) carries the rules of this record.

## Action items

1. [ ] Owner: log in to Telegram Web in the development profile when the agent first opens it (start of phase 1).
2. [ ] Owner: name the test chat, arrange a partner for it, and say whether Saved Messages may be used for sending checks (before phase 1).
3. [ ] Agent: confirm that this project's native host starts from the development profile and that Telegram Web stays logged in between runs; record the answer to Q7 (start of phase 1).
