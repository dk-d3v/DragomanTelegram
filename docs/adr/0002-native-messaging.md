# ADR-0002: The extension reaches the local program through Chrome Native Messaging, with a native host of its own

**Status:** Accepted
**Date:** 2026-12-16
**Deciders:** the mechanism: the owner, in Tarayıcı Translate; a native host of its own: architect's judgment, open to the owner's objection
**Carried over from:** ADR-0002 of Tarayıcı Translate, the WhatsApp Web version of this product (see [ADR-0010](0010-separate-project.md)). The second half of the decision, a separate native host, is new.

## Context

A Chrome extension cannot start a program on the computer by itself. The
translation engine is a command-line program ([ADR-0001](0001-translation-engine.md)),
so something on the computer has to receive requests from the extension and run
it. The messages are private chat text.

Tarayıcı Translate already has such a program on this computer. It is
registered for Chrome as `com.tarayicitranslate.host`, and its manifest lists
that extension's id as the only allowed origin. This project is a separate
extension with a different id, so it cannot use that registration as it is.

## Decision

The extension uses Chrome Native Messaging. The service worker calls
`chrome.runtime.connectNative`, Chrome starts the native host (a Node.js
program) and the two exchange JSON messages over standard input and output.

This project has its own native host, built from its own source and registered
for the current Windows user under
`HKCU\Software\Google\Chrome\NativeMessagingHosts\com.telegramtranslate.host`.
Its manifest lists this extension's id as the only allowed origin. The
extension's id is fixed by a `key` entry in its `manifest.json`; the key pair is
generated for this project and is not the one of Tarayıcı Translate.

## Options considered

The choice of Native Messaging over a local HTTP or WebSocket server, and over
driving another product's web page, was made in Tarayıcı Translate and is kept:
a local server puts private messages behind a port that has to be defended and
needs a program the owner keeps running; Native Messaging has no port and Chrome
starts and stops the host.

The options below are about which native host this extension talks to.

### Option A: A native host of its own (chosen)

| Dimension | Assessment |
|---|---|
| Complexity | Low: the same code and the same installation script, under another name |
| Independence | Complete: either product can be changed, installed or removed without the other |
| Resource use | Two `claude` workers for each product that has a tab open, so four when both are open |
| Installation | One more registry entry, written by this project's `install.ps1` |

**Pros:** matches the owner's wish for a separate project; a change to the protocol or the system prompt in one product cannot break the other; uninstalling one leaves the other working.
**Cons:** the native host code exists twice and a fix has to be made in both; four `claude` processes when both sites are open.

### Option B: Add this extension's id to the existing host's allowed origins

| Dimension | Assessment |
|---|---|
| Complexity | Lowest: one line in the other project's host manifest |
| Independence | None: this product stops working when Tarayıcı Translate is removed or its protocol changes |
| Resource use | Still four workers when both are open, because Chrome starts one host process for each extension that connects |

**Pros:** no second copy of the host code; no second installation.
**Cons:** this project would depend on files in another project's folder; the two extensions must always speak the same protocol version; it saves no processes.

### Option C: One extension for both sites

Rejected because the owner asked for a separate project. It is the option with
the least duplicated code and the fewest processes, and it is recorded in
[ADR-0010](0010-separate-project.md) as the alternative to the whole project.

## Trade-off analysis

Option B looks cheaper but saves only the copy of the code, not the processes,
and it ties two products together at the point where a silent mismatch is most
harmful: the message protocol. With option A the cost is a second copy of a
small program that has no dependencies and changes rarely.

## Consequences

- An installation script creates the host manifest, the launcher file and the registry entry. The owner runs it in their own terminal. It does not touch the registration of Tarayıcı Translate.
- The extension id must not change, so the `key` in `manifest.json` is part of the source.
- The two native hosts never talk to each other. Each removes `ANTHROPIC_API_KEY` from its workers' environment and each counts against the same Claude subscription limits.
- A message from the native host is limited to 1 MB by Chrome. Translations are far below this.
- On Windows the host is started through a small launcher file, because Chrome can start a `.bat` or `.exe` but not a Node script.

## Note, 2026-12-17

A second build of this product, which translates with Codex CLI, was found in
`C:\Users\admin\telegramtranslate_chatgpt`. It uses the same extension key and
the same host name, so on one computer the build installed last owns both and
the other stops working without a sign. The owner chose this build and will not
go back to the other one, and this project's `install.ps1` was run again. A
product that is to run next to this one needs its own key and host name.

## Action items

1. [x] Generate a new extension key pair and put the public key in `manifest.json` (phase 1).
2. [ ] Write `install.ps1` for the host name `com.telegramtranslate.host` (phase 1).
3. [x] Write `uninstall.ps1` and add checks for Node.js, `claude` and a valid login to `install.ps1` (phase 5).
