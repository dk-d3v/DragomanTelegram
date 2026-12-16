# ADR-0007: TypeScript, bundled with esbuild, tested with Vitest

**Status:** Accepted
**Date:** 2026-12-16
**Deciders:** architect's judgment, open to the owner's objection
**Carried over from:** ADR-0007 of Tarayıcı Translate, the WhatsApp Web version of this product (see [ADR-0010](0010-separate-project.md)). The owner asked for the same product on Telegram Web on 2026-12-16; this question was not put to the owner again.

## Context

The product has two programs that exchange messages in an agreed shape: the
Chrome extension and the native host. Both run JavaScript. The project is small
and will be built by one developer or one coding agent. Node.js is installed.

## Decision

Both programs are written in TypeScript in one repository. The message types
are defined once in a shared folder and imported by both sides. esbuild bundles
the content script, the service worker, the options page and the native host
into plain JavaScript files. Tests run with Vitest; tests of page handling use
jsdom and saved fragments of the Telegram Web page. The user interface inside
the page and on the options page is written without a UI framework. Build tools
are development dependencies only: the built native host runs on Node.js alone.

Repository layout:

```
extension/   manifest.json, content script, service worker, options page
host/        native host, worker pool, engine module
shared/      message types and constants used by both
scripts/     install.ps1, uninstall.ps1, build script
tests/       unit tests and page fixtures
docs/        design documents and decision records
```

## Options considered

### Option A: TypeScript with esbuild (chosen)

| Dimension | Assessment |
|---|---|
| Complexity | A build step |
| Safety | The message shape is checked on both sides at build time |
| Dependencies | A few development packages; none at run time |

**Pros:** a change to the protocol that one side forgets is a build error; content scripts cannot use module imports directly, so some bundling is needed anyway once the code is split into files.
**Cons:** the extension has to be rebuilt before Chrome can reload it.

### Option B: Plain JavaScript, no build step

**Pros:** edit and reload; nothing to install.
**Cons:** the protocol exists only by convention in two places; the content script must be one file or rely on load order.

### Option C: A framework such as WXT or Plasmo with React

**Pros:** ready-made structure and reloading.
**Cons:** much machinery for one small options page and a few elements in the page; another layer to keep up to date.

## Trade-off analysis

The protocol between the extension and the native host is where a silent
mistake is most likely, and where it would surface as a message that is not
translated or not sent. Type checking pays for the build step there. A
framework adds more than this project uses.

## Consequences

- `npm run build` produces `dist/extension` (loaded in Chrome) and `dist/host` (referenced by the host manifest).
- The installation script points at the built native host, so the project has to be built before installing.
- The package versions start from those of Tarayıcı Translate on 2026-12-16: TypeScript 7.0, esbuild 0.28, Vitest 5.1, jsdom 31, Node.js 22 or later.

## Action items

1. [ ] Set up the repository, the build script and one passing test (phase 1).
