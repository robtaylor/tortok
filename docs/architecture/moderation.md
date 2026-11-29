# Moderation

Moderation is what keeps a post out of the feed. tortok moderates at the AppView, its index of the network: it can decline to index a record or drop a row it holds, and it can't delete anything from the PDS, the server that holds an author's account. Today the only moderation in the code belongs to the Bluesky bridge, so this page is mostly about bridged posts, and about what nothing moderates yet.

*This page describes the code as it is today. The reasons are in the [decisions](#decisions-behind-this) at the end, what isn't built yet is under [Implementation status](#implementation-status), and terms such as PDS and AppView are in the [glossary](../glossary.md).*

## In short

- **Bridged posts are filtered by label.** A label is a tag such as `porn` or `!hide`, put on a post or an account by Bluesky's moderation service or by the author. The bridge stores the labels it reads, and keeps out posts labelled adult or graphic ([Labels](#labels), [What keeps a bridged post out](#what-keeps-a-bridged-post-out)).
- **An author can opt out of the bridge**, with `#nobridge` in their bio or display name, or with the `!no-unauthenticated` label ([What keeps a bridged post out](#what-keeps-a-bridged-post-out)).
- **A label or opt-out added later takes effect within a day or two**, because every bridged post is checked again at least daily.
- **Native posts aren't moderated at all.** The backend indexes every valid `app.tortok.video.post` record from any account, and an operator has no way to keep one out ([Native posts](#native-posts)).
- **The app has no moderation controls**: no report, block or mute ([The app](#the-app)).
- **Most of the moderation strategy isn't built**, including what must hold before sign-up opens beyond the team ([Implementation status](#implementation-status)).

The strategy is [Decision 0013](decisions/0013-moderation-strategy.md). For bridged posts in v1, [Decision 0023](decisions/0023-bridged-bluesky-posts-what-the-v1-bridge-indexes.md) revises it.

## Labels

`backend/src/atproto/labels.ts` stores the atproto labels the bridge reads in the `labels` table, whatever happens to the label's subject ([Decision 0023](decisions/0023-bridged-bluesky-posts-what-the-v1-bridge-indexes.md), item 2). [`backend.md`](backend.md) describes the table. Labels reach it from two places:

- Self-labels. The bridge's firehose stores the ones on a candidate post, meaning a square or portrait video post. A post that isn't a candidate is dropped before its labels are read. The poller stores the ones on the author's profile.
- The labels Bluesky's AppView returns with `app.bsky.feed.getPosts` and `app.bsky.actor.getProfiles`. The poller asks unauthenticated and sends no `atproto-accept-labelers` header, so these come from Bluesky's own moderation labeler.

A label counts while it is live, meaning not negated and not expired (`labelledAny`). The match is on the subject and the value alone. It doesn't look at who made the label, or at which version of the record the label was put on, so a label on an earlier version of a post or profile still counts against the current one.

The backend subscribes to no labeler and tortok runs none, so nothing writes a label of tortok's own. Labels stay in the backend: a feed item carries none, and the app reads none.

## What keeps a bridged post out

`backend/src/services/bridgePolicy.ts` holds the rule. The bridge's firehose and its poller both apply it, from what is stored in `labels` and `bridge_authors`. [`backend.md`](backend.md#bluesky-bridge) has the mechanics under Bluesky bridge, with a diagram of a bridged post's life from indexing to deletion.

A bridged post isn't indexed, or is deleted at its next check, when any of these holds:

- It has a live label in `BRIDGE_NSFW_LABELS`. The default set is `porn`, `sexual`, `nudity`, `graphic-media`, `gore`, `!hide` and `!takedown` (`backend/src/config.ts`).
- Its author's account has a live label in that set, on their DID or on their profile record.
- Its author has opted out, with `#nobridge` in their bio or display name, or with a live `!no-unauthenticated` label on their DID or profile record. An author sets that label themselves, but the rule takes it from any source.
- Bluesky's AppView no longer returns it. That covers a post that was deleted, taken down or hidden from logged-out viewers.

An excluded author loses every bridged post at once. Their own `app.tortok.video.post` rows are left alone.

The firehose applies the rule when a post arrives. The poller applies it at every check of a post and reads each author about once a day, so a label or an opt-out added later takes the posts out within a day or two ([Decision 0024](decisions/0024-the-bridge-keeps-only-the-posts-it-still-re-reads.md)).

The feed adds one guard. It serves a bridged post only while its check is under a day overdue, so a stopped poller empties the feed of bridged posts within two days ([Decision 0025](decisions/0025-the-feed-leaves-out-a-bridged-post-whose-check-is-overdue.md)). `BRIDGE_ENABLED=false` switches the bridge off.

## Native posts

The AppView indexes every valid `app.tortok.video.post` record from any account the relay carries, with no allowlist and no per-account limit ([`auth-signup.md`](auth-signup.md)). None of the moderation above touches them:

- The record has no label field, and no stored label is applied to a native post.
- The feed query has no label condition. It serves every native row that has a magnet (`backend/src/services/feedView.ts`).
- A native row goes when its author deletes the record or edits it into one that isn't valid, when a boot's backfill finds the PDS no longer lists it, or when the subscription gives up on an edit of it after three failures. None of those is a moderation act. Jetstream `account` events, which carry takedowns and deactivations, are ignored.
- A native record's `createdAt` isn't bounded, and the feed is in date order, so a record dated in the future sits at the top of the feed ([`backend.md`](backend.md#constraints)).

An operator has no way to keep a native post out. The backend has no admin or report endpoint and no blocklist. A row deleted from Postgres by hand comes back at the next boot, when the backfill lists every known account's records again and indexes them (`backend/src/services/atprotoIngest.ts`).

## The app

The app has no moderation controls: no report, block or mute, no label preferences, no setting for adult content and no age check. Any atproto account can sign in ([`auth-signup.md`](auth-signup.md)). A bridged post links to its page on Bluesky (`tortok/app/(tabs)/index.tsx`).

## Constraints

- The bridge's rule reads labels and the two opt-out signals. It never reads a post's text, hashtags or video, so an adult post that nobody has labelled is served.
- Only Bluesky's moderation labeler and authors' self-labels are heard. A label from any other labeler never reaches `labels`.
- A label is acted on at the post's next check, which is at most a day away.
- A labeler's label is only ever added. Whether a withdrawn one clears is unchecked ([`backend.md`](backend.md), Deferred).
- Bridged adult content is kept out for every viewer. No setting shows it ([Decision 0023](decisions/0023-bridged-bluesky-posts-what-the-v1-bridge-indexes.md), item 1).
- The label set comes from the environment (`BRIDGE_NSFW_LABELS`), so changing it means a deploy or a machine update.

## Implementation status

**Implemented:**

| Part | Where |
|---|---|
| Label storage, with negation and expiry | `backend/src/atproto/labels.ts`; `backend/src/__tests__/labels.test.ts` |
| Bridged posts kept out by label, on the post or on its author | `backend/src/services/bridgePolicy.ts`, `bskyFirehose.ts` and `bskyEngagementPoller.ts` beside it; `backend/src/__tests__/bskyBridge.test.ts` |
| Bridge opt-out (`#nobridge`, `!no-unauthenticated`) | the same files |
| Bridged posts leave the feed when their checks stop | `backend/src/services/feedView.ts` |

**Deferred:**

Item numbers are [Decision 0013](decisions/0013-moderation-strategy.md)'s. Its "launch criteria" are the list that must hold before sign-up opens beyond the team.

| Part | Gap | Tracking |
|---|---|---|
| Sign-up kept to the team | Nothing enforces it. Any account signs in and any account's records are indexed. The app can't publish, and that is the only limit: any other atproto client can write a valid record today, and production would index and serve it. | [Phase 3 plan](../plans/phase-3-atproto.md), Unit 3 |
| Labeler subscriptions (items 1, 2, 4) | Neither the backend nor the app subscribes to a labeler, and labels aren't passed to the app. | Launch criteria. The [Phase 3 plan](../plans/phase-3-atproto.md) points at [`release-plan.md`](../plans/release-plan.md) for it, which doesn't list it |
| A tortok labeler and its review queue (items 5, 10, 12) | tortok runs no labeler, no Ozone and no queue. | Decision 0013 puts Ozone in Phase 4 |
| Classifier at upload (item 10) | Nothing uploads a video, so nothing classifies one. | Launch criteria; follows Unit 3 |
| User reports (item 10) | No report endpoint and no report button. | None yet |
| Illegal-content floor for native posts (item 7) | Nothing can refuse or remove a native record. | None yet |
| DMCA (item 8) | The repo has no takedown address or form and no record of strikes. It doesn't say whether an agent is registered. | Launch criteria |
| UK Online Safety Act duties (item 9) | The repo has no content policy, risk assessment or named manager. | Launch criteria |
| Adult-content setting and the UK age gate (item 11) | No per-viewer setting, no geo detection and no age-verification provider. Bridged adult posts aren't indexed, so there is nothing to show. | Launch criteria |
| Appeals (item 6) | An author whose post is kept out isn't told, and has no route to appeal. | None yet |
| Deletion across the network | No test shows a record deleted on a PDS leaving another AppView, which the launch criteria ask for. | Launch criteria |
| Account events | Jetstream `account` events, which carry takedowns and deactivations, are ignored. | Phase 4 ([`backend.md`](backend.md#implementation-status)) |

## Decisions behind this

- [Decision 0013 — Moderation strategy (labelers, illegal-content floor, UK age gate)](decisions/0013-moderation-strategy.md)
- [Decision 0023 — Bridged Bluesky posts: what the v1 bridge indexes](decisions/0023-bridged-bluesky-posts-what-the-v1-bridge-indexes.md)
- [Decision 0024 — The bridge keeps only the posts it still re-reads](decisions/0024-the-bridge-keeps-only-the-posts-it-still-re-reads.md)
- [Decision 0025 — The feed leaves out a bridged post whose check is overdue](decisions/0025-the-feed-leaves-out-a-bridged-post-whose-check-is-overdue.md)
