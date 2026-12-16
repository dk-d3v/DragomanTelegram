# ADR-0003: Two long-lived `claude` workers, replaced after 20 requests

**Status:** Accepted
**Date:** 2026-12-16
**Deciders:** architect's judgment, open to the owner's objection
**Carried over from:** ADR-0003 of Tarayıcı Translate, the WhatsApp Web version of this product (see [ADR-0010](0010-separate-project.md)). The owner asked for the same product on Telegram Web on 2026-12-16; this question was not put to the owner again.

## Context

The owner wants a message to be translated and sent when Enter is pressed, so
the delay of one translation is felt on every message. Measured on the owner's
computer on 2026-12-16 (Haiku model, short messages):

- starting `claude -p` for each message: 5.3 and 6.2 seconds;
- one `claude -p` process kept running and fed over streaming JSON: 2.2 to 3.0 seconds per message in the first trial, and a median of 0.8 seconds through the finished native host.

These numbers come from Tarayıcı Translate. They do not depend on the chat
site, so they were not taken again for this project.

A long-lived process keeps its conversation. Each request therefore adds to
what the next request sends, which would mix unrelated chats and grow the cost
of every later request.

## Decision

The native host starts `claude` directly as a child process, with streaming
JSON input and output, and keeps two such translation workers: one used only
for outgoing messages and one for incoming messages. Every request is
self-contained (it carries its own context messages). A worker is replaced
after 20 requests; the replacement is started first, so no request waits for a
process to start.

## Options considered

### Option A: Long-lived workers with regular replacement (chosen)

| Dimension | Assessment |
|---|---|
| Complexity | Medium: a small pool, replacement, crash handling |
| Speed | Median 0.8 seconds per short message |
| Resource use | Two idle processes while Telegram Web is open |
| Isolation between chats | Bounded: at most 20 earlier requests are in a worker's history |

**Pros:** several times faster than option B; outgoing messages never wait behind incoming ones.
**Cons:** earlier requests remain visible to the model until the worker is replaced; more code.

### Option B: A new `claude` process per request

| Dimension | Assessment |
|---|---|
| Complexity | Low |
| Speed | 5 to 6 seconds per message |
| Resource use | None when idle |
| Isolation between chats | Complete |

**Pros:** simplest; no shared history.
**Cons:** too slow for sending on Enter.

### Option C: A pool of pre-started workers, each used for one request

| Dimension | Assessment |
|---|---|
| Complexity | Medium |
| Speed | Expected near option A; not measured |
| Resource use | A process start for every message |
| Isolation between chats | Complete |

**Pros:** no shared history at all.
**Cons:** constant process starts; a burst of messages empties the pool and falls back to option B's delay.

### Option D: The Claude Agent SDK instead of the command line

| Dimension | Assessment |
|---|---|
| Complexity | Medium; adds a package dependency |
| Speed | The SDK runs the same program underneath |
| Resource use | Same as option A |

**Pros:** a typed, documented programming interface.
**Cons:** a dependency to install and update for no gain in speed; the native host would no longer run on Node alone.

### Option E: One worker per chat, using the kept conversation as context

Rejected: the kept conversation is lost whenever a worker is replaced or the
browser restarts, so explicit context is needed anyway, and the number of
processes would grow with the number of chats.

## Trade-off analysis

Speed decides between A and B. Between A and C the question is whether a
bounded amount of shared history is acceptable; it is, because the system
prompt tells the model to use only the context inside the current request, the
history is at most 20 requests, and all of it belongs to the same owner. If
translations are ever seen to be influenced by an unrelated chat, lowering the
replacement count to 1 turns option A into option C without other changes.

## Consequences

- The replacement count (20) and the two time limits are constants in one place in the native host.
- The native host has to detect a dead or stuck worker and replace it.
- The native host has no dependencies outside Node.js.
- With both Tarayıcı Translate and this product open, four `claude` processes run at the same time, because each product has its own native host ([ADR-0002](0002-native-messaging.md)).
- Tarayıcı Translate measured the time `claude` spends outside the model call at a median of 0.1 seconds and found that `--json-schema` brings no gain. Neither is tried again here.

## Action items

1. [ ] Build a single worker against a fake `claude` program, so its tests need no login (phase 1).
2. [ ] Add the second worker, the queue and worker replacement (phase 2).
3. [ ] Measure the delay on the live Telegram page with 15 context messages and record it in the system design (phase 4).
