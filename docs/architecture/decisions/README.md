# Decisions

A decision record captures one choice worth understanding later: the situation, the options considered, and the reasons for the one taken. It's the *why* behind a piece of TorTok. What the code does now is in the [architecture pages](../README.md), one per area. Each decision links forward to the page it shaped, and each page links back to the decisions behind it.

## Where to start

Five records explain most of TorTok's shape:

- [0002](0002-atproto-federation.md): why accounts and posts live on the AT Protocol.
- [0001](0001-webtorrent-end-to-end.md): why video moves as WebTorrent torrents.
- [0017](0017-appview-postgres-is-a-rebuildable-index.md): why the backend is an index anyone could rebuild, and not a store.
- [0009](0009-client-seeding-policy.md): when a phone passes video on to other viewers.
- [0011](0011-monetization-architecture.md): how creators are to be paid.

After those, each architecture page lists the decisions behind it, and [the map below](#how-the-records-relate) shows which records revise which.

## How to read one

A record describes a choice at the moment it was made, in the past tense. It isn't a description of the system now, and its body is never rewritten when the code moves. So read a record together with its **Status** line, which says where it stands today:

- **Proposed**: drafted, not yet ratified. Its body opens with what the code does today, so the proposal can't be mistaken for reality.
- **Accepted (YYYY-MM-DD)**: the decision is in effect in the code.
- **Accepted (partial) (YYYY-MM-DD)**: ratified and partly built. The architecture page's Implementation status says which parts.
- **Superseded by Decision NNNN (YYYY-MM-DD)**: replaced. The record lives in `archive/`.
- **Withdrawn (YYYY-MM-DD)**: abandoned without replacement. The record lives in `archive/`.

## Index

| # | Title | Status |
|---|---|---|
| [0001](0001-webtorrent-end-to-end.md) | Torrent engine is WebTorrent, end to end | Accepted (partial) |
| [0002](0002-atproto-federation.md) | Federation protocol is AT Protocol | Accepted (partial) |
| [0003](0003-identity-dids.md) | Identity uses DIDs — `did:plc` default, `did:web` opt-in | Accepted (partial) |
| [0004](0004-client-expo-react-native.md) | Client is Expo + React Native + TypeScript | Accepted |
| [0005](0005-backend-node-appview.md) | Backend stays Node + TypeScript; evolves into an AppView | Accepted (partial) |
| [0006](0006-migration-from-swift.md) | Migration path from the Swift prototype | Accepted |
| [0007](0007-signup-and-spam-prevention.md) | Signup UX and spam prevention | Accepted (partial) |
| [0008](0008-seeder-storage-cdn.md) | Seeder, storage, and CDN infrastructure | Accepted (partial) |
| [0009](0009-client-seeding-policy.md) | Phase 2 client seeding scope and policy | Accepted (partial) |
| [0010](0010-bluesky-video-bridge.md) | Bridge Bluesky video posts into the TorTok feed (inbound federation) | Accepted (partial) |
| [0011](0011-monetization-architecture.md) | Monetization architecture — interface-first payout, first-party pool committed, V1 rail gated on Apple + US-incorporation prerequisites | Accepted (partial) |
| [0012](0012-lexicon-namespace.md) | Lexicon namespace governance | Accepted |
| [0013](0013-moderation-strategy.md) | Moderation strategy — atproto labelers, illegal-content floor, UK age-verification gate | Accepted (partial) |
| [0014](0014-device-testing-strategy.md) | Device testing strategy — self-hosted emulators for CI, real devices for video/P2P | Accepted (partial) |
| [0015](0015-tier3-p2p-testing-lambdatest.md) | Tier-3 real-device P2P testing runs on LambdaTest/TestMu | Accepted (partial) |
| [0016](0016-testing-strategy-where-each-kind-of-test-lives.md) | Testing strategy — where each kind of test lives | Accepted (partial) |
| [0017](0017-appview-postgres-is-a-rebuildable-index.md) | The AppView's Postgres is a rebuildable index, one of many | Accepted (partial) |
| [0018](0018-content-origin-mp4-webseeds.md) | Content origin is one MP4 per video on R2, served as a webseed; no origin seeder | Proposed |
| [0019](0019-v1-uses-existing-pds-via-oauth.md) | v1 uses each user's existing PDS through atproto OAuth; no custodial PDS | Accepted (partial) |
| [0020](0020-torrent-metadata-as-pds-blob.md) | Video posts carry their torrent metadata as a PDS blob | Accepted (partial) |
| [0021](0021-e2e-on-hosted-runners.md) | End-to-end tests run on GitHub-hosted runners against a throwaway local stack | Accepted (partial) |
| [0022](0022-clients-learn-extra-video-sources-from-their-appview.md) | Clients learn extra video sources from their AppView | Accepted |
| [0023](0023-bridged-bluesky-posts-what-the-v1-bridge-indexes.md) | Bridged Bluesky posts: what the v1 bridge indexes | Accepted (partial) |
| [0024](0024-the-bridge-keeps-only-the-posts-it-still-re-reads.md) | The bridge keeps only the posts it still re-reads | Accepted |
| [0025](0025-the-feed-leaves-out-a-bridged-post-whose-check-is-overdue.md) | The feed leaves out a bridged post whose check is overdue | Accepted |
| [0026](0026-the-sign-in-screen-offers-to-create-a-bluesky-account.md) | The sign-in screen offers to create a Bluesky account | Proposed |
| [0027](0027-tortok-runs-no-turn-relay.md) | TorTok runs no TURN relay | Accepted (partial) |
| [0028](0028-a-record-names-its-video-by-hash-alone-the-appview-supplies-its-sources.md) | A record names its video by hash alone; the AppView supplies its sources | Proposed |

`uv run docs/scripts/doctool.py lint` checks this table against the decision files.

Questions that are **not yet decisions** live in [`../open-problems/`](../open-problems/README.md): unresolved design problems, deferred decisions, and what is explicitly out of scope. Each names the phase that forces an answer.

## How the records relate

Many records revise part of an earlier one, and the earlier record's body is never rewritten, so its Status line is the only place that says so. Read a record together with whatever points at it.

![Which decision records revise which, grouped by area](../diagrams/decision-map.svg)

*An arrow runs from the later record to the one it revises or builds on. A dashed box is still Proposed. Source: [`../diagrams/decision-map.d2`](../diagrams/decision-map.d2).*

## Writing and changing decisions

The rest of this page is for whoever writes a record. The full convention is in [Claude Project Discipline — Decision records](https://robtaylor.github.io/claude-project-discipline/decisions.html).

### The rule: immutable and past-tense

A record's body is **never rewritten** when the code moves. Edit the architecture page instead. Only two lines change after acceptance: the `**Status:**` line and the `**Current architecture:**` forward-link.

When a decision itself changes, **write a new record that supersedes the old one**. Set the old one's status to `Superseded by Decision NNNN (YYYY-MM-DD)` and move it to [`archive/`](archive/):

```sh
uv run docs/scripts/doctool.py archive docs/architecture/decisions/NNNN-<name>.md
```

No dated `## Amendment` blocks. A change to *what the code does* is an edit to an architecture page. A change to *why* is a new decision.

### Three kinds of claim, aged differently

1. **Why the decision was made.** Past tense, as the state at decision time. Lives here, never rewritten.
2. **What the current architecture is.** Present tense, kept in step with the code. Lives in the architecture page.
3. **What's decided but not built yet.** Lives in the architecture page's `## Implementation status`, with a plan or issue, and moves into (2) as each piece lands.

Write all three in the same present tense and a reader can't tell *why we did it* from *what the code does* from *what we still intend*.

### Status must match the code

A Status line is a claim about the codebase. Verify it against the implementation before setting it. Don't trust the previous status, or that a feature "shipped", and don't move a record from Proposed to Accepted just because a design merged.

Keep the line short: the record's state, its date, and the records that revise it or that it revises. What is and isn't built is listed in the architecture page's Implementation status. That gives it one home, and a record isn't edited each time the code moves.

### Adding a new decision

```sh
uv run docs/scripts/doctool.py new decision "Short title"
```

That copies `0000-template.md` to the next free number and adds the index row. The four-digit number is a stable ID, cited as "Decision NNNN" from docs, code, and commits. Never reuse or renumber it, including after a record moves to `archive/`.

Then add the `**Current architecture:**` link to the architecture page this decision shapes, and a link back from that page's "Decisions behind this" section. If it revises another record, say so on both Status lines and add the arrow to the decision map (`../diagrams/decision-map.d2`, then `bash docs/scripts/render-diagrams.sh`).
