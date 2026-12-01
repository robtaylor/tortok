# Moderation

Moderation is what keeps a post out of the feed. TorTok moderates at the AppView, its index of the network: it can decline to index a record or drop a row it holds, and it can't delete anything from the PDS, the server that holds an author's account. Today the only moderation in the code belongs to the Bluesky bridge, so this page is mostly about bridged posts, and about what nothing moderates yet.

*This page gives the design. How the bridge applies it is in [backend](backend.md#bluesky-bridge) and the source named here. The reasons are in the [decisions](#decisions-behind-this) at the end, what isn't built yet is under [Implementation status](#implementation-status), and terms such as PDS and AppView are in the [glossary](../glossary.md).*

## In short

- **Bridged posts are filtered by label**, a tag such as `porn` or `!hide` that Bluesky's moderation service or the author puts on a post or an account ([What keeps a bridged post out](#what-keeps-a-bridged-post-out)).
- **An author can opt out of the bridge.**
- **A label or opt-out added later takes effect within a day or two.**
- **Native posts aren't moderated at all**, and an operator has no way to keep one out ([Native posts](#native-posts)).
- **The app has no moderation controls**: no report, block or mute.
- **Most of the moderation strategy isn't built**, including what must hold before sign-up opens beyond the team ([Implementation status](#implementation-status)).

The strategy is [Decision 0013](decisions/0013-moderation-strategy.md). For bridged posts in v1, [Decision 0023](decisions/0023-bridged-bluesky-posts-what-the-v1-bridge-indexes.md) revises it.

## What keeps a bridged post out

One rule, `backend/src/services/bridgePolicy.ts`, is applied when a post arrives and at every check after. A bridged post isn't indexed, or is deleted at its next check, when any of these holds:

- **It has a live label in the bridge's set**, `BRIDGE_NSFW_LABELS`. By default that covers adult and graphic content, `!hide` and `!takedown`.
- **Its author's account has one.**
- **Its author has opted out**, with `#nobridge` in their bio or display name, or with the `!no-unauthenticated` label.
- **Bluesky's AppView no longer returns it.** That covers a post that was deleted, taken down or hidden from logged-out viewers.

An excluded author loses every bridged post at once. Every post is checked again at least daily, so a label or opt-out added later takes the posts out within a day or two ([Decision 0024](decisions/0024-the-bridge-keeps-only-the-posts-it-still-re-reads.md)). The feed adds one guard: it serves a bridged post only while its check is under a day overdue, so a stopped poller empties the feed of bridged posts within two days ([Decision 0025](decisions/0025-the-feed-leaves-out-a-bridged-post-whose-check-is-overdue.md)).

The labels come from two places: authors' self-labels, and what Bluesky's AppView returns, which is Bluesky's own moderation labeler. The backend stores every one it reads (`backend/src/atproto/labels.ts`). It subscribes to no labeler and TorTok runs none. Labels stay in the backend: a feed item carries none.

## Native posts

The AppView indexes every valid `app.tortok.video.post` record from any account, with no allowlist and no per-account limit ([auth-signup](auth-signup.md)). None of the moderation above touches them: no label is applied to a native post, and the feed serves every one.

**An operator has no way to keep a native post out.** The backend has no admin or report endpoint and no blocklist. A row deleted from Postgres by hand comes back at the next boot, when the backfill indexes every known account's records again.

## Constraints

- **The rule never reads a post's text, hashtags or video.** An adult post that nobody has labelled is served.
- **Only Bluesky's moderation labeler and authors' self-labels are heard.**
- **A label is matched on its subject and value alone.** Who made it isn't looked at, and nor is which version of the record it was put on, so a label on an earlier version still counts.
- **Bridged adult content is kept out for every viewer.** No setting shows it ([Decision 0023](decisions/0023-bridged-bluesky-posts-what-the-v1-bridge-indexes.md), item 1).
- **A native record's `createdAt` isn't bounded**, so one dated in the future sits at the top of the feed ([backend](backend.md#constraints)).

## Implementation status

**Implemented:** label storage, bridged posts kept out by label or opt-out, and bridged posts leaving the feed when their checks stop.

**Deferred:**

Item numbers are [Decision 0013](decisions/0013-moderation-strategy.md)'s. Its "launch criteria" are the list that must hold before sign-up opens beyond the team.

| Part | Gap | Tracking |
|---|---|---|
| Sign-up kept to the team | Nothing enforces it. The app can't publish, and that is the only limit: any other atproto client can write a valid record today, and production would index and serve it. | [Phase 3 plan](../plans/phase-3-atproto.md), Unit 3 |
| Labeler subscriptions (items 1, 2, 4) | Neither the backend nor the app subscribes to a labeler, and labels aren't passed to the app. | Launch criteria, in the [release plan](../plans/release-plan.md)'s list from Decision 0013 |
| A TorTok labeler and its review queue (items 5, 10, 12) | TorTok runs no labeler, no Ozone and no queue. | Decision 0013 puts Ozone in Phase 4 |
| Classifier at upload (item 10) | Nothing uploads a video, so nothing classifies one. | Launch criteria; follows Unit 3 |
| User reports (item 10) | No report endpoint and no report button. | None yet |
| Illegal-content floor for native posts (item 7) | Nothing can refuse or remove a native record. | None yet |
| DMCA (item 8) | The repo has no takedown address or form and no record of strikes. It doesn't say whether an agent is registered. | Launch criteria |
| UK Online Safety Act duties (item 9) | The repo has no content policy, risk assessment or named manager. | Launch criteria |
| Adult-content setting and the UK age gate (item 11) | No per-viewer setting, no geo detection and no age-verification provider. | Launch criteria |
| Appeals (item 6) | An author whose post is kept out isn't told, and has no route to appeal. | None yet |
| Deletion across the network | No test shows a record deleted on a PDS leaving another AppView, which the launch criteria ask for. | Launch criteria |
| Account events | Jetstream `account` events, which carry takedowns and deactivations, are ignored. | Phase 4 ([backend](backend.md#implementation-status)) |

## Decisions behind this

- [Decision 0013 — Moderation strategy (labelers, illegal-content floor, UK age gate)](decisions/0013-moderation-strategy.md)
- [Decision 0023 — Bridged Bluesky posts: what the v1 bridge indexes](decisions/0023-bridged-bluesky-posts-what-the-v1-bridge-indexes.md)
- [Decision 0024 — The bridge keeps only the posts it still re-reads](decisions/0024-the-bridge-keeps-only-the-posts-it-still-re-reads.md)
- [Decision 0025 — The feed leaves out a bridged post whose check is overdue](decisions/0025-the-feed-leaves-out-a-bridged-post-whose-check-is-overdue.md)
