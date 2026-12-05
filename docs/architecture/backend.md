# Backend / AppView

The backend (`backend/`) is the server behind TorTok's feed. It's an AppView: in AT Protocol (atproto) terms, a service that reads the records people publish and keeps its own index of them. It indexes the `app.tortok.video.post` records that authors publish on their PDS, the server that holds an account and its data, and serves them to the app as a read-only feed.

*This page gives the backend's design: its parts, what each promises, and what the code can't tell you. For how a part works, read the source each section names. The reasons are in the [decisions](#decisions-behind-this) at the end, what isn't built yet is under [Implementation status](#implementation-status), and terms such as PDS and AppView are in the [glossary](../glossary.md).*

## In short

- **It's an index, not a store.** Postgres holds what the backend has read from the network, and nearly all of it can be rebuilt from there ([Database](#database)). Video bytes never pass through the backend.
- **One process does everything**: the API, the ingest, the Bluesky bridge and the schema setup.
- **Nothing signs in to it.** It has no accounts and no write routes ([HTTP surface](#http-surface)).
- **Native posts arrive on a stream.** Ingest follows Jetstream, a stream of the records being written on every PDS, and checks each one ([atproto ingest](#atproto-ingest)).
- **Bluesky's video posts are bridged in, behind a switch**, and a poller decides which reach the feed and for how long ([Bluesky bridge](#bluesky-bridge)).
- **The feed is newest first**, with no ranking or personalisation ([Videos and feed](#videos-and-feed)).
- **Production is one always-on Fly.io machine, deployed by hand** ([Deployment and configuration](#deployment-and-configuration)).

![The backend process: the network, the three services that write the index, Postgres, the routes that read it, and the app](diagrams/backend-process.svg)

*The backend process, read left to right the way data moves. Source: [`diagrams/backend-process.d2`](diagrams/backend-process.d2).*

## HTTP surface

There are four routes, all `GET` and all public (`backend/src/index.ts`, `backend/src/routes/`). The backend has no auth and no route takes a body. Sign-in is atproto OAuth on the client, against the user's own PDS ([Decision 0007](decisions/0007-signup-and-spam-prevention.md)).

| Path | Returns |
|---|---|
| `/health` | The state of the process and of what it depends on |
| `/videos/feed` | A page of indexed posts |
| `/videos/:id` | One indexed post, by AT-URI |
| `/blob/:did/:cid` | An indexed author's poster, avatar or `.torrent` file |

`/health` answers 200 whenever the server is serving, and says in its body when Postgres can't be reached or a stream has stalled. An outage is reported and not failed, so that Fly doesn't route around the only machine. The smoke check reads the body.

### Videos and feed

The feed holds native posts and the bridged posts the poller has qualified, newest first by the record's `createdAt`. It has no ranking, following filter or personalisation, and no like or view counts.

Each item says how to play it:

- **`torrent`**, for a native post: the magnet link, the `.torrent` file's address, and every source to fetch it from: this AppView's trackers, and `<origin>/v/<infohash>` on each origin in `CONTENT_ORIGIN_URLS` ([Decision 0022](decisions/0022-clients-learn-extra-video-sources-from-their-appview.md), [Decision 0028](decisions/0028-a-record-names-its-video-by-hash-alone-the-appview-supplies-its-sources.md)).
- **`hls`**, for a bridged post: Bluesky's playlist, played over plain HTTP with no P2P ([Decision 0010](decisions/0010-bluesky-video-bridge.md)).

The blob route fetches a poster, avatar or `.torrent` from the author's own PDS and checks the bytes against the CID before serving them. A CID names its content, so the response is cacheable for good.

A bridged post is served only while the bridge keeps checking it ([What the feed is promised](#what-the-feed-is-promised)).

## Database

Postgres holds an index, never the source of truth ([Decision 0017](decisions/0017-appview-postgres-is-a-rebuildable-index.md)). One file, `backend/src/db/schema.sql`, sets it up on every boot. There are no migrations: a change is an idempotent statement added to that file.

![The six tables and the joins the code makes between them](diagrams/backend-schema.svg)

*The tables. The dashed lines are joins the code makes, not constraints. Source: [`diagrams/backend-schema.d2`](diagrams/backend-schema.d2).*

| Table | Holds | Written by |
|---|---|---|
| `posts` | Indexed posts, native and bridged | Ingest, and the bridge |
| `profiles` | Native authors, as resolved from their own PDS | Ingest |
| `bridge_authors` | Bridged posts' authors, as Bluesky's AppView describes them | The poller |
| `labels` | Every atproto label seen | The bridge |
| `ingest_cursor` | How far each stream has been read | Ingest, and the firehose |
| `known_accounts` | The accounts backfilled at boot | Ingest |

The last two are operator-local: a rebuild needs them and can't get them from the network. Everything else can be rebuilt, each as far back as its source reaches. Native posts come back whole, from the backfill of every known account. Bridged posts have no backfill, and come back only from what Jetstream still holds, about 36 hours.

`bridge_authors` is kept apart from `profiles` so that the bridge never overwrites a native author's verified row.

## atproto ingest

Ingest (`backend/src/services/atprotoIngest.ts`) writes native posts into the index. It follows Jetstream for `app.tortok.video.post` records from every PDS the relay carries. At boot it also lists again the records of every account it knows, which catches what the stream missed. [Federation](federation.md#appview) draws a record's whole path, from publishing to playback.

![The states of a Jetstream subscription: connecting, reading, paused, and waiting to reconnect](diagrams/jetstream-subscription.svg)

*One Jetstream subscription (`backend/src/services/jetstream.ts`). Ingest and the bridge's firehose each run one. Source: [`diagrams/jetstream-subscription.d2`](diagrams/jetstream-subscription.d2).*

What it promises:

- **Only valid records are indexed.** Each is checked against the Lexicon (`atproto/videoPost.ts`), and an edit that makes a record invalid removes it. The check is stricter than the Lexicon in two places, which another client must meet to be indexed: each hashtag begins with `#`, and `infoHash` is lowercase hex and equal to the magnet's. Where it is looser is in the source.
- **An author is resolved from their own sources**, not from Bluesky's AppView: the DID document, then the PDS it names (`atproto/identity.ts`). A handle is shown only if it points back at the DID.
- **A stream resumes where it stopped.** Each subscription saves a cursor, and writes are idempotent, so events read twice change nothing.
- **One bad event can't hold a stream.** An event that keeps failing while the database takes writes is skipped. Too many skips in an hour stop the stream, and `/health` reports it stalled.

An account becomes known when the stream first shows it posting a valid record, or by being named in `INGEST_SEED_DIDS`.

## Bluesky bridge

The bridge brings Bluesky's own video posts into the feed (Decisions 0010, 0023 and 0024). It runs when `BRIDGE_ENABLED=true`, which production sets in `backend/fly.toml`. It is two services, started together (`backend/src/services/bskyBridge.ts`).

![The life of a bridged post's row: awaiting a check, unqualified, in the feed, left out, deleted](diagrams/bridge-post-lifecycle.svg)

*One bridged post's row, from the firehose indexing it to the poller deleting it. Only the green state is in the feed. Source: [`diagrams/bridge-post-lifecycle.d2`](diagrams/bridge-post-lifecycle.d2).*

### Firehose

The firehose (`services/bskyFirehose.ts`) reads every Bluesky post from a Jetstream subscription of its own, so that its load and failures stay off native ingest. An hour's measurement put that load at about 2% of a core.

It indexes the posts that could be bridged: those with a video that is square or portrait. It leaves out a post its author labelled with a value in `BRIDGE_NSFW_LABELS`, and any post by an excluded author.

### Engagement poller

The poller (`services/bskyEngagementPoller.ts`) reads each bridged post again from Bluesky's AppView, more often while the post is new and at least daily, and decides whether it stays.

- **A post qualifies** for the feed on enough likes, enough reposts, or an author with enough followers.
- **A post is deleted** when Bluesky no longer returns it, when it gains a label in that set, or when its author is excluded. It is also deleted when its checks end: after 7 days if it never qualified, and after 30 if it did.
- **An author is excluded** by `#nobridge` in their profile, or by `!no-unauthenticated` or a label in that set on their account (`services/bridgePolicy.ts`).

The thresholds and the ages are settings, which `backend/.env.example` lists with their defaults.

### What the feed is promised

- **Nothing is served before its first check.** The firehose indexes a new author's posts before the poller has read that author, and none of them reaches the feed until it has.
- **Nothing is served long after its last check** ([Decision 0025](decisions/0025-the-feed-leaves-out-a-bridged-post-whose-check-is-overdue.md)). The feed leaves out a post whose check is more than a day overdue. So a served post was read from Bluesky within the last two days, whatever state the poller is in. An opt-out can go unseen for three.
- **Switching the bridge off drains the feed** over one to two days. The rows stay, so the posts are served again once the poller has read them. To take bridged posts out at once, delete the rows as well; deleted rows don't come back by themselves.
- **Labels are matched on their value alone.** That is sound while Bluesky's moderation labeler and self-labels are the only sources. A second labeler needs a set of trusted sources beside the set of values.

## Local development

`scripts/dev-up.sh` starts the backend with a local tracker and content server ([infrastructure](infrastructure.md#local-stacks)). It reads the real network, and its feed starts empty: it backfills only the accounts in `INGEST_SEED_DIDS`, which is unset by default. It needs no `backend/.env`, and `backend/.env.example` documents every setting.

`npm test` in `backend/` runs Jest. The integration tests use a real Postgres and make a throwaway database each. Under Jest the database module has no development default, so a test that loads it before setting `DATABASE_URL` fails and can't touch the development database.

## Deployment and configuration

Production is the Fly app `tortok-api` (`backend/fly.toml`, `backend/Dockerfile`), reached publicly as `appview.tortok.app`. [Infrastructure](infrastructure.md) maps everything TorTok runs. These facts are in no file:

- **One machine, always on.** The count is set with `fly scale count`, not in `fly.toml`. A stopped machine would miss Jetstream events, and a gap longer than Jetstream holds is lost for accounts that aren't known.
- **Deploys are by hand**, with `npm run deploy:backend` from a clean `main`. Nothing deploys on merge, so a merged change to the feed's shape fails the smoke check until it is deployed.
- **The public name is set up in Cloudflare.** `appview.tortok.app` is a proxied CNAME to the Fly app in a zone whose SSL mode is Full. A Cache Rule lets Cloudflare keep `/blob/*` and nothing else. The Fly certificate is validated through an unproxied `_acme-challenge.appview` CNAME.
- **Bot Fight Mode stays off** on both Cloudflare zones. It answers clients it takes for bots with a challenge, and the AppView's clients are apps and servers, which can't answer one. While it was on, it failed every smoke check from GitHub's runners.
- **The image has no `psql`.** To read production's database, run a Node script on the machine with `fly ssh console`.

### Smoke check

`scripts/smoke.mjs` is a read-only check of a running backend: its health, the feed's shape, and that a few of the feed's videos can be fetched. `.github/workflows/smoke.yml` runs it against production every 15 minutes and opens an issue when it fails. The deploy script runs it too.

## Constraints

- **Single process.** The API shares a process with ingest and the bridge, which is why its machine can never stop.
- **A native post's `createdAt` decides its place in the feed, and nothing bounds it.** A record dated in the future sits at the top of the feed until that date passes.
- **A browser on another origin can't load blobs as images**, because every response carries `Cross-Origin-Resource-Policy: same-origin`. It can still read the feed.
- **The database only grows.** The poller rewrites a row at every check, and nothing prunes `bridge_authors` or `labels`. Fly Postgres turns read-only when its volume is 90% full.
- **A restart of the database ends the API process.** Fly starts it again, and the streams resume from their cursors.

## Implementation status

**Implemented:** the feed and blob routes, ingest with its backfill, the bridge, and the Fly deployment. The code is in `backend/src/`, under `routes/`, `services/`, `atproto/` and `db/`.

**Deferred:**

| Part | Gap | Tracking |
|---|---|---|
| Account lifecycle | Jetstream `account` events (takedown, deactivation) are ignored, and known accounts are never removed. | Phase 4 |
| Withdrawn labeler labels | The poller only adds a labeler's labels. One withdrawn without a negation would stay live, and how Bluesky's AppView reports a withdrawal hasn't been checked. | [Decision 0024](decisions/0024-the-bridge-keeps-only-the-posts-it-still-re-reads.md), walk-back options |
| A poller batch that always fails | One failing batch is retried for ever, and nothing behind it is checked. Deleting the failing post was tried and dropped: an AppView that fails some requests gets good posts deleted. Not built: a retry time for each post. | None yet |
| Database growth | Not built: a narrow table for the poller's queue, so that a check stops rewriting the `posts` row, and pruning of `bridge_authors` and `labels`. The resize of 2026-11-24 buys months. | None yet |
| A dump of the operator-local tables | Decision 0017 item 7 has them dumped each day to a private R2 bucket outside Fly, starting before Phase 4. Nothing takes one. | None yet |
| Posts whose video Bluesky doesn't serve | Bluesky's AppView can return a post whose playlist answers 404, and the bridge qualifies it like any other. Not built: fetching the playlist before a post qualifies. Nothing limits one author's share of a feed page either. | None yet |
| Production's bridge switch | The smoke check passes `bridge: off`. A bridge switched off by hand on the machine stays off unnoticed until the next deploy. | None yet |
| Smoke check: native posts | Production's 50 newest posts are all bridged, so the torrent checks run on nothing and pass. Not built: checking named posts. | None yet |
| Smoke check: a stranger's record | Any account can publish a valid native record whose webseed is dead, and it would fail the run. | None yet |
| Seeder worker | Decision 0005 item 2 moves the seeder into a worker of its own beside the AppView. No seeder runs. | [p2p-torrent](p2p-torrent.md#implementation-status) |
| Social graph | No follows or likes are indexed or served. | [federation](federation.md#implementation-status) |
| View recording | Nothing records views. | [`open-problems/view-counting.md`](open-problems/view-counting.md), Phase 4 |

## Decisions behind this

- [Decision 0005 — Backend stays Node + TypeScript; evolves into an AppView](decisions/0005-backend-node-appview.md)
- [Decision 0006 — Migration path from the Swift prototype](decisions/0006-migration-from-swift.md) — phased the legacy feed and email/password backend out.
- [Decision 0007 — Signup UX and spam prevention](decisions/0007-signup-and-spam-prevention.md) — login is atproto OAuth; the backend holds no passwords.
- [Decision 0010 — Bridge Bluesky video posts into the feed](decisions/0010-bluesky-video-bridge.md) — the bridge this process runs.
- [Decision 0017 — The AppView's Postgres is a rebuildable index, one of many](decisions/0017-appview-postgres-is-a-rebuildable-index.md) — Postgres is a derived index; clients choose their AppView at runtime.
- [Decision 0022 — Clients learn extra video sources from their AppView](decisions/0022-clients-learn-extra-video-sources-from-their-appview.md) — the `sources` on each feed item.
- [Decision 0023 — Bridged Bluesky posts: what the v1 bridge indexes](decisions/0023-bridged-bluesky-posts-what-the-v1-bridge-indexes.md) — which posts the bridge keeps out, by label and opt-out.
- [Decision 0024 — The bridge keeps only the posts it still re-reads](decisions/0024-the-bridge-keeps-only-the-posts-it-still-re-reads.md) — a bridged post is deleted when its checks end.
- [Decision 0025 — The feed leaves out a bridged post whose check is overdue](decisions/0025-the-feed-leaves-out-a-bridged-post-whose-check-is-overdue.md) — the feed's condition on bridged rows.
