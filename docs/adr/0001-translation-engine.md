# ADR-0001: Claude Code on the owner's subscription is the translation engine

**Status:** Accepted
**Date:** 2026-12-16
**Deciders:** the owner
**Carried over from:** ADR-0001 of Tarayıcı Translate, the WhatsApp Web version of this product (see [ADR-0010](0010-separate-project.md)). The owner asked for the same product on Telegram Web on 2026-12-16; this question was not put to the owner again.

## Context

The product translates Telegram messages between Turkish and other languages.
The owner wants the translation done by Claude or ChatGPT, paid for by an
existing subscription and not by a metered API key, using the AI tools already
on the computer. The Claude Code command-line program (`claude`) is installed
and logged in. OpenAI's Codex CLI and Ollama are not installed. The same engine already runs
in Tarayıcı Translate, where it was built and measured.

The owner first asked that no request go to a remote server. That is not
possible with a subscription model: `claude` is a client and the model runs on
Anthropic's servers. The owner was told and still chose Claude Code.

## Decision

The native host translates by running `claude` in print mode, authenticated by
the owner's Claude subscription login. The default model is Haiku and the owner
can change it in the settings. The engine sits behind one module of the native
host so another engine can be added without touching the rest.

## Options considered

### Option A: Claude Code CLI on the subscription (chosen)

| Dimension | Assessment |
|---|---|
| Complexity | Medium: a process has to be kept running and its output parsed |
| Cost | No extra charge; counts against subscription limits |
| Speed | Median 0.8 seconds per short message with a long-lived worker, measured in Tarayıcı Translate on 2026-12-16 |
| Translation quality | High |
| Privacy | Text goes to Anthropic |

**Pros:** installed and logged in today; no key to store; best quality of the subscription options.
**Cons:** shares limits with the owner's other Claude work; the command-line interface can change between versions; slower than a direct API call.

### Option B: Codex CLI on a ChatGPT subscription

| Dimension | Assessment |
|---|---|
| Complexity | Medium, same shape as option A |
| Cost | No extra charge; counts against ChatGPT limits |
| Speed | Not measured |
| Translation quality | High |
| Privacy | Text goes to OpenAI |

**Pros:** keeps Claude limits free for other work.
**Cons:** not installed; the ChatGPT desktop app itself offers nothing a program can call, so this needs a separate tool and login; behaviour on Windows not tested.

### Option C: Local model through Ollama

| Dimension | Assessment |
|---|---|
| Complexity | Low: a local HTTP call |
| Cost | Free; needs a capable graphics card |
| Speed | Depends on hardware |
| Translation quality | Medium to good, weaker for Arabic and for tone |
| Privacy | Nothing leaves the computer |

**Pros:** the only option that meets the original "no remote server" wish.
**Cons:** lower quality; not installed; hardware not assessed.

### Option D: Anthropic or OpenAI API with a key

| Dimension | Assessment |
|---|---|
| Complexity | Lowest: one HTTPS call from the extension, no native host |
| Cost | Pay per use; estimated at a few dollars a month for this volume |
| Speed | About 1 second |
| Translation quality | High |
| Privacy | Text goes to the provider |

**Pros:** fastest and simplest; does not touch subscription limits.
**Cons:** the owner ruled out API billing.

## Trade-off analysis

Option D is technically the best fit for a translation tool and was shown to
the owner with its cost; the owner's requirement is subscription billing, which
removes it. Among the subscription options, A works today and B would need an
installation and tests for no gain in quality. C is the only private option but
gives up quality, which is the point of the product.

## Consequences

- No API key is stored anywhere in the product.
- Every translation counts against the owner's Claude limits. Print-mode use draws from the plan's normal limits (system design, Q3).
- The product depends on the flags and output format of `claude`. The native host reports the `claude` version in its status so a break after an update is easy to trace.
- A second engine can be added in the engine module if limits become a problem.

## Action items

1. [x] (2026-12-16, still true) Before phase 1, open the Help Center page named in the system design (answer to Q3) and confirm it still says that `claude -p` draws from the plan's normal limits.
2. [ ] Compare Haiku and Sonnet on real chat text in phase 3 and set the default (Q4). If Tarayıcı Translate has settled this by then, take its result.
