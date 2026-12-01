# tortok

**Your videos. Your followers. Yours to take anywhere.**

tortok is a short-form video app for iOS, Android and the web. It is designed
so that no company sits between creators and their audiences:

- You sign in with the Bluesky (AT Protocol) account you already have.
- Your posts live in your own repository on your PDS, the server that holds
  your account, not in a tortok database.
- Video plays peer to peer. Viewers help deliver it to the next viewer, so
  the app gets cheaper to run as it grows.

## Why tortok exists

A few platforms dominate short-form video. They own the creator's audience,
decide who sees what, and take a cut of what creators earn. A creator who
leaves loses their followers. tortok aims to change that default.

- **Creators own their audience.** Identity and the follow graph live in
  AT Protocol, so an account, its followers and its posts go with the creator
  to any PDS and any app that speaks the protocol. tortok runs no accounts of
  its own.
  ([Decision 0002](docs/architecture/decisions/0002-atproto-federation.md),
  [Decision 0003](docs/architecture/decisions/0003-identity-dids.md))
- **No one controls the index.** tortok's server is an AppView, an index
  built from the public record stream that anyone can rebuild. The aim is
  that anyone can run their own, with their own moderation and ranking. The
  app already lets a user point it at another AppView, and the rest isn't
  built yet ([Where it is today](#where-it-is-today)).
  ([Decision 0017](docs/architecture/decisions/0017-appview-postgres-is-a-rebuildable-index.md))
- **Video gets cheaper as the audience grows.** On phones, a viewer seeds the
  videos it has just watched to other viewers over WebTorrent. The policy is
  to do this only while the app is open, on Wi-Fi, with enough battery. In a
  two-simulator test, peers delivered 89–91% of the bytes. A new or unpopular
  video still starts at once, from an HTTP copy on Cloudflare R2, which
  charges nothing for egress.
  ([Decision 0001](docs/architecture/decisions/0001-webtorrent-end-to-end.md),
  [Decision 0009](docs/architecture/decisions/0009-client-seeding-policy.md))
- **tortok doesn't profit from creators' money.** The planned model is a
  fan-allocated pool: a fan pays one monthly amount and splits it across the
  creators they choose. tortok takes no cut and holds no permanent balance of
  creator earnings.
  ([Decision 0011](docs/architecture/decisions/0011-monetization-architecture.md))
- **The feed isn't empty on day one.** Video posts from Bluesky are bridged
  into the feed, so a new user arrives to a living community rather than a
  blank page.
  ([Decision 0010](docs/architecture/decisions/0010-bluesky-video-bridge.md))

## How it fits together

```
 client (Expo: iOS, Android, web)
   │  sign in with atproto OAuth ──────────────► user's PDS (e.g. bsky.social)
   │  publish post records ────────────────────► user's PDS
   │  read the feed ◄── AppView ◄── relay ◄───── every PDS
   │
   └─ play video: WebTorrent swarm of other viewers
                  + HTTP webseed on R2 (content.tortok.net)
                  + tortok's tracker
```

A post is a signed `app.tortok.video.post` record in the creator's repo,
carrying a magnet link. Every piece of the torrent is hash-checked. A bad peer
or mirror can slow delivery down, but it can't serve the wrong video.

[`docs/architecture/README.md`](docs/architecture/README.md) draws the system
as it runs today, with every service and who talks to whom.

## Where it is today

tortok is pre-release, in development Phase 3 (atproto integration).

- **Working:** sign-in with atproto OAuth, verified on iOS so far; the AppView, which indexes video
  post records from the network and serves the feed; WebTorrent playback,
  prefetch and seeding on iOS and Android; Bluesky's video posts bridged into
  the feed and played over HLS; and choosing another AppView in the app.
  tortok's tracker and R2 content origin run on Fly.io and Cloudflare.
- **What production's feed shows:** video bridged from Bluesky, almost
  entirely. The app can't publish yet, so tortok's own posts are the
  project's five test clips.
- **Working in part:**
  - Web plays video over plain HTTP, with no P2P. Sign-in there is untested
    and, from reading the code, can't finish
    ([auth and signup](docs/architecture/auth-signup.md#implementation-status)).
  - The Wi-Fi and battery limits on seeding stop being checked once the app
    has been to the background and back, also from reading the code
    ([P2P and torrents](docs/architecture/p2p-torrent.md#client-seeding-policy)).
- **Next (Phase 3 Unit 3):** publishing posts from the app.
- **Not built yet:** recording and upload, moderation of tortok's own posts,
  ranking of the feed, a guide to running your own AppView, and monetization.

[`CLAUDE.md`](CLAUDE.md) has the development phases and the project's working
rules. [`docs/plans/phase-3-atproto.md`](docs/plans/phase-3-atproto.md) has
the current plan.

## Layout

| Path | What it is |
|---|---|
| `tortok/` | Expo + React Native client (iOS, Android, web) |
| `backend/` | The AppView: a Node + TypeScript process on Fly.io that indexes records and serves the feed |
| `tracker/` | tortok's own WebSocket tracker, on Fly.io |
| `web/` | Static site for `tortok.app` (OAuth client metadata, callback) |
| `lexicons/` | The `app.tortok.*` Lexicon definitions |
| `test-content/` | Test clips, the local tracker and the dev content server |
| `test-network/` | A throwaway PLC directory and PDS for the end-to-end tests |
| `scripts/` | Dev, deploy and test scripts |
| `docs/` | Architecture, decisions, open problems, plans |

## Quickstart (local development)

You need Node 22 and a Postgres server on `localhost:5432`. To run the app
you also need Xcode for iOS, or the Android SDK and JDK 17 for Android.
Once, before the first run:

```sh
createdb tortok
npm install              # the repo root: packages the dev scripts import
for d in backend test-content tortok; do (cd "$d" && npm install); done
```

Then, from the repo root:

```sh
scripts/dev-up.sh        # backend :8080, tracker :8000, content server :8090
(cd tortok && npm run ios)   # or `npm run android`
scripts/dev-down.sh      # stop the background services
```

`npm run ios` and `npm run android` generate the native project, build the
app, install it on the simulator or emulator and start Metro. With the app
installed, `npm start` starts Metro alone. The app opens on a sign-in screen
that takes a Bluesky account.

`dev-up.sh` writes logs to `/tmp/tortok-dev/`, and reports a service as
started before it has finished starting, so look there if the feed doesn't
load. A local backend's feed is empty until it has an account to index
([backend](docs/architecture/backend.md#local-development)). The Android emulator also needs
`npm run adb:ports`, which `npm run android` runs for you.

## Docs

The docs are published as a site at <https://robtaylor.github.io/tortok/>. That
is the best place to read them: it has the diagrams, which GitHub's view of
the files doesn't show. They read from an overview down to the detail:

1. [How tortok works](docs/architecture/README.md) shows the whole system on
   one page and follows one video through it.
2. The [glossary](docs/glossary.md) explains the AT Protocol and BitTorrent
   terms.
3. Each part of the system has a page of its own, linked from the overview.
   Each opens with a short summary before the detail.
4. The [decisions](docs/architecture/decisions/README.md) say why it's built
   this way. The
   [open problems](docs/architecture/open-problems/README.md) say what isn't
   decided yet, such as how to count views that can be trusted without
   tracking viewers.

`uv run docs/scripts/build-book.py` builds the same site locally, if `mdbook`
and `d2` are installed. A pull request that changes the docs gets a preview of
the site.

## Licence

tortok is licensed under the [Apache License 2.0](LICENSE). The Big Buck Bunny
test clips are © Blender Foundation under CC-BY 3.0; see
[`test-content/clips/CREDITS.md`](test-content/clips/CREDITS.md).
