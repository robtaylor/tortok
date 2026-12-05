# Changelog

All notable changes to TorTok are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/), and the project uses
[Semantic Versioning](https://semver.org/). See `docs/release-process.md`
for how a release is cut.

## [Unreleased]

### What this means for you

<!--
A few benefit-framed bullets: what a user can now *do*, not what changed
internally. This block becomes the release intro, so write it for someone
deciding whether to upgrade.
-->

- <You can now …>

### Added

- The docs are published as a browsable site at <https://robtaylor.github.io/tortok/>, built from `main` with the diagrams rendered. Every pull request that changes the docs gets a preview of its own, linked from a comment on the pull request and removed when it closes. `uv run docs/scripts/build-book.py` builds the same site locally with mdBook and d2, and fails on a link that leads nowhere.
- The docs read from an overview down to the detail. The docs site's sidebar is a reading order for someone new: what TorTok is, how it works, each part in depth, the decisions, what comes next and how to work on it. "How TorTok works" follows one video through the system, a glossary explains the AT Protocol and BitTorrent terms, and every architecture page opens with a plain summary, "In short", before its detail.
- The app logs one `[playback]` record for each video watched: how long it took to start, each stall and its length, and the longest the app was held up. `npm run playback:report -- <device log>` turns a phone's log into start times and stall figures for bridged and native posts. Nothing is sent anywhere.
- `npm run perf:apk` builds the Android app for measuring playback on a real phone: it opens the feed without sign-in and mixes production's five test clips into the newest posts, so both kinds of playback are measured. Workflow `perf-apk` builds the same APK on demand. User builds are unchanged.
- The backend runs the Bluesky bridge's firehose and engagement poller when `BRIDGE_ENABLED=true`. It is off by default, and setting it back to `false` switches the bridge off without a code change. Production runs it, so the feed starts to include bridged Bluesky posts (Phase 3 Unit 2.5D).
- The app plays bridged Bluesky posts: straight from Bluesky's HLS stream, with a "via Bluesky" badge that opens the post on bsky.app. It also keeps a private watch history on your phone (time watched, completions, loops, skips), which never leaves it, so a future feed can adapt to you (Phase 3 Unit 2.5D).
- The feed serves bridged Bluesky posts the engagement poller has let in, interleaved with native posts by date, as a new HLS playback kind with Bluesky's thumbnail and the author's Bluesky handle and avatar (Phase 3 Unit 2.5D).
- The backend has the Bluesky bridge's engagement poller: it re-checks bridged posts against Bluesky, drops ones that are deleted, labelled NSFW or by authors who opted out (`!no-unauthenticated` or `#nobridge`), and lets a post into the feed once it has 50 likes, 10 reposts or an author with 5,000 followers. Thresholds are configurable (Phase 3 Unit 2.5D, Decision 0023).
- The backend has the Bluesky bridge's firehose: it picks portrait and square video posts off Bluesky's Jetstream, stores their self-labels, and skips NSFW posts and opted-out authors (Phase 3 Unit 2.5D, Decision 0023).
- A `labels` table stores every atproto label the AppView sees, ready for the Bluesky bridge (Phase 3 Unit 2.5D, Decision 0023). The labels that keep a bridged post out are configurable with `BRIDGE_NSFW_LABELS`.
- Profile has an AppView setting: the app reads its feed from `https://appview.tortok.app` by default, and you can point it at another TorTok AppView. A new address is checked before it's saved (Phase 3 Unit 2.5C, Decision 0017).
- CI runs the app's typecheck and unit tests (`npm test` in `tortok/`).
- The feed shows `app.tortok.video.post` records indexed from the network, not the legacy video table. Authors show as their verified handle, else their display name. Posters and `.torrent` files come from a new blob route, `GET /blob/:did/:cid`, which checks every blob against its CID and serves it as immutable, so Cloudflare can cache it for good (Phase 3 Unit 2.5B).
- Feed items list extra trackers (and, once mirrors exist, webseeds) that the app adds to each torrent, so new sources need no app release (Decision 0022).
- The backend indexes `app.tortok.video.post` records from the network: a Jetstream subscriber with a saved cursor, `listRecords` backfill of known accounts, record validation against the Lexicon, and authors resolved from their own DID documents and PDSes. New tables `posts`, `profiles`, `ingest_cursor` and `known_accounts` (Phase 3 Unit 2.5B).
- `scripts/seed-fixtures.mjs` (`npm run seed:fixtures`) publishes the five test clips as `app.tortok.video.post` records from the dev account, with their posters and `.torrent` files as PDS blobs.
- The `app.tortok.video.post` Lexicon has an optional `torrentBlob` holding the post's `.torrent` file, so a post can start with no peer (Decision 0020). The unused `hlsFallbackUrl` is gone.
- Production is smoke-checked every 15 minutes, read-only (`scripts/smoke.mjs`, `.github/workflows/smoke.yml`): `/health` with the deployed git SHA and Postgres reachable, the feed's contract, and each feed item's webseed serving pieces that match its `.torrent`. It also fails when production is more than a day behind `main`'s backend. `npm run deploy:backend` deploys `main` with its SHA baked in and runs the same check after.
- Backend deploys are blue-green: traffic moves to a new machine only once it's serving, which needs Postgres.
- End-to-end tests run in CI on every pull request that changes code, on the iOS simulator and the Android emulator: sign-in, the feed, playback, pause, swiping, tabs, profile and sign-out (Detox, against a throwaway local stack with its own atproto PDS; Decision 0021).
- CI on GitHub Actions: the backend typecheck and Jest suite (with a Postgres 17 service) and the doc linter run on every pull request and push to `main`.
- TorTok is licensed under Apache-2.0 (`LICENSE`), and the repository is public.
- `scripts/seed-prod-test-content.mjs` publishes the Big Buck Bunny test clips to an environment (R2 upload + feed rows), each playable from its R2 webseed with no seeder.
- `scripts/webseed-only-test.mjs` checks that a torrent downloads completely from its webseed with all peer discovery off.

### Changed

- A video post's record names no host. Its magnet and `.torrent` name the video by its hash alone, and the AppView lists where to fetch it: its trackers, and `<origin>/v/<infohash>` on each content origin (Decision 0028). New uploads use 256 KiB pieces. The five test clips are published again in this form.
- The app uses a post's `.torrent` only if its info hash is the one in the signed record, and otherwise falls back to the magnet (Decision 0020 item 2).
- The app is called TorTok on the home screen, as it is on its sign-in screen. It was installed as "tortok".
- A bridged Bluesky video starts almost at once when you swipe to it: the app loads the next one while the current one plays. On a slow Android phone it shows in about a tenth of a second; started cold it took 1.2 to 1.4 seconds. The first video after opening the app, and one you swipe back to, still start cold.
- When the feed fails to load, the app's log now says why. The screen still says only that it failed.
- The app's local video server logs the port it listens on and each request with its answer, and what serving it cost: bytes sent, time to the first byte, and time spent writing.
- On Android a native post is fetched from the app's local video server once. The player used to fetch a 20-second clip four times before its first loop ended and once for each loop after, and on a slow phone each fetch held the app up for about 3 seconds. The player now caches it; the cache is cleared at each launch.
- A failing production smoke check now opens one GitHub issue for the incident, labelled `smoke-failure`, and closes it when the check has passed four times running. Before, each failed run only sent an email: 139 of them in the 36-hour stall of 2026-11-22, and nothing acted on them. Opening the issue starts a Claude Code scheduled task that looks into the failure and comments on the issue; the same task checks production once a day (`.github/workflows/smoke.yml`).
- The Bluesky bridge keeps a bridged post for 30 days (`BRIDGE_RECHECK_DAYS`), re-checks it at least daily until then, and then deletes it. Before, a served post stayed in the feed unchecked once it was 30 days old, so an opt-out or label added later never reached it (Decision 0024).
- The bridge counts a post's age from when it indexed the record, not from the date the record carries, so a backdated post gets the same checks as any other.
- Native build logs are mostly quiet: dependencies' compiler warnings are suppressed at `expo prebuild` (iOS from about 3,700 to about 580, Android from about 730 to about 5). `TORTOK_NATIVE_WARNINGS=1` brings them back.
- The backend and tracker run on Node 22 (was Node 18, out of support since April 2025), in their Docker images and in CI.
- Production backend (`tortok-api` on Fly.io) keeps one machine running at all times, so the in-process origin seeder no longer stops when traffic idles.
- Backend seeder announces only to TorTok's own trackers (`TRACKER_URLS`; local tracker in dev, `tortok-tracker.fly.dev` in production), not public `wss://` trackers.
- Content is served from `content.tortok.net`, the R2 bucket's custom domain behind Cloudflare's cache, instead of the rate-limited `r2.dev` URL. Production webseeds, torrent files and posters use it.
- Production's native content is the five Big Buck Bunny test clips; the stale April test video is gone. Detox feed/navigation tests updated to match.
- The public R2 bucket now sends CORS headers for `GET`/`HEAD` with `Range`, so the web client can use the webseed.
- Postgres SSL follows the `sslmode` in `DATABASE_URL`; production connects over Fly's private network with `sslmode=disable`.
- Production boot fails if `TRACKER_URLS` is unset; `backend/fly.toml` sets it. (`CONTENT_ORIGIN_URL` was required too while the backend had a seeder.)
- The Android app no longer requests camera, microphone, Bluetooth, overlay or audio-settings permissions; they return when recording is built.
- The repository has a root `README.md` with a layout map and a local quickstart.

### Removed

- TorTok's TURN relay (Decision 0027). Nothing could reach the server, which had no IP address, and the app never asked for its credentials. The Fly app `tortok-turn`, the `coturn/` image, the AppView's `GET /turn/credentials` route, the smoke check's test of it and `scripts/init-dev-secrets.sh` are gone, and so is the `TURN_SECRET` secret on the AppView. `scripts/dev-up.sh` no longer makes a `backend/.env`; the backend runs without one. A viewer who can't reach a peer plays from the webseed, as before.
- The legacy native backend: email/password sign-up and login (`/auth/*`), JWT auth and `JWT_SECRET`, the create, like, view and URL-rewrite routes, `/.well-known/tortok`, and the `users`, `videos`, `hashtags`, `video_hashtags`, `follows`, `likes` and `views` tables, which are dropped on boot. Content reaches the AppView only through atproto (Phase 3 Unit 2.5C).
- The backend's in-process WebTorrent seeder, `/seeder/stats`, `/content/*` and the HLS fixture behind them. R2 webseeds deliver the content; the API machine stays always-on for ingest.
- `scripts/seed-prod-test-content.mjs` and `test-content/seed-db.mjs`, which wrote the legacy `videos` table, `scripts/webseed-only-test.mjs`, whose check `npm run smoke` now makes on every feed item, and `scripts/r2-smoke-test.mjs`, a credentials check written for the Phase 0b seeder. `scripts/upload-test-clips.mjs` (`npm run upload:test-clips`) keeps the R2 upload.
- The local content server's poster and `.torrent` routes and its `bbb-0?.magnet.txt` and `.torrent` files, which nothing read, and the unused legacy `test-content/magnet.txt`, `poster.jpg` and `test_video.mp4`. It now seeds the torrents `scripts/lib/test-clips.mjs` builds, the same ones `seed-fixtures.mjs` publishes.
- The app's legacy email/password sign-up screen and sign-in code, and the Comment and Share buttons, which did nothing. Development installs from before this change keep a dead legacy token in secure storage until reinstalled (Phase 3 Unit 2.5C).
- The Like button, and like and view counts in the feed: Phase 3 ships no likes.
- `react-native-reanimated` and `react-native-worklets`, unused template dependencies whose Android release build failed with this Gradle plugin version.
- Google Cloud Run deployment (`backend/deploy.sh`) and the Cloud SQL socket handling; Fly.io is the only backend deployment.
- The standalone `tortok-seeder` Fly app, destroyed after a spike showed the R2 webseed alone delivers complete content.
- The Swift-era `designs/` specifications; their still-current content moved into the open problems, release plan and release process.

### Fixed

- The feed's end-to-end tests try a swipe again when the Android emulator loses one. A lost swipe failed one run on `main`.
- The README's quickstart works on a fresh clone as far as a running app. It left out `npm install` at the repo root, which the content server's imports need, and the first build of the app. Its status now says what production's feed shows, and what works only in part: web, and the seeding limits.
- A fresh clone's backend starts. `backend/.env.example` set `DATABASE_URL` and `TRACKER_URLS` to nothing, `scripts/dev-up.sh` copied that file to `backend/.env`, and the backend refuses both when they are set but empty. The example now leaves them commented out with their defaults.
- The Android end-to-end job no longer fails when the emulator's launcher is slow to start. Android put "Pixel Launcher isn't responding" over the app, and every test then failed waiting for the app's window. The job closes any such dialog before the tests begin (`scripts/e2e-android-dialogs.sh`), and fails with the dialog's name if one won't close.
- Native posts start quickly on a slow Android phone, and the app stays responsive while they load. The app's local video server wrote a whole clip in one go, and until it finished the app couldn't act on the player being ready. On a Moto G22 a clip took 3 seconds to start and held the app up for over 3 seconds; it now starts in about half a second, with hold-ups near 100 ms. The server now waits for the player to take each piece before sending the next.
- Native posts play on an Android phone whose network or VPN sets a proxy. Android sends requests for the phone's own address to the proxy too, so the player's request for the app's local video server never arrived and the post showed "Failed to load video". The player now connects to the phone directly, and prefetch reads the torrent without a network request.
- A full batch of Bluesky posts with very long addresses no longer stops the bridge's checks. Bluesky's AppView refuses a request URL past about 8,000 characters, and 25 posts with 512-character record keys make one of 14,780. The poller asked for the same batch again for ever, and checked nothing behind it. It now splits a batch into requests that fit (`backend/src/services/bskyEngagementPoller.ts`).
- A follower count from Bluesky that isn't a whole number the database can hold is stored as unknown. Before, the database refused it and the batch failed.
- One event the backend can't handle no longer stops a Jetstream subscription. On 2026-11-22 a Bluesky post with a NUL character in its text made its insert fail every time. The bridge retried that one event every second and a half for 36 hours, indexing nothing, until Bluesky's Jetstream no longer had it; about 12 minutes of posts were lost. An event that fails three times running while the database is up is now logged and skipped, whatever the error, at most 20 an hour; past that the subscription stops and `/health` reports it stalled. If the skipped event was an edit, the version indexed before it is removed. Native ingest had the same weakness (`backend/src/services/jetstream.ts`).
- NUL characters are dropped from everything read from the network, where it is parsed, and from everything written to the database. Postgres can't store one (`backend/src/atproto/json.ts`, `backend/src/db/index.ts`).
- A failure that repeats on every Jetstream connection is now retried up to a minute apart. The reconnect backoff used to start again whenever a socket opened, so the 36-hour stall made 83,615 connections to Bluesky's Jetstream. It now starts again only after a socket that stayed open for 30 seconds with events being handled on it.
- Records the index can't hold are skipped as invalid, not passed to the database to refuse: an aspect ratio wider or taller than an `INTEGER`, a `createdAt` before year 1, and the record keys `.` and `..`.
- The backend's Jetstream subscriptions no longer stall when Jetstream leaves a connection open and stops sending on it. On 2026-11-19 that stopped the Bluesky bridge indexing for 26 hours, and nothing noticed. A socket that delivers nothing for a minute is now dropped and reconnected. `/health` reports a subscription whose cursor hasn't moved for five minutes, and a bridge poller whose batches keep failing (`ingest`, `bridge`), and the smoke check fails on either.
- Catching up after a gap no longer drops events or reconnects in a loop. Jetstream replays far faster than the backend handles events, so the backend now pauses the socket while events are queued. It also ignores what a socket it has left still delivers, which used to move the cursor past events it had dropped.
- A database query that gets no answer within 30 seconds now fails. Before, it waited for ever, and whatever was waiting on it (a Jetstream handler, the bridge's poller) stopped without a word.
- Bridged Bluesky posts no longer stay in the feed while the bridge is switched off or its poller is failing. The feed leaves a bridged post out once its check is a day overdue, and serves it again when the bridge has re-read it. A label or opt-out now goes unseen for two days at most (three for `#nobridge`, which the bridge reads from the profile once a day), and switching the bridge off takes its posts out of the feed within two days (Decision 0025).
- The bridge's poller no longer takes an unreadable reply from Bluesky's AppView for an empty one. An empty answer is acted on, so such a reply would have deleted every post it asked about. The batch now fails and is retried.
- An author who removes `#nobridge` or the `!no-unauthenticated` label is bridged again from their next video post. Before, an exclusion never lifted. Their earlier posts don't come back.
- The production smoke check no longer fails because one Bluesky account's dead videos head the feed. It reads the feed's 50 newest items, not 20, and checks every author's first item before anyone's second, so the five bridged items it checks come from up to five authors. On 2026-11-27 one account's posts, whose videos Bluesky didn't serve, were the first five items of the feed at two checks and failed both.
- The scheduled production smoke check passes again: Cloudflare's Bot Fight Mode, which answered GitHub's runners with a challenge, is off for `tortok.app`. It had failed every scheduled run since the check moved to `appview.tortok.app` on 2026-11-12.
- The Bluesky bridge removes every bridged post by an author who opts out (`!no-unauthenticated` or `#nobridge`), or whose account is labelled NSFW, as soon as it notices. Before, each post waited for its own next check, up to a day, and a post more than 30 days old stayed in the feed for good (Phase 3 Unit 2.5D, Decision 0023).
- Pressing return in Profile's AppView field saves the address now in the field. Straight after a paste it could check the previous text instead and show that text's error.
- The feed loads after signing in with Bluesky. It used to wait for a legacy login token that atproto sign-in never creates, so the Home tab stayed empty. The Profile tab shows the signed-in handle and the sign-out button instead of rendering blank.
- On Android, a fast swipe moves one video, as on iOS; it used to fly past several.
- Release builds no longer crash when a video's magnet lists a `ws://` tracker (a `bittorrent-tracker` bug, patched in `tortok/patches/`).
- `SeederService`'s webseed URL is now the parent of each seeded directory, so webseed fetches for its multi-file torrents no longer 404.
- Backend shuts down gracefully on both SIGINT (Ctrl+C) and SIGTERM (which `backend/fly.toml` now sets as Fly's kill signal), closing HTTP, the seeder, and the Postgres pool under a deadline. Previously only SIGTERM was handled, so Fly stops skipped it.
- Spike seeder (`test-content/seeder.mjs`) shuts down cleanly on SIGTERM from `scripts/dev-down.sh`, not just Ctrl+C.
