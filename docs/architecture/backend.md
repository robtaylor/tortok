# Backend / AppView

The backend (`backend/`) is the server behind tortok's feed. It's an AppView: in AT Protocol (atproto) terms, a service that reads the records people publish and keeps its own index of them. It indexes the `app.tortok.video.post` records that authors publish on their PDS, the server that holds an account and its data, and serves them to the app as a read-only feed.

*This page describes the code as it is today. The reasons are in the [decisions](#decisions-behind-this) at the end, what isn't built yet is under [Implementation status](#implementation-status), and terms such as PDS and AppView are in the [glossary](../glossary.md).*

## In short

- **It's an index, not a store.** Postgres holds what the backend has read from the network ([Decision 0017](decisions/0017-appview-postgres-is-a-rebuildable-index.md)). Everything in it can be rebuilt from the network except the stream cursors and the list of known accounts ([Database](#database)). Video bytes never pass through the backend.
- **One process does everything.** A single Node + TypeScript Express process runs the API, the ingest, the Bluesky bridge and the schema setup ([Process and boot](#process-and-boot)). Why it stays on Node and TypeScript and grows into an AppView is [Decision 0005](decisions/0005-backend-node-appview.md).
- **Nothing signs in to it.** It has no accounts, no auth and no write routes: content reaches it only through atproto. Every route is public and read-only ([HTTP surface](#http-surface), [Auth](#auth)).
- **Native posts arrive on a stream.** Ingest follows Jetstream, a stream of the records being written on every PDS the relay carries. It checks each record, resolves its author and writes a row ([atproto ingest](#atproto-ingest)).
- **Bluesky's video posts are bridged in, behind a switch.** With `BRIDGE_ENABLED=true`, a second stream indexes them, and a poller decides which reach the feed and for how long ([Bluesky bridge](#bluesky-bridge)).
- **The feed is newest first.** It has no ranking, following filter or personalisation. It also serves each post's poster, avatar and `.torrent` file from its own blob route ([Videos and feed](#videos-and-feed)).
- **Production is one always-on Fly.io machine, deployed by hand.** A smoke check reads it every 15 minutes ([Deployment and configuration](#deployment-and-configuration)).

![The backend process: the network, the three services that write the index, Postgres, the routes that read it, and the app](diagrams/backend-process.svg)

*The backend process, read left to right the way data moves. Source: [`diagrams/backend-process.d2`](diagrams/backend-process.d2). [Database](#database) lists which part touches which table.*

## Process and boot

`backend/src/index.ts` builds the Express app and starts it.

### Middleware

The middleware stack is `helmet`, `cors` and `morgan` (`combined` in production, `dev` otherwise). No body parser is mounted, since no route takes a body.

CORS allows every origin when `ALLOWED_ORIGINS` is unset or `*`. Otherwise it allows the comma-separated list, split on commas without trimming. It doesn't allow credentials.

### Settings

Settings are read when the modules load, before `start()` runs. A bad one throws there as an uncaught exception, without the "Failed to start server" log line. A setting is bad when it is:

- `DATABASE_URL` or `TRACKER_URLS` missing in production, or set but empty anywhere;
- a malformed DID in `INGEST_SEED_DIDS`;
- a `BRIDGE_ENABLED` that is neither `true` nor `false`;
- a `BRIDGE_*` number that isn't above zero;
- `BRIDGE_RECHECK_DAYS` below `BRIDGE_QUALIFY_DAYS`.

### Boot order

`start()` then runs:

1. `initializeDatabase()` applies `db/schema.sql`. A failure here exits the process with code 1.
2. [atproto ingest](#atproto-ingest) and, when `BRIDGE_ENABLED=true`, the [Bluesky bridge](#bluesky-bridge), both at once. Inside the bridge the firehose starts first, then the poller. A failure in either exits the process with code 1. With `BRIDGE_ENABLED` unset or `false` the bridge doesn't run.
3. `app.listen(PORT)`, default port 8080.

### Shutdown

On `SIGTERM` or `SIGINT` the process shuts down once, in order:

1. It stops the HTTP server, closing idle keep-alive connections, while it stops ingest and the bridge. Each of those saves its cursor, and the poller finishes its batch.
2. It closes the Postgres pool once in-flight requests have drained.
3. It exits 0.

An error in any step exits 1, and an 8-second deadline forces exit 1 if shutdown stalls.

Shutdown can run past that deadline. Stopping a stream means finishing every event it has queued, and ingest also waits for a boot backfill that is still running. During a replay or a backfill that can take longer than the deadline, and the process then exits 1 without its last cursor save. Little is lost: the cursor is saved every 5 s and replayed events change nothing. This is read from the code, not observed.

### Errors

Unmatched routes return `404 {"error":"Not found"}`. Uncaught route errors return `500 {"error":"Internal server error"}`; the underlying `message` is included only when `NODE_ENV=development`. The feed and blob routes catch their own errors and answer 500 themselves.

### Response headers

`helmet`'s default headers go on every response, blobs included. Production sends `Cross-Origin-Resource-Policy: same-origin`, `Cross-Origin-Opener-Policy: same-origin`, HSTS and `X-Frame-Options: SAMEORIGIN` (checked 2026-11-28). See [Constraints](#constraints) for what the first means for a web client.

## HTTP surface

There are four routes, all `GET` and all public.

| Method | Path | Auth | Handler | Returns |
|---|---|---|---|---|
| GET | `/health` | none | `index.ts` | The state of the process and what it depends on; see [Health](#health) |
| GET | `/blob/:did/:cid` | none | `routes/blob.ts` | An indexed author's blob (poster, avatar, `.torrent`); see [Videos and feed](#videos-and-feed) |
| GET | `/videos/feed` | none | `routes/videos.ts`, `services/feedView.ts` | Indexed posts |
| GET | `/videos/:id` | none | `routes/videos.ts` | One indexed post, by URL-encoded AT-URI |

The Expo client calls `/videos/feed` and fetches the blob URLs the feed hands it (`tortok/lib/api.ts`), from the AppView it is set to ([client](client.md#api-client)).

### Health

`/health` reports:

- the status;
- `database`, Postgres reachability, tested with `SELECT 1`;
- `ingest`, which is `ok` or `stalled`;
- `bridge`, which is `ok`, `stalled` or `off`;
- the image's `GIT_SHA` and `BUILD_TIME`;
- a timestamp and `INSTANCE_DOMAIN`.

A Jetstream subscription is stalled when its cursor hasn't moved for five minutes, or when it has skipped 20 events in the last hour. Events replayed from before the cursor don't count. The bridge is also stalled when its poller's last four batches have all failed.

It always answers 200 once the server is serving. The server listens only after reaching Postgres at boot, and a later outage is reported, not failed, so Fly doesn't route around the only machine.

### Videos and feed

#### The feed

`GET /videos/feed` returns two kinds of `posts` row, interleaved:

- the indexed `app.tortok.video.post` rows, which are native posts;
- the bridged `app.bsky.feed.post` rows the engagement poller has qualified and is still re-reading.

They come newest first by the record's `createdAt`, with ties broken by AT-URI. There is no ranking, following filter or personalisation, and no like or view counts.

Pagination is by offset: `limit` (default 20, from 1 to 50) and `offset` (default 0). The response carries the items as `videos`, `nextCursor` (the next offset as a string, or `null`) and `hasMore`. `hasMore` is true whenever the page is full, so a last page that is exactly full says there is more.

#### A feed item

Each item has:

- `id` (the AT-URI) and the record `cid`;
- `author`: DID, `handle` (`null` unless it verified), display name and avatar URL, from the author's `profiles` row. A bridged post whose author has none uses their `bridge_authors` row instead: Bluesky's AppView's handle and display name, and its CDN avatar;
- `caption`, `hashtags` (each beginning with `#`), `durationSeconds`, `width`, `height`, `createdAt`;
- `posterURL`, and `playback`, which says how to play the video.

`playback` is one of two kinds:

- `kind: 'torrent'`, for native posts. It carries the record's `magnetLink`, a `torrentFileUrl`, and `sources: { webseeds, trackers }`, the extra sources the client merges into WebTorrent ([Decision 0022](decisions/0022-clients-learn-extra-video-sources-from-their-appview.md)). `trackers` is `TRACKER_URLS`. `webseeds` is empty, since tortok has no mirrors yet.
- `kind: 'hls'`, for bridged posts. It carries `url`, Bluesky's HLS playlist, played over plain HTTP with no P2P ([Decision 0010](decisions/0010-bluesky-video-bridge.md)). The poster is Bluesky's thumbnail for the video, and `durationSeconds` is 0, since Bluesky records carry no duration.

Native posts' poster, avatar and `.torrent` URLs point at the blob route on `PUBLIC_BASE_URL` (set in `fly.toml`), or on the request's own host when it's unset.

#### A post whose author isn't resolved yet

A native post's row is written before its author is resolved, and resolving never fails the event. Until the author has a `profiles` row, the feed serves the post with a null handle, name and avatar, and its poster and `.torrent` URLs answer 404.

#### How a page is read

A page is read from `idx_posts_feed`, a partial index of the servable rows in feed order. Its predicate is the first condition of the feed query's WHERE clause, so unqualified bridged rows cost a page nothing: 0.13 ms for a page at offset 40 over 305,000 bridged rows, measured.

The feed is chronological, so an author's `contentVisibilityDeclaration` doesn't apply yet. That declaration keeps a post out of ranked feeds only (Decision 0023 item 4).

#### Bridged posts are served only while they are checked

A bridged post is served only while the bridge keeps to its checks ([Decision 0025](decisions/0025-the-feed-leaves-out-a-bridged-post-whose-check-is-overdue.md)). The feed leaves out a row whose `bridge_next_check_at` is more than 24 hours before the request, by this process's clock, or is missing. `GET /videos/:id` answers 404 for such a row. The row stays, and is served again once the poller has read it.

That bounds how old a served post's last reading can be:

- The poller checks a post at least daily, so a served post was read from Bluesky no more than two days ago. A label or deletion goes unseen no longer than that.
- `#nobridge` can go unseen for three days, because it comes from the author's profile, which the poller reads once a day at most.

The index can't hold this condition, because it moves with the clock. While the poller runs it costs a page nothing measurable. Once every bridged post is overdue, a page has to pass over all of them: 40 to 160 ms at 140,000 served posts, measured on a laptop.

#### The blob route

`GET /blob/:did/:cid` serves a blob of an author in `profiles`. It fetches the blob from the PDS their DID document names (`com.atproto.sync.getBlob`) and checks the bytes against the CID (`atproto/cid.ts`).

**Caching.** The bytes go out with `Cache-Control: public, max-age=31536000, immutable`, so Cloudflare and clients cache them for good. The CID is also the `ETag`, and a request whose `If-None-Match` names it gets 304 before any lookup. The process keeps the blobs it has fetched in a 64 MB cache of its own, and concurrent requests for one blob share one fetch. A failure isn't cached, and the route has no rate limit.

**What it answers when it can't serve:**

| Status | When |
|---|---|
| 400 | The path isn't a DID and a CID |
| 404 | The author isn't in `profiles`, answered without any request, or the PDS doesn't have the blob |
| 413 | The blob is over 5 MB |
| 502 | Any other PDS error, or bytes that don't match the CID |
| 504 | The PDS can't be reached or takes over 10 s |

**Content types.** The upstream type passes through only for JPEG, PNG, WebP, GIF, AVIF and `application/x-bittorrent`. Anything else is served as `application/octet-stream`. Every blob response carries `X-Content-Type-Options: nosniff` and a sandboxing CSP, so a hostile PDS can't serve a page on this origin.

## Auth

The backend has no auth. Sign-in is atproto OAuth against the user's own PDS, run on the client ([client](client.md#authentication)); the backend holds no accounts or passwords ([Decision 0007](decisions/0007-signup-and-spam-prevention.md)). Every route is public and read-only.

## Database

Postgres holds the index in six tables, set up from one schema file on every boot.

### Connections

`backend/src/db/index.ts` owns a single `pg` pool: max 20 connections, 30 s idle timeout, 2 s connect timeout. A pool `error` event exits the process. In development every query is logged with its duration.

A query through its `query()` fails if no answer comes within 30 s, so a query on a dead connection can't hold up whatever awaits it for ever. The boot-time schema run has no such bound.

`DATABASE_URL` says where the database is:

- Outside production and outside Jest, it defaults to `postgresql://localhost:5432/tortok` when the variable is absent.
- Set but empty it is an error, in any environment.
- In production the module throws at import time if `DATABASE_URL` is unset.

SSL is set only by the URL's `sslmode`. Production on Fly connects to `tortok-db.flycast` with `sslmode=disable` over Fly's private network.

### The production database

`tortok-db` is a Fly Postgres app: one `shared-cpu-1x` machine with 512 MB and a 3 GB volume. It was resized from 256 MB and 1 GB on 2026-11-24; see [Constraints](#constraints).

### NUL characters

Postgres text can't hold U+0000, and a post's text, a tag or a display name from the network can. So the character is dropped in two places:

- `atproto/json.ts` drops it wherever JSON from the network is parsed: Jetstream messages, a PDS's `listRecords` pages, DID documents and profiles, and the AppView's replies. So validation, de-duplication and label matching all see the string that is stored.
- `query()` drops it from string parameters too, as the backstop for a string that came some other way, such as a request's path.

### Schema

The schema lives in one file, `db/schema.sql`, applied in full on every boot. There is no migrations directory. Changes are idempotent statements appended to that file:

- `CREATE … IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS` and `DROP … IF EXISTS`;
- a block that drops a legacy table only while it still has its legacy shape;
- one `UPDATE` that puts bridged rows with no check date back in the poller's queue.

It declares no foreign keys.

![The six tables and the joins the code makes between them](diagrams/backend-schema.svg)

*The tables. The dashed lines are joins and lookups the code makes, not constraints. Source: [`diagrams/backend-schema.d2`](diagrams/backend-schema.d2).*

### Tables

| Table | Holds |
|---|---|
| `posts` | Indexed post records, native and bridged, keyed by AT-URI |
| `profiles` | Authors: handle (null if it doesn't verify), display name, avatar CID, PDS endpoint, refresh time |
| `bridge_authors` | Authors of bridged posts as Bluesky's AppView describes them |
| `labels` | Every atproto label seen |
| `ingest_cursor` | The Jetstream resume cursors, one row for each subscription: `jetstream` for native ingest and `jetstream-bsky-posts` for the bridge. Operator-local: a rebuild needs them |
| `known_accounts` | DIDs backfilled on boot, with how each became known (`jetstream` or `seed`). Operator-local |

Three of them need more said.

**`posts`** holds, for each record: record CID, caption, duration, dimensions, hashtags, magnet, infohash, and blob CIDs for the thumbnail and `.torrent`. Bridged Bluesky posts also use `video_cid`, from which the feed builds the playlist and thumbnail URLs, and the poller's `bridge_checked_at`, `bridge_next_check_at` and `bridge_qualified_at`. The last two gate serving. Native rows are written by ingest, bridged rows by the bridge's firehose and poller.

**`bridge_authors`** holds, for each author: handle (null if `handle.invalid`), display name, CDN avatar URL, follower count, `nobridge` (`#nobridge` in the bio or display name) and refresh time. A follower count that isn't a whole number an `INTEGER` holds is stored as unknown. The table is kept apart from `profiles` so the bridge never overwrites a native author's PDS-verified row. It is written by the engagement poller.

**`labels`** is keyed by subject (AT-URI or DID), subject CID (`''` for the whole subject), source and value, with `neg`, `cts` and `exp`. It is written by the bridge's firehose and poller. Two rules decide what a write changes (`atproto/labels.ts`, Decision 0023 item 2):

- A row changes only for a newer label, so a negation replaces what it negates.
- A subject's self-labels are replaced as a set, so one the author removes is deleted.

Policy matches a label on its value alone. That is sound while Bluesky's moderation labeler and self-labels are the only sources. A second labeler needs a trusted-source set beside the value set, since `!hide` and `!takedown` mean something only from a trusted one.

### Which part touches which table

W is writes, R is reads only:

| | `posts` | `profiles` | `known_accounts` | `ingest_cursor` | `bridge_authors` | `labels` |
|---|---|---|---|---|---|---|
| atproto ingest | W, native rows | W | W | W | | |
| Bridge firehose | W, bridged rows | | | W | R | W |
| Bridge engagement poller | W, bridged rows | | | | W | W |
| Feed routes | R | R | | | R | |
| Blob route | | R | | | | |

### Indexes

Only `posts` has secondary indexes. Three have a query that uses them:

- `idx_posts_feed` serves the feed.
- `idx_posts_bridge_due` serves the poller's queue.
- `idx_posts_did` covers the deletes by author, which filter on `did`.

No query in `backend/src` filters on `info_hash`, or on `record_created_at` within a collection, which is what `idx_posts_info_hash` and `idx_posts_collection_created` would serve. Whether the planner uses any of them wasn't measured.

### What a rebuild brings back

Everything except the two operator-local tables can be rebuilt from the network (Decision 0017), each as far back as its source reaches:

- Native posts come back whole, from the backfill of every known account.
- Bridged posts have no backfill. They come back only from what Jetstream still holds, about 36 hours.

### Legacy tables

The schema file begins by dropping tables that earlier versions of the backend used:

- The legacy native tables (`users`, `videos`, `hashtags`, `video_hashtags`, `follows`, `likes`, `views`) and their trigger functions. Each table goes only while it still has a column only its legacy shape had, so a later table reusing one of those names survives every boot (`__tests__/schema.test.ts`).
- The first bridge attempt's tables, `bridged_posts` and `bridge_cursor`.

Nothing records views; what a view means is unresolved ([`open-problems/view-counting.md`](open-problems/view-counting.md)).

## atproto ingest

`services/atprotoIngest.ts` indexes `app.tortok.video.post` records into `posts`. It runs in this process, started at boot. It follows a live stream of records, and at boot it lists again the records of every account it knows. [Federation](federation.md#appview) draws a record's whole path, from publishing to playback.

![The states of a Jetstream subscription: connecting, reading, paused, and waiting to reconnect](diagrams/jetstream-subscription.svg)

*One Jetstream subscription. Native ingest and the bridge's firehose each run one. Source: [`diagrams/jetstream-subscription.d2`](diagrams/jetstream-subscription.d2).*

### The live stream

Ingest subscribes to Jetstream (`JETSTREAM_URL`, default `wss://jetstream2.us-east.bsky.network/subscribe`) with `wantedCollections=app.tortok.video.post`. So records from every PDS on the relay arrive as create, update and delete events.

The subscription is `services/jetstream.ts`, which the bridge's [firehose](#firehose) shares. Events are handled one at a time, in order, and it reconnects with backoff from 1 s to 60 s.

### A socket that goes silent

A check runs every 60 s. A socket that has delivered nothing since the last check is dropped and the subscription connects again: one to two minutes after the last message.

The check exists because Jetstream can leave a connection open and send nothing more on it, with no close and no error. On 2026-11-19 it did that to the bridge's socket for 26 hours. No stream on Bluesky's network is that quiet: account and identity events reach every subscriber.

### The cursor

The cursor says how far the subscription has read. It is saved to `ingest_cursor` (key `jetstream`) every 5 s and on shutdown, and it moves only past events that were handled.

On reconnect the subscription resumes 5 s before the last event it handled. Upserts are idempotent, so replayed events change nothing. With no saved cursor, as on a new database, it starts at the live end and replays nothing.

### Replays

Jetstream replays a cursor far faster than events are handled here: it sent about 9,500 posts a second on 2026-11-20. So the socket is paused once 1,000 events are queued and read again when 500 are left.

While a subscription replays, Jetstream cuts its connection every few minutes with close code 1006, and it resumes from the cursor about 2 s later. That happened some 40 times in the two-hour replay of 2026-11-20 and 22 times in the 47-minute one of 2026-11-24, against none in the 35 hours of live running between them.

The likely cause is read from Jetstream's public source, not observed. It pings each subscriber every 30 s and waits 5 s for the pong, and a ping queues behind whatever the client hasn't read yet.

### Failures and reconnecting

Two things make the subscription drop its queue and its socket and reconnect, with backoff, from the last event handled:

- A handler that throws. That means a database failure; bad records are skipped without throwing.
- A queue that reaches 5,000 events all the same.

The backoff doubles from 1 s to 60 s. It starts again at 1 s only after a socket that stayed open for 30 s with the cursor moving on it. So a failure that repeats on every connection is retried a minute apart, not every second.

A dropped socket can still deliver what it had buffered, and those events are ignored. So an outage loses nothing that Jetstream still holds.

### An event that keeps failing

An event can itself be the cause, failing every time it is tried. So an event that fails three times running, each time with the database taking a write straight afterwards, is logged and skipped, and the cursor moves past it.

The subscription touches its cursor row to see whether the database takes a write. A failure with the database down counts for nothing and starts the count again. That is told by repetition, not by the kind of error.

The rule comes from one event. On 2026-11-22 a Bluesky post with a NUL in its text failed every time: Postgres refused the insert, and the bridge tried that one event 83,615 times in 36 hours, indexing nothing, until Jetstream no longer held it. The 12 minutes of posts that had aged out by then were lost.

Three more rules apply around a skip:

- If the event was an edit, the version indexed before it is removed, as for an edit that is no longer valid: what the edit changed isn't known.
- A replayed event that fails is passed over; it was handled, or skipped, the first time.
- At most 20 events are skipped in an hour. More than that means the fault is in the service, so the subscription stops at the next one and reports itself stalled for as long as the hour's 20 are spent.

### Validation

Every record passes `atproto/videoPost.ts`, a hand-written check against `lexicons/app/tortok/video/post.json`. It checks:

- required fields;
- size and grapheme limits;
- blob MIME types;
- a magnet whose infohash matches `infoHash`;
- an aspect ratio whose width and height fit an `INTEGER` column (the Lexicon sets no maximum);
- a `createdAt` from year 1 on, since JavaScript reads earlier dates than a `timestamptz` holds.

A record key of `.` or `..` is not one, as the atproto syntax says. An invalid record is skipped; an edit that makes a record invalid deletes the indexed version.

The check differs from the Lexicon in both directions. It is looser in three places:

- A string's `maxLength` is counted in UTF-16 units where the Lexicon counts UTF-8 bytes.
- Any valid record key passes where the Lexicon says `tid`.
- `createdAt` is whatever JavaScript's `Date` parses.

It is stricter in two:

- Each hashtag must begin with `#`.
- `infoHash` must be lowercase hex and equal the magnet's `btih`.

A `createdAt` in the future is kept as it is, unlike a bridged post's.

### Writes

An upsert keyed by AT-URI replaces a row only when the record CID changes. A delete event deletes the row.

### Authors

`atproto/identity.ts` resolves a DID from its own sources, not from Bluesky's AppView:

- The DID document gives the PDS endpoint and the claimed handle. It comes from the PLC directory, or from `did:web`'s well-known file.
- The handle is kept only if its `_atproto` DNS TXT record or `/.well-known/atproto-did` names the same DID.
- The PDS's `app.bsky.actor.profile` record gives the display name and avatar.

Nothing refreshes a profile on a timer. It is read again at three moments:

- when the author's next post arrives and the row is over 24 hours old;
- at every boot's backfill;
- at once on a Jetstream identity event for a known account.

The subscription doesn't ask for profile records, so a new avatar or display name waits for one of those.

### Known accounts

A DID becomes known the first time Jetstream shows it posting a valid record, or from `INGEST_SEED_DIDS` (comma-separated). Production seeds the dev account, `tortok-dev.bsky.social`.

`PLC_DIRECTORY_URL` (default `https://plc.directory`) is where `did:plc` documents come from; the e2e stack points it at its own PLC.

### Backfill

On boot, each known account's records are re-listed with `com.atproto.repo.listRecords` from its PDS, four accounts at a time. Valid records are upserted, and rows the listing no longer has are deleted, except rows indexed after the listing began.

It runs at boot only. An account whose backfill fails is logged and tried again at the next boot.

## Bluesky bridge

The bridge brings Bluesky's own video posts into the feed (Decisions 0010, 0023 and 0024). It is two services, started and stopped together as `services/bskyBridge.ts`:

- `services/bskyFirehose.ts` indexes candidates.
- `services/bskyEngagementPoller.ts` checks them against Bluesky's AppView and decides which reach the feed and for how long.

Which authors are kept out is one rule both apply, `services/bridgePolicy.ts`.

### Switching it on and off

The bridge runs in this process when `BRIDGE_ENABLED=true`. The default is off, which also makes the setting the bridge's off switch. Production sets it in `backend/fly.toml`.

Switching the bridge off stops indexing and checks. The posts already served leave the feed between one and two days later, as each one's check falls a day overdue ([Videos and feed](#videos-and-feed)). The same happens while the poller is failing. The rows stay, so the posts are served again once the poller reads them.

To take bridged posts out at once, delete the rows as well (`DELETE FROM posts WHERE collection = 'app.bsky.feed.post'`). Deleted rows don't come back by themselves, because the firehose resumes from its cursor. Putting the `jetstream-bsky-posts` row of `ingest_cursor` back by hand replays what Jetstream still holds, about 36 hours.

![The life of a bridged post's row: awaiting a check, unqualified, in the feed, left out, deleted](diagrams/bridge-post-lifecycle.svg)

*One bridged post's row, from the firehose indexing it to the poller deleting it. Only the green state is in the feed. Source: [`diagrams/bridge-post-lifecycle.d2`](diagrams/bridge-post-lifecycle.d2).*

### Firehose

The firehose reads every Bluesky post as it is written, keeps the ones that could be bridged, and drops the ones a label or an opt-out rules out.

#### The stream

The firehose has its own Jetstream subscription for `app.bsky.feed.post` (about 50 events a second), with its own cursor (`ingest_cursor` key `jetstream-bsky-posts`). So the bridge's load and failures stay off native ingest. An hour's measurement on a production-sized machine put it at about 2% of a core (plan 2.5D step 15).

#### Candidates

`atproto/bskyPost.ts` takes a post that has all of these:

- an `app.bsky.embed.video` embed, alone or in `recordWithMedia`;
- an aspect ratio of at least `BRIDGE_ASPECT_MIN` (height/width, default 1: square or portrait), whose width and height fit an `INTEGER` column;
- a `createdAt` from year 1 on;
- a base32 video CID.

A `createdAt` in the future is clamped to now. Hashtags come from `tags` and facet `#tag` features. Everything else is ignored silently.

#### Rows

A candidate goes in `posts` with `collection = 'app.bsky.feed.post'`, its video CID and no magnet. The feed's playlist is `<BRIDGE_VIDEO_BASE>/<percent-encoded did>/<cid>/playlist.m3u8`, by default on `https://video.bsky.app/watch`.

`indexed_at` and `bridge_next_check_at` are set to the service's clock at indexing, so the poller takes the post next and counts its age from then.

An upsert changes a row only when the record CID changes. It then restarts `indexed_at`, clears `bridge_qualified_at` and makes the row due again, so an edited post waits for the poller. Delete events remove the row, and so does an edit that leaves the post no longer a candidate.

#### Labels and drops

Every candidate's self-labels replace its previous ones in `labels`. Two kinds of post are not indexed:

- A post self-labelled with a value in `BRIDGE_NSFW_LABELS`. An edit that adds one removes the row.
- A post by an excluded author. That is an author with `bridge_authors.nobridge`, or with a live label in that set or `!no-unauthenticated` on their DID or profile record. A post from an excluded author also removes whatever bridged rows they still have.

Both checks read `labels` (`bridgePolicy.ts`), so a label from any writer counts.

An exclusion is acted on only while the poller's last read of the author (`bridge_authors.refreshed_at`) is under a day old. The poller uses the same rule to decide when to read them again (`authorReadIsFresh` in `bridgePolicy.ts`). After that, or if the poller has never read them, the author's next post is indexed like anyone's, and its first check reads them again. The post is deleted if they are still excluded, and carries on if they have opted back in. Their earlier posts don't come back.

Author state comes from the poller, so a new author's posts are indexed until it has seen them, but never served before it has checked them.

#### Firehose logging

The firehose logs four counts, every 15 minutes and on stop. They run from when the process started and are never reset.

| Count | What it counts |
|---|---|
| `indexed` | Every upsert, including a replay that changes nothing |
| `nsfw` | Posts dropped for their own label |
| `author-excluded` | Posts dropped for their author, whether an opt-out or an account label |
| `deleted` | Rows removed by a delete event only |

### Engagement poller

The poller reads each bridged post again from Bluesky's AppView, on a schedule, and decides whether it stays.

#### The queue

The poller takes bridged rows with `bridge_next_check_at` due, longest-due first, 25 at a time. It runs a batch every 15 s, or a second after a full one.

The next check is half the post's age, between 15 minutes and 24 hours. So a post gets about 19 checks in its first week, 12 of them in its first day. A qualified post is re-checked daily for as long as it is kept, so no bridged row is ever without a check due.

A post's age is the time since the firehose indexed it (`indexed_at`), never the record's `createdAt`, which the author's client chose.

A post isn't served before its first check. So after a long replay the feed stays behind until the poller has worked through what the replay indexed: two hours for the 35,000 posts of 2026-11-20.

#### Reads

Each batch asks `BRIDGE_APPVIEW_URL` (default `https://public.api.bsky.app`) for two things: `app.bsky.feed.getPosts` for the batch, and `app.bsky.actor.getProfiles` for authors not refreshed in 24 hours. The requests are unauthenticated, with no `atproto-accept-labelers` header, so labels are Bluesky's moderation labeler's plus self-labels.

A request URL is kept under 6,000 characters. The AppView answers 414 to one past about 8,000, whatever it asks for (measured 2026-11-24), and a post's address can run to 1,600 once encoded. So a batch of long ones is asked for in several requests.

An AppView or database error fails the batch, which stays due. Batches back off exponentially, up to 30 minutes. A reply without the method's list fails it too, because an empty answer is acted on: posts are deleted as gone and authors marked as read.

#### Storing labels

Every post label, and the author labels on both responses, go in `labels`. Self-labels are stored without a record CID, as the firehose stores them. A profile refresh replaces the author's self-labels as a set, so one the author has removed is deleted at their next refresh.

#### Author refreshes

Each refresh rewrites the `bridge_authors` row. An author the AppView doesn't return keeps what's stored and still counts as read for the day.

Exclusion is checked once per author per batch. An author found excluded loses every bridged row at once, due or not. Their `app.tortok.video.post` rows are left alone.

Authors have no schedule of their own. Every author with a bridged post is read about once a day, because each post is checked at least that often. So an opt-out or account label added at any time takes their posts out within a day or two. An excluded author has no posts, so they are read again only when they next post a video (see the [firehose](#firehose)).

#### What a check decides

A post is deleted when any of these holds:

- the AppView no longer returns it, because it was deleted, taken down, or hidden from logged-out viewers;
- it has a live label in `BRIDGE_NSFW_LABELS`;
- its author is excluded.

Otherwise it qualifies (`bridge_qualified_at`) on meeting any one of three thresholds:

| Threshold | Setting | Default |
|---|---|---|
| Likes | `BRIDGE_MIN_LIKES` | 50 |
| Reposts | `BRIDGE_MIN_REPOSTS` | 10 |
| The author's followers | `BRIDGE_MIN_FOLLOWERS` | 5,000 |

Two ages end a post's stay:

- An unqualified post is deleted at its first check after it is `BRIDGE_QUALIFY_DAYS` (7) old. That check tests the thresholds before the age, so a post that meets one there still qualifies.
- A qualified post is deleted at its first check after it is `BRIDGE_RECHECK_DAYS` (30) old, so the feed holds no bridged post the bridge has stopped re-reading.

None of the three thresholds or `BRIDGE_QUALIFY_DAYS` can be switched off with 0: a setting must be above zero. The poller refuses to start with `BRIDGE_RECHECK_DAYS` below `BRIDGE_QUALIFY_DAYS`. Qualification is never withdrawn on counts, only by the deletion rules.

#### Poller logging

The poller logs `[poller] checked=… qualified=… dropped=…` for each batch that had posts in it, and `[poller] batch failed (…); retrying in N s` for one that threw.

#### Measured live

One measurement ran 90 s of Jetstream into a throwaway database, then one poll:

- 37 posts were indexed, and 4 more dropped as self-labelled NSFW.
- The poll qualified 4, whose authors had 10,000 to 270,000 followers, and dropped 6.
- 5 of 34 authors had `!no-unauthenticated`.

## Local development

`scripts/dev-up.sh` starts the backend (`npm run dev` on :8080) alongside the local tracker (:8000) and the content server (:8090) from `test-content/`, which seeds the test clips. [Infrastructure](infrastructure.md#local-stacks) has the whole stack and the end-to-end one.

A backend started this way reads the real network: it subscribes to Bluesky's Jetstream and resolves DIDs through `plc.directory`, both by default.

Its feed starts empty. With no saved cursor it reads from now on, and it backfills only the accounts in `INGEST_SEED_DIDS`, which is unset by default. The clips on the content server reach `posts` only as records on a PDS, which the end-to-end stack sets up and `dev-up.sh` doesn't.

## Deployment and configuration

This section covers the AppView. [Infrastructure](infrastructure.md) maps everything tortok runs and how each piece is deployed.

### Image

`backend/Dockerfile` is a two-stage `node:22-alpine` build. It runs as a non-root user, copies `schema.sql` next to the compiled `dist/db/`, and health-checks `/health`. The `GIT_SHA` and `BUILD_TIME` build args become environment variables that `/health` reports; an image built without them reports `null`.

### Fly.io

Fly.io is the only deployment target. `backend/fly.toml` deploys app `tortok-api` in `lhr` on `shared-cpu-1x` / 512 MB machines. The app forces HTTPS, has a `/health` check, and limits a machine to 250 requests at once (200 soft). It answers on `tortok-api.fly.dev` and, publicly, on `appview.tortok.app` ([Public domain](#public-domain)).

**One machine, always on.** The machine count isn't in `fly.toml`; it's set with `fly scale count` and is 1 (checked 2026-11-28), so each subscription has exactly one subscriber. The app never auto-stops its machine (`auto_stop_machines = "off"`), because a stopped machine would miss Jetstream events: a gap longer than Jetstream's replay window is lost for accounts that aren't known. The public instance held about 36 hours of events when measured on 2026-11-20.

**Stopping.** Fly stops machines with `SIGTERM` and a 10 s `kill_timeout`, inside which the 8 s shutdown deadline fits.

**Deploys are blue-green** (`[deploy] strategy`). Fly starts the new machine beside the old one and moves traffic only once its `/health` check passes. The server listens only after `start()` has reached Postgres and initialised the schema, so an image that can't do either never serves.

For the minute or so both machines run, each has its own Jetstream connections, four in all with the bridge on, and its own poller on the one queue. Ingest's and the firehose's upserts change a row only for a new record CID, so the streams' overlap is harmless. Two pollers can check one post twice.

### Public domain

`appview.tortok.app` is the AppView's address: clients default to it and the feed's blob URLs use it (`PUBLIC_BASE_URL`).

- **DNS.** It is a proxied CNAME in Cloudflare's `tortok.app` zone to the Fly app.
- **Certificate.** The Fly app holds a Let's Encrypt certificate for the name (`fly certs`), validated through an unproxied `_acme-challenge.appview` CNAME; `_fly-ownership.appview` is the ownership TXT. The zone's SSL mode is Full.
- **Caching.** A Cache Rule makes `/blob/*` on that host cacheable with the origin's `Cache-Control`, so Cloudflare keeps each blob for a year. Everything else passes through uncached: the feed and `/health`.
- **Plan.** The zone is on Cloudflare's Free plan, with Bot Fight Mode off (see [Constraints](#constraints)).

### Deploying

`npm run deploy:backend` (`scripts/deploy-backend.sh`) deploys only a clean checkout at `origin/main`. It passes the commit's SHA and the build time as build args, then runs the smoke check against production expecting that SHA.

Deploys are run by hand; nothing deploys on merge. So merging a change to the feed's shape without deploying it makes the scheduled smoke check fail every 15 minutes until production catches up.

To roll back, `fly releases -a tortok-api --image` lists earlier images and `fly deploy -a tortok-api --image <image>`, from `backend/`, deploys one.

### Smoke check

`scripts/smoke.mjs <base-url> [--expect-sha <sha>]` is a read-only check of a running backend. `.github/workflows/smoke.yml` runs it against production every 15 minutes and on demand.

#### What it checks

- `/health`: healthy, Postgres reachable, neither `ingest` nor `bridge` stalled, a SHA.
- The feed's contract: each item has an author DID and a playback. The script fails on an empty feed.
- For up to five torrent items: the poster, that the `.torrent`'s info hash matches the magnet, and that its first and last pieces, fetched from each of its webseeds with no peers, match the piece hashes.
- For up to five HLS items: the poster, and it fetches the playlist.

#### Which items it picks

It reads the feed's 50 newest items and checks every author's first item before anyone's second. So the five come from up to five authors, and one account's posts are all five only when the 50 hold no other author's. On 2026-11-27 one account's videos, which Bluesky didn't serve, were the first five items of the feed at two checks and failed both.

Finding no torrent item among the 50 is not a failure. On 2026-11-28 all 50 were bridged, so in production the torrent checks run on nothing ([Implementation status](#implementation-status)).

One HLS item failing is a warning, because Bluesky serves those, and anyone can post a video it doesn't serve. Every checked HLS item failing fails the run: that means a broken URL scheme, or Bluesky refusing us.

#### Options

- `--max-items` changes the five.
- `--expect-sha` matches a prefix of the deployed SHA.
- `--sha-file` writes that SHA out for the workflow's staleness step.

#### The scheduled workflow

After the smoke step, the workflow checks that production is up to date. It fails if production's SHA isn't in the repository, or if `main` has a commit touching `backend/` that production lacks and whose commit date is over a day old.

A failed run emails the repository owner. It also opens an issue labelled `smoke-failure`, unless one is open, so an incident is one issue and not an email every 15 minutes. The workflow closes it once the check has passed four times running.

Opening that issue starts "tortok production watch", a Claude Code scheduled task in the owner's claude.ai account, which also runs daily at 07:00 UTC. The task isn't in this repository. It reads the smoke runs and the code, comments on the issue with what it found, and may open a pull request. It has no access to Fly, so it can't read production's logs or deploy.

Three more things about the workflow:

- The smoke check's requests come from GitHub's hosted runners, which are in Microsoft's network (AS8075).
- The smoke step has a 3-minute limit inside the job's 5, because a step that times out fails and opens the issue, while a job that times out is cancelled and opens nothing.
- A run started by hand against another address can open the issue, and nothing closes it but a person.

#### Its tests

Its tests (`scripts/smoke.test.mjs`) run in CI against a stub backend serving a real production torrent (`scripts/fixtures/bbb-01.torrent`) and its clip.

### Reading the production database

The image has no `psql`. From `backend/`, `fly ssh console -a tortok-api -C "node -e \"…\""` runs a script on the machine, where `new (require('pg').Pool)({ connectionString: process.env.DATABASE_URL })` reaches Postgres. Bridged rows are the `posts` rows with `collection = 'app.bsky.feed.post'`.

### Environment

The settings are documented in `backend/.env.example`.

**Required in production**, which means when `NODE_ENV=production`: `DATABASE_URL` and `TRACKER_URLS`. `NODE_ENV` isn't in `fly.toml` or the Dockerfile; production has it as a Fly secret ([infrastructure](infrastructure.md#configuration-and-secrets)).

**Optional with code defaults:**

- The server: `PORT`, `NODE_ENV`, `INSTANCE_DOMAIN`, `ALLOWED_ORIGINS`, `PUBLIC_BASE_URL`, and `TRACKER_URLS` outside production.
- Reading the network: `JETSTREAM_URL`, `INGEST_SEED_DIDS`, `PLC_DIRECTORY_URL`.
- The bridge: `BRIDGE_ENABLED`, `BRIDGE_NSFW_LABELS`, `BRIDGE_ASPECT_MIN`, `BRIDGE_APPVIEW_URL`, `BRIDGE_MIN_LIKES`, `BRIDGE_MIN_REPOSTS`, `BRIDGE_MIN_FOLLOWERS`, `BRIDGE_QUALIFY_DAYS`, `BRIDGE_RECHECK_DAYS`, `BRIDGE_VIDEO_BASE`.

`TRACKER_URLS` is read by the feed (`config.ts`).

A local backend needs no `backend/.env`: every setting has a development default, and `dev-up.sh` makes none. The example leaves `DATABASE_URL` and `TRACKER_URLS` commented out, because both are errors when set but empty. A `backend/.env` copied from the example before 2026-11-28 may still set them empty.

## Constraints

- **Record limits** are the Lexicon's as ingest's validator reads them (`atproto/videoPost.ts`); [atproto ingest](#atproto-ingest) lists where the two differ.
- **No route reads a request body.** Video bytes never pass through the backend; it serves posters, avatars and `.torrent` files only.
- **Single process:** the API, ingest, the bridge and the schema bootstrap share one process, so the API machine is kept always-on for ingest.
- **A native post's `createdAt` decides its place in the feed, and nothing bounds it.** A record dated in the future sits at the top of the feed until that date passes. A bridged post's future date is clamped to when it was indexed.
- **A browser on another origin can't load blobs as images.** Every response carries `Cross-Origin-Resource-Policy: same-origin` from `helmet`'s defaults, and the blob route doesn't change it. A page on another origin can read the feed with `fetch`, since production's CORS allows every origin (checked 2026-11-28), but a plain `<img>` of a poster or avatar is refused by that header. This is the header's documented effect; it hasn't been watched in tortok's web build.
- **`/health` can outlast Fly's check.** Its `SELECT 1` has the 30 s query bound, and Fly's check gives up after 5 s. A database that is down answers within the pool's 2 s connect timeout. One that accepts the connection and doesn't answer would fail the check. Read from the constants, not reproduced.

### Database load and growth

The bridge is most of the database's work, and it grows. On 2026-11-24 the database was 302 MB: `posts` 219 MB, `labels` 41 MB, `bridge_authors` 32 MB.

**Every check rewrites a row.** The poller rewrites a `posts` row at every check, and since `bridge_next_check_at` is indexed, no such update is heap-only, the cheaper kind of update that leaves the indexes alone. Each one writes to every index on the table: 2.8 million updates in the bridge's first eight days.

**Two tables only grow.** Nothing prunes `bridge_authors` or `labels`, so the database keeps growing after `posts` levels off 30 days after switch-on. The volume filled at about 20 MB a day in November 2026. Fly Postgres turns read-only when the volume is 90% full.

**The first machine was too small.** On the first machine (256 MB, with a 1 GB volume) the database was bigger than memory: Fly's health check for it failed on I/O wait a few times an hour, and the API process saw an occasional query or connection attempt time out. It was resized on 2026-11-24 to 512 MB and 3 GB, which holds the database in memory and leaves the volume 15% full.

**A restart of the database ends the API process**, because the pool's `error` exits it. Fly starts it again, and the streams resume from their cursors: the API was serving again within a quarter of a minute on 2026-11-24.

### Bot Fight Mode stays off

Bot Fight Mode stays off on the Cloudflare zones: `tortok.app`, and `tortok.net`, which serves content. It answers clients it takes for bots with a challenge page (HTTP 403) before the request reaches Fly. The AppView's clients are apps and other servers, which can't answer a challenge, and the Free plan can't exempt a path or a client from it short of an IP Access rule.

While it was on for `tortok.app`, it challenged every request from GitHub's hosted runners, so the scheduled smoke check failed from 2026-11-12 18:33 UTC until the mode was switched off on 2026-11-13. A deploy's own smoke check didn't show it, because that runs from the deployer's machine.

Challenges are listed in the zone's Security Events, in the dashboard only: the API tokens in `.env` can't read them.

### Tests

`npm test` runs Jest over `src/__tests__/`. CI (`.github/workflows/ci.yml`) runs `tsc` and `npm test` on Node 22 with a Postgres 17 service, on every pull request and every push to `main`.

The integration tests run against a real Postgres. Each test file creates a throwaway database from `TEST_PG_ADMIN_URL` (default the local server) and applies `schema.sql`. Under Jest, `db/index.ts` has no dev default, so a test that loads it before setting `DATABASE_URL` fails instead of using the dev database.

| What | How it is tested |
|---|---|
| Ingest | Integration tests, with Jetstream, DID resolution and PDS calls stubbed |
| The feed routes | The same kind of integration test, with records put in through ingest |
| The bridge's firehose and poller | The same kind again (`bskyFirehose.test.ts`, `bskyEngagementPoller.test.ts`, the AppView stubbed) |
| The bridge as a whole | `bskyBridge.test.ts`, described below |
| The blob route, the CID function, the record validator and the identity resolver | Unit tests. The CID function is tested against a real PDS blob |

`bskyBridge.test.ts` runs the firehose and poller together, with commits arriving as Jetstream messages, and reads the feed route, so it checks what a viewer is served. That is nothing below the thresholds, labelled NSFW, deleted on Bluesky, older than 30 days, or by an author who opted out. It also checks that an author who opts back in returns with their next post.

The feed route takes its clock from the same place as the bridge there, so the suite also stops the poller: served posts leave the feed within two days, and once read again they return, or are deleted if their author opted out meanwhile.

## Implementation status

**Implemented:**

| Part | Where |
|---|---|
| Feed and single post from indexed records | `backend/src/routes/videos.ts`, `backend/src/services/feedView.ts` |
| Blob route with CID check | `backend/src/routes/blob.ts`, `backend/src/atproto/cid.ts` |
| Postgres pool and boot-time schema | `backend/src/db/index.ts`, `backend/src/db/schema.sql` |
| Graceful shutdown (SIGTERM/SIGINT) | `backend/src/index.ts` |
| atproto ingest: Jetstream, backfill, validation, author resolution | `backend/src/services/atprotoIngest.ts`, `backend/src/services/jetstream.ts`, `backend/src/atproto/` |
| Bluesky bridge firehose and engagement poller (booted by `index.ts` behind `BRIDGE_ENABLED`) | `backend/src/services/bskyBridge.ts`, `backend/src/services/bskyFirehose.ts`, `backend/src/services/bskyEngagementPoller.ts`, `backend/src/services/bridgePolicy.ts`, `backend/src/atproto/bskyPost.ts`, `backend/src/atproto/labels.ts` |
| Fly.io deployment, always-on | `backend/Dockerfile`, `backend/fly.toml` |

**Deferred:**

Three rows are longer stories, told under the table.

| Part | Gap | Tracking |
|---|---|---|
| Account lifecycle | Jetstream `account` events (takedown, deactivation) are ignored, and known accounts are never removed. | Phase 4 |
| Bluesky bridge: withdrawn labeler labels | The poller only adds a labeler's labels. If Bluesky's AppView stops returning a label its moderators withdrew, without sending a negation, the stored label stays live and an author it excluded stays out. How the AppView reports a withdrawal hasn't been checked. | [Decision 0024](decisions/0024-the-bridge-keeps-only-the-posts-it-still-re-reads.md), walk-back options |
| Bluesky bridge: a poller batch that always fails | One failing batch is retried for ever and nothing behind it is checked. See [below](#a-poller-batch-that-always-fails). | None yet |
| Database growth | The machine and volume were resized on 2026-11-24 ([Constraints](#constraints)), which buys months, not a fix. Not built: a narrow table for the poller's queue, so a check stops rewriting the `posts` row, and pruning `bridge_authors` and `labels`. | None yet |
| A dump of the operator-local tables | Decision 0017 item 7 has the operator-local tables, today `ingest_cursor` and `known_accounts`, dumped each day with `pg_dump` to a private R2 bucket outside Fly, starting before Phase 4. Nothing in the repo takes one. | None yet |
| Bluesky bridge: posts whose video Bluesky doesn't serve | The feed can serve a bridged post whose poster and playlist answer 404. See [below](#posts-whose-video-bluesky-does-not-serve). | None yet |
| Production's bridge switch against `fly.toml` | The smoke check passes `bridge: off`. A bridge switched off on the machine by hand (`fly machine update --env`), as on 2026-11-20, stays off unnoticed until the next deploy resets it from `fly.toml`. | None yet |
| Smoke check: native posts in production | In production the torrent checks run on nothing and the run passes. See [below](#the-smoke-check-and-native-posts). | None yet |
| Smoke check: a stranger's record | Any account can publish a valid native record with no `torrentBlob`, or with a webseed that is dead. If one is among the 50 newest, the contract check or the piece check fails the run. | None yet |
| Seeder worker | Decision 0005 item 2 moves the seeder into a worker of its own beside the AppView. No seeder runs, and none is in the repo outside the development content server. | [p2p-torrent](p2p-torrent.md#implementation-status) |
| Social graph | No follows or likes are indexed or served. | [federation](federation.md#implementation-status) |
| View recording | Nothing records views. | [`open-problems/view-counting.md`](open-problems/view-counting.md), Phase 4 |

### A poller batch that always fails

The poller takes the 25 longest-due posts, and a batch that throws stays due. One that fails every time is retried for ever and nothing behind it is checked. Nothing ages its cause out, as Jetstream's retention does a stream's.

The one cause found, a request too long for the AppView, is gone: the requests are sized. What is left is the shape:

- A failed `getProfiles` or one author's row fails the whole batch, and no post has a retry time of its own.
- A failed batch also isn't undone. Authors are read beside `getPosts`, so when only `getPosts` fails they are still written and count as read for the day. A batch's row updates are separate statements with no transaction.

Two things limit the harm. `/health` reports the bridge stalled after four failures, and the feed drops the unchecked posts within two days (Decision 0025).

Finding the failing post and deleting it was tried and dropped on 2026-11-24: an AppView that fails some requests gets good posts deleted, and a deleted post doesn't come back.

Not built: a retry time per post that orders the queue, leaving `bridge_next_check_at` alone, and `refreshAuthors` taking a failure per author.

### Posts whose video Bluesky does not serve

The bridge qualifies a post on what Bluesky's AppView says of it, and the AppView returned two such posts with a video embed like any other. So the feed serves the post, with a poster and a playlist that answer 404.

On 2026-11-27 one account had 134 qualified posts, 71 of them from that day. Of 34 sampled, none of that day's 18 had a playlist, and 9 of the 15 from the day before had none. It posted 42 of them in two minutes, and nothing limits one author's share of a feed page.

Not built: fetching the playlist before a post qualifies, or when the poller re-reads it.

### The smoke check and native posts

The check takes its torrent items from the feed's 50 newest, and bridged posts arrive at about two a minute, so the five native test clips are never among them: on 2026-11-28 all 50 were bridged. The `.torrent`, webseed and piece checks then run on nothing and the run passes. The deploy's own check has the same blind spot.

Not built: checking named posts through `GET /videos/:id`, as the perf build pins them.

## Decisions behind this

- [Decision 0005 — Backend stays Node + TypeScript; evolves into an AppView](decisions/0005-backend-node-appview.md)
- [Decision 0006 — Migration path from the Swift prototype](decisions/0006-migration-from-swift.md) — phased the legacy feed and email/password backend out (retired in Phase 3 Unit 2.5C).
- [Decision 0007 — Signup UX and spam prevention](decisions/0007-signup-and-spam-prevention.md) — login is atproto OAuth; the backend holds no passwords.
- [Decision 0010 — Bridge Bluesky video posts into the feed](decisions/0010-bluesky-video-bridge.md) — the bridge this process runs.
- [Decision 0017 — The AppView's Postgres is a rebuildable index, one of many](decisions/0017-appview-postgres-is-a-rebuildable-index.md) — Postgres becomes a derived index; clients choose their AppView at runtime.
- [Decision 0022 — Clients learn extra video sources from their AppView](decisions/0022-clients-learn-extra-video-sources-from-their-appview.md) — the `sources` on each feed item.
- [Decision 0023 — Bridged Bluesky posts: what the v1 bridge indexes](decisions/0023-bridged-bluesky-posts-what-the-v1-bridge-indexes.md) — which posts the bridge keeps out, by label and opt-out.
- [Decision 0024 — The bridge keeps only the posts it still re-reads](decisions/0024-the-bridge-keeps-only-the-posts-it-still-re-reads.md) — a bridged post is deleted when its checks end.
- [Decision 0025 — The feed leaves out a bridged post whose check is overdue](decisions/0025-the-feed-leaves-out-a-bridged-post-whose-check-is-overdue.md) — the feed query's condition on bridged rows.
