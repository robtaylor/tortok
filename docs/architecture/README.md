# Architecture

The current design of tortok, by area. Each area is a **reference** doc: what the code does today, present tense, no rationale and no dead history. The *why* behind each choice lives in the [decision records](decisions/README.md), linked from the section it explains. The *not-yet-built* work lives in each doc's Implementation status section and in [plans](../plans/). Questions we have deliberately **not** decided yet live in [open problems](open-problems/) — a tortok-specific extension to the stock discipline, with phase-gated `Must resolve by` headers.

If you're an agent or a new reader, start here: this page maps every area to its current-state doc and the decisions behind it.

| Area | Reference | Decisions behind it |
|---|---|---|
| P2P & torrent engine | [p2p-torrent](p2p-torrent.md) | 0001, 0008, 0009, 0014, 0015, 0016, 0018, 0020, 0022 |
| Federation (atproto) | [federation](federation.md) | 0002, 0003, 0010, 0012, 0017, 0019, 0020, 0023, 0024, 0025 |
| Client (Expo / React Native) | [client](client.md) | 0004, 0007, 0009, 0016, 0017, 0019, 0021 |
| Backend / AppView | [backend](backend.md) | 0005, 0006, 0007, 0017 |
| Auth & signup | [auth-signup](auth-signup.md) | 0003, 0007, 0019, 0026 (proposed) |
| Monetization | [monetization](monetization.md) | 0011, 0012 |
| Moderation | [moderation](moderation.md) | 0013, 0023, 0024, 0025 |

Decision 0006 (migration from the Swift prototype) is mostly project history rather than an area of the live system; its phasing lives in the phases table in [`CLAUDE.md`](../../CLAUDE.md) and the [plans](../plans/), and [backend](backend.md) links it for the legacy-backend retirement it schedules.

Every area doc is written in full, with each claim checked against the code when it was written. `monetization` is short because none of it is built. Copy `_template.md` to start a new area.

## Follow-ups

Open doc-maintenance threads from the [claude-project-discipline](https://robtaylor.github.io/claude-project-discipline/) adoption (PR #1):

1. **Propose the `open-problem` kind upstream** — tortok keeps [`open-problems/`](open-problems/README.md) as an extension because stock claude-project-discipline has no phase-gated "forced decision" kind. Pitch it upstream (first-class kind, or a documented stock way to express it). Tracked in [`open-problems/README.md`](open-problems/README.md).
