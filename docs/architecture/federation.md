# Federation (atproto)

TorTok keeps no accounts and no posts of its own. Both live on the AT Protocol network, atproto for short, which is the network Bluesky runs on. A video post is a record in its author's own repository, on the server that already holds their account. This page says how each part of TorTok uses that network, and what TorTok depends on others to run.

*This page gives the design. How each part works is in [backend](backend.md) and [client](client.md), and in the source they name. The reasons are in the [decisions](#decisions-behind-this) at the end, what isn't built yet is under [Implementation status](#implementation-status), and terms such as PDS and AppView are in the [glossary](../glossary.md).*

## In short

- **An account is one the user already has.** TorTok creates no accounts and holds no keys ([Identity](#identity)).
- **A post is a record of one type, `app.tortok.video.post`.** It names the video's torrent, and the video itself isn't in it ([Lexicon](#lexicon)).
- **The app can't publish yet.** A script wrote the records that exist ([Publishing](#publishing)).
- **The AppView indexes the whole network, not one server**, and anyone can run another from the same records ([AppView](#appview)).
- **Bluesky's video posts come into the feed, and nothing goes back** ([Bluesky bridge](#bluesky-bridge)).
- **TorTok runs no relay, no PLC directory and no PDS.** It depends on Bluesky's, and on each author's own server ([Outside services](#outside-services)).

![A native post from publishing to playback, as a sequence between the publisher, the content origin, the author's PDS, Jetstream, the AppView, Postgres and the app](diagrams/native-post-flow.svg)

*A native post from publishing to playback. Source: [`diagrams/native-post-flow.d2`](diagrams/native-post-flow.d2). A bridged post's path is drawn in [backend](backend.md#bluesky-bridge).*

## Identity

An account is a DID, a permanent ID that stays the same when the account's name or server changes. It is either a `did:plc` or a `did:web` ([Decision 0003](decisions/0003-identity-dids.md)). TorTok creates no DIDs and holds no keys: a user signs in with the atproto account they already have ([Decision 0019](decisions/0019-v1-uses-existing-pds-via-oauth.md), [auth-signup](auth-signup.md)).

The AppView resolves an author from the author's own sources, not from Bluesky's AppView: the DID document, then the PDS it names. It shows a handle only if the handle points back at the same DID. The feed names every post by its AT-URI and every author by their DID.

## Lexicon

A Lexicon is atproto's schema for a type of record. TorTok's record types live under `app.tortok.*`, the reverse-DNS namespace of `tortok.app` ([Decision 0012](decisions/0012-lexicon-namespace.md)). One exists, `app.tortok.video.post`, defined in `lexicons/app/tortok/video/post.json`.

A record carries the video's magnet link and info hash, which name bytes that are not in the repo. It names no host: no tracker and no webseed, so that nobody controls a video by controlling a name in its record ([Decision 0028](decisions/0028-a-record-names-its-video-by-hash-alone-the-appview-supplies-its-sources.md)). It also carries a caption, hashtags, a duration, and two blobs on the author's PDS: the poster and the post's `.torrent` file ([Decision 0020](decisions/0020-torrent-metadata-as-pds-blob.md)).

The schema file in the repo is the only copy. Nothing publishes it to the network, and nothing resolves it at runtime. The AppView checks records with a validator of its own, so "valid" here means valid by that validator, which differs from the Lexicon in a few places ([backend](backend.md#atproto-ingest)).

## Publishing

The app doesn't publish records. The ones that exist come from `scripts/seed-fixtures.mjs`, which writes the five test clips into the dev account's repo.

The namespace is public. Any atproto client can write an `app.tortok.video.post` record into its user's repo, and the AppView indexes every valid one it sees.

## AppView

The AppView reads the network, not one PDS ([Decision 0017](decisions/0017-appview-postgres-is-a-rebuildable-index.md)). It hears of every new record through Jetstream, checks it, resolves its author and indexes it ([backend](backend.md#atproto-ingest)). Its Postgres is an index that can be rebuilt from the network. Blobs stay on the author's PDS, and the AppView serves them from there.

A client picks its AppView by URL. The app defaults to TorTok's, `https://appview.tortok.app`, and a user can enter another in Profile ([client](client.md#api-client)). The app calls the AppView directly and without a session: the API is public and read-only, and requests don't go through the user's PDS.

## Bluesky bridge

The bridge brings Bluesky's video posts into TorTok's feed, and it is inbound only ([Decision 0010](decisions/0010-bluesky-video-bridge.md)). Three decisions set its rules, and how it is built is in [backend](backend.md#bluesky-bridge):

- **What reaches the feed** ([Decision 0023](decisions/0023-bridged-bluesky-posts-what-the-v1-bridge-indexes.md)). A square or portrait video post, once it has enough likes, reposts or author followers. Not one labelled NSFW, and not one whose author opted out with `#nobridge` or the `!no-unauthenticated` label.
- **How long it stays** ([Decision 0024](decisions/0024-the-bridge-keeps-only-the-posts-it-still-re-reads.md)). 30 days, re-checked at least daily. A label or opt-out added in that time takes it out within a day or two. An author who opts back in is bridged again from their next post.
- **What happens when a check is late** ([Decision 0025](decisions/0025-the-feed-leaves-out-a-bridged-post-whose-check-is-overdue.md)). The feed leaves the post out until it has been read again.

A bridged post plays from Bluesky's own HLS stream. TorTok doesn't copy or re-host it, and it gets no P2P. The app marks it with a "via Bluesky" badge that opens the post on bsky.app.

Nothing flows the other way. TorTok writes no `app.bsky.*` records, and the app offers no likes, replies or follows on any post.

## Outside services

TorTok runs no relay, no PLC directory and no PDS. It depends on these, and `backend/.env.example` names the setting for each one the backend uses:

| Service | Used for |
|---|---|
| Bluesky's Jetstream | Both streams: TorTok's records and the bridge's video posts |
| The PLC directory, `plc.directory` | `did:plc` documents |
| Each author's PDS | Backfill, the profile record, blobs |
| `bsky.social` | Resolving a handle at sign-in |
| Bluesky's AppView | The bridge's engagement counts, labels and profiles |
| Bluesky's video service and CDN | Bridged posts' playlists and thumbnails, and their authors' avatars |
| Google's and Twilio's public STUN servers | WebRTC between viewers, until the app names its own ([p2p-torrent](p2p-torrent.md#trackers-and-turn)) |

Sign-in also depends on `tortok.app`, which TorTok runs: a PDS fetches the OAuth client metadata from it at every sign-in ([auth-signup](auth-signup.md#sign-in)).

## Constraints

- The AppView accepts only `did:plc` and `did:web` DIDs.
- There is one subscriber for each Jetstream stream. If it is down for longer than Jetstream holds events, records posted in the gap by accounts the AppView doesn't yet know are missed ([backend](backend.md#deployment-and-configuration)).
- The feed is read-only. Phase 3 ships no likes or follows.

## Implementation status

**Implemented:** the Lexicon, the validator, identity resolution, ingest with backfill, the inbound bridge, sign-in with an existing account, choosing an AppView by URL, and a throwaway PLC and PDS for the end-to-end tests (`test-network/`).

**Deferred:**

| Part | Gap | Tracking |
|---|---|---|
| Publishing from the app | The app writes no records; recording and upload aren't built. | [Phase 3 plan](../plans/phase-3-atproto.md), Unit 3 |
| The prompt to post natively | Decision 0010 item 7 has the app invite a bridged post's author to post to TorTok. Nothing in the app does. | None yet |
| Social graph | No follows or likes. They will be Bluesky's `app.bsky.graph.follow` and `app.bsky.feed.like` records (Decision 0012 item 3). | Later phase |
| Payout Lexicons | `app.tortok.payout.destination` and `app.tortok.payout.pool` (Decision 0012 item 1) aren't written. | [monetization](monetization.md) |
| AppView by service DID | The app takes an AppView URL. Naming one by its service DID and proxying through the PDS (Decision 0017 item 4) isn't built. | [Phase 3 plan](../plans/phase-3-atproto.md), decision 4 of Unit 2.5 |
| AppView discovery and self-hosting | No declaration records (Decision 0017 item 6) and no self-hosting guide (item 5). | Phase 4 or later |
| Labeler subscriptions | The bridge reads the labels Bluesky's AppView returns, and self-labels. No labeler is subscribed to, and TorTok runs none (Decisions 0013 and 0023). | [moderation](moderation.md) |
| Account events | Ingest ignores Jetstream `account` events. | [backend](backend.md#implementation-status), Phase 4 |
| `did:web` setup guide | Decisions 0003 and 0019 (item 4) say TorTok documents the DNS setup. No such guide exists. | None yet |
| Own PDS | TorTok runs no PDS. | [`open-problems/own-pds.md`](open-problems/own-pds.md) |

## Decisions behind this

- [Decision 0002 — Federation protocol is AT Protocol](decisions/0002-atproto-federation.md)
- [Decision 0003 — Identity uses DIDs](decisions/0003-identity-dids.md)
- [Decision 0010 — Bridge Bluesky video posts into the feed](decisions/0010-bluesky-video-bridge.md)
- [Decision 0012 — Lexicon namespace governance](decisions/0012-lexicon-namespace.md)
- [Decision 0017 — The AppView's Postgres is a rebuildable index, one of many](decisions/0017-appview-postgres-is-a-rebuildable-index.md)
- [Decision 0019 — v1 uses each user's existing PDS through atproto OAuth](decisions/0019-v1-uses-existing-pds-via-oauth.md)
- [Decision 0020 — Video posts carry their torrent metadata as a PDS blob](decisions/0020-torrent-metadata-as-pds-blob.md)
- [Decision 0023 — What the v1 bridge indexes](decisions/0023-bridged-bluesky-posts-what-the-v1-bridge-indexes.md), based on the [labels spike](decisions/spikes/bluesky-labels-on-bridged-video-posts.md)
- [Decision 0024 — The bridge keeps only the posts it still re-reads](decisions/0024-the-bridge-keeps-only-the-posts-it-still-re-reads.md)
- [Decision 0025 — The feed leaves out a bridged post whose check is overdue](decisions/0025-the-feed-leaves-out-a-bridged-post-whose-check-is-overdue.md)
