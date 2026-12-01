# Client (Expo / React Native)

The client is the tortok app: one codebase in `tortok/` that runs on iOS, Android and the web. It signs a person in with the atproto account they already have, shows a vertical feed of short videos, and plays them. It's written in TypeScript on React Native and Expo, the toolkit that builds one React Native app for all three platforms.

*This page gives the client's design: its parts, what each promises, and what the code can't tell you. For how a part works, read the source each section names. The reasons are in the [decisions](#decisions-behind-this) at the end, what isn't built yet is under [Implementation status](#implementation-status), and terms such as PDS and AppView are in the [glossary](../glossary.md).*

## In short

- **It's an atproto client.** Login is OAuth against the user's own PDS, the server that holds their account and data ([Authentication](#authentication)).
- **The feed comes from an AppView**, the server that indexes posts and serves them as a feed ([API client](#api-client)).
- **The feed holds two kinds of post, and each plays its own way** ([Feed and player](#feed-and-player)).
- **It's read-only for now**: the app can't publish, like, comment or share ([Implementation status](#implementation-status)).
- **Nothing the app records about viewing leaves the device** ([What the app records](#what-the-app-records)).
- **Web is the least finished platform**, with no P2P ([Web](#web)).
- **Three kinds of test cover the app** ([Testing](#testing)).

![The app's code by layer: screens, state, lib, and what each keeps on the device](diagrams/client-structure.svg)

*The app's own code by layer. An arrow means "uses". Source: [`diagrams/client-structure.d2`](diagrams/client-structure.d2).*

## Stack and build

`tortok/package.json` has the versions and the scripts, and `tortok/app.json` the build's configuration. Three of `app.json`'s settings have reasons the file can't hold:

- **Plain HTTP is allowed on Android in every build.** The torrent bridge serves the player over plain HTTP on the phone's own loopback address, and development and e2e builds reach their backend the same way.
- **Camera, microphone and related permissions are blocked on Android.** The app needs none, because P2P uses WebRTC data channels only, but the `react-native-webrtc` plugin adds them to the manifest all the same.
- **On iOS the plugin's camera and microphone usage strings stay.** The WebRTC library references those APIs, and Apple rejects a binary that references them without purpose strings. The app never requests either permission.

**Build flags.** Expo inlines `EXPO_PUBLIC_*` variables into the bundle when it is built, so each is fixed for a build, and user builds set none. `tortok/.env.local.example` documents the two a developer may set. The rest belong to the e2e and perf builds ([Testing](#testing)).

**Patches.** `patch-package` applies the two in `tortok/patches/` at install. One stops `bittorrent-tracker` crashing a release build on any `ws://` tracker ([Decision 0021](decisions/0021-e2e-on-hosted-runners.md)). The other lets `expo-video`'s Android HTTP client reach loopback addresses without a proxy ([p2p-torrent](p2p-torrent.md#torrent-engine)). `package.json` lists that module under `expo.autolinking.android.buildFromSource`, so that the build compiles it and the patch applies. Compiling leaves build output inside `node_modules/expo-video`, so remake the patch with `npx patch-package expo-video --exclude '^(package\.json|android/build/.*)$'`.

## Navigation and session gating

Routes live in `tortok/app/`: the login screen, and three tabs, which are Home (the feed), Record (a placeholder) and Profile. The root layout (`_layout.tsx`) chooses between the login screen and the tabs by whether a DID, the account's permanent identifier, is stored on the device. A perf build ([Testing](#testing)) shows the tabs with nobody signed in.

## Authentication

Login is atproto OAuth against the user's own PDS, using the PAR and DPoP extensions to OAuth. The `@atproto/oauth-client-expo` package runs it (`tortok/lib/atproto/oauth.ts`), and [auth-signup](auth-signup.md#sign-in) draws the steps.

- **The OAuth client keeps its sessions and DPoP keys itself**, apart from the app's own state. On iOS and Android they're in its own MMKV stores, whose ids begin `expo-atproto-oauth-client`, and on web in IndexedDB. MMKV is a key-value store on the device.
- **The auth store (`tortok/stores/auth.ts`) holds the DID**, which the root layout gates on, and the last handle. It persists to `expo-secure-store` on native and to `localStorage` on web.
- **Launch doesn't wait for the session**, which loads in the background, and sign-out goes ahead when the revoke fails.
- **The bundled client metadata, `tortok/assets/oauth-client-metadata.json`, must match the hosted `client_id` document**, whose source is `web/public/.well-known/`.

## API client

`tortok/lib/api.ts` talks to the AppView, whose routes are described in [backend](backend.md#http-surface). It makes unauthenticated GETs, since the AppView's API is read-only. Each feed item says how to play it ([backend](backend.md#videos-and-feed)).

Which AppView the app reads is the user's choice, held in `tortok/stores/appview.ts`. The feed's query key includes it, so a change loads the new AppView's feed. Until the user picks one, the build's default applies: `EXPO_PUBLIC_API_URL` if the build sets it, else in dev the Metro host's address on port 8080, else tortok's AppView, `https://appview.tortok.app`.

The user enters another on the Profile screen (`tortok/app/(tabs)/profile.tsx`), which also shows the signed-in handle and DID and the sign-out button. The address must serve a feed before it is saved, and release builds take only `https`, apart from the build's own default. The choice persists in MMKV, since it isn't secret.

## Feed and player

The feed (`tortok/app/(tabs)/index.tsx`) is a full-height vertical list that shows one video at a time. Each item shows its poster until its video can play. The feed is public and needs no session. It loads the first page only and keeps it in memory, so a feed is as it was when the screen loaded until the app restarts or the AppView setting changes.

### Display states

Each feed item runs a small display state machine with five states, and shows its poster in two of them, `idle` and `loading`.

![The five display states of a feed item and what moves it between them](diagrams/feed-item-states.svg)

*A feed item's display states. Source: [`diagrams/feed-item-states.d2`](diagrams/feed-item-states.d2).*

`error` comes only from the player. An item whose playback URL never arrives stays `idle` on its poster, with no message and no Retry. That is what happens to a torrent that can't be added, or on web to a post with no webseed. A native post is also `idle`, not `loading`, while its URL is being resolved: until the torrent's first piece is in, or a time limit passes ([p2p-torrent](p2p-torrent.md#torrent-engine)).

### Playback URLs

An item resolves a playback URL only when it is wanted (`tortok/lib/usePlaybackUrl.ts`), and each kind of post gets its own:

- **A native post** is an `app.tortok.video.post` record. On iOS and Android it plays over WebTorrent, where viewers pass pieces of the video to each other: the player gets a local URL served from the torrent by the WebTorrent bridge ([p2p-torrent](p2p-torrent.md#torrent-engine)). On web it plays a webseed, an HTTP copy of the file, with no P2P.
- **A bridged post** is a Bluesky video post that the AppView's bridge has qualified. It plays Bluesky's HLS stream, which is video cut into short segments and fetched over plain HTTP, with no P2P. Its "via Bluesky" badge opens the post on bsky.app.

### The player

Each item creates one `expo-video` player at mount and swaps its source. Which items are wanted decides which players hold a source, and at most two do: the active item's, and a bridged post's when it is next. The next post's player loads the stream behind its poster, so when the post is swiped to it only has to play. [The playback spike](decisions/spikes/does-the-feed-start-quickly-and-play-smoothly-on-real-android-phones.md) has the timings.

Warming has two costs. The next bridged post is buffered whether or not it is watched. And returns behave differently by direction: a bridged post left for the item before it keeps its source and resumes where it was left, and every other return starts cold and from the beginning.

A native post that is next isn't warmed. `usePrefetch` reads its first bytes ahead instead, and `useSeedPolicy` applies the [client seeding policy](p2p-torrent.md#client-seeding-policy) (`tortok/lib/webtorrent/`). Web doesn't warm at all, because giving a player a source there also starts it.

On Android the player caches a native post's source, so it fetches a clip from the bridge once. With no cache a looping player fetches it again and again, and each fetch passes through the JavaScript thread ([p2p-torrent](p2p-torrent.md#torrent-engine)). The cache is keyed by the bridge's URL, whose port changes with every launch, so the root layout clears it at launch.

### What the app records

The app makes two records of viewing. Neither is sent anywhere.

- **The watch history** (`tortok/lib/watchHistory.ts`) is a log of view events in MMKV, which nothing reads yet. It is a log rather than totals because ranking's modes and explanations need each view's time ([`feed-ranking.md`](open-problems/feed-ranking.md)).
- **The playback record** (`tortok/lib/playbackTrace.ts`) ends each stint as the active item with one `[playback]` log line, a JSON record of how the playback went. Every build logs it.

## Web

The web build shares the app's code. `npm run web` starts it under Metro, and nothing in CI or the scripts builds or tests it. It differs in four ways:

- **Playback.** A native post plays from a webseed over plain HTTP ([Feed and player](#feed-and-player)). No player is warmed and none caches.
- **The torrent engine still loads.** `usePrefetch` and `useSeedPolicy` don't check the platform. Each makes the WebTorrent client and adds the torrent before the stub bridge rejects, and nothing removes a torrent added that way. This is read from `tortok/lib/webtorrent/client.ts`; it hasn't been watched in a browser.
- **Storage.** MMKV's web build is `localStorage`, so the AppView choice and the watch history are there with the DID and last handle.
- **Sign-in** runs the OAuth package's browser client, in a popup. It hasn't been verified ([auth-signup](auth-signup.md#implementation-status)).

## Testing

The app has three kinds of test: Jest unit tests, a Detox end-to-end suite that drives the built app on a simulator or emulator, and playback measured by hand on real phones.

### Unit tests

The Jest tests are the `*.test.ts` files beside the code in `tortok/stores/` and `tortok/lib/`. CI runs them with the app's typecheck (`.github/workflows/ci.yml`, job `client`).

### End-to-end tests

`tortok/e2e/` holds the Detox suite. It runs on the iOS simulator and the Android emulator against release builds ([Decision 0021](decisions/0021-e2e-on-hosted-runners.md)), and CI runs both platforms on every pull request that changes code (`.github/workflows/e2e.yml`).

- **The stack.** `scripts/e2e-up.sh` starts what the app talks to, with a throwaway PDS in place of the real network ([infrastructure](infrastructure.md#local-stacks)). Its feed is the five test clips, published to that PDS by `scripts/seed-fixtures.mjs`, and one bridged post whose playlist the content server serves in place of Bluesky's video service.
- **Test sign-in.** e2e builds are bundled with `EXPO_PUBLIC_E2E=1`, which adds a test sign-in form to the login screen (`tortok/lib/atproto/devSignIn.ts`): an app password against the test PDS. The real OAuth flow isn't driven by the suite.
- **Running it locally.** `tortok/.detoxrc.js` says how. `npx expo prebuild` comes first.
- **Logs.** A release build's JS logs are in Detox's `device.log` artifact under `com.facebook.react.log`, kept for failing tests only.

### Playback on real phones

Playback on real phones is measured by hand with a perf build, on rented phones. [The spike](decisions/spikes/does-the-feed-start-quickly-and-play-smoothly-on-real-android-phones.md) holds the method and the results.

`npm run perf:apk` (`scripts/perf-apk.sh`) makes a release APK bundled with `EXPO_PUBLIC_PERF=1` (`tortok/lib/perfBuild.ts`), and `.github/workflows/perf-apk.yml` runs the same script on demand. The perf build differs from a user build in two ways:

- **It opens the feed signed out**, because nobody can sign in on a rented phone.
- **Its feed is made for measuring**: a longer page of the newest posts with pinned posts mixed in. The script pins production's five test clips, because the newest posts there are all bridged.

`npm run playback:report` (`scripts/playback-report.mjs`) reads the `[playback]` records out of a device log. The measurement can't show dropped video frames, which the player doesn't report, or peers on home networks.

## Implementation status

**Implemented:** OAuth login, the AppView setting, the feed and its player, WebTorrent playback with prefetch and the seeding policy on iOS and Android ([p2p-torrent](p2p-torrent.md)), bridged posts over HLS, the watch history, and the playback record with its perf build. The code is in `tortok/`, under `app/`, `lib/` and `stores/`.

**Deferred:**

| Part | Gap | Tracking |
|---|---|---|
| Publishing, and the OAuth session | The session is built and unused: nothing builds an agent from it or writes to the PDS. An e2e build's test sign-in keeps no session at all, so Detox can't yet drive anything that needs one. | [Phase 3 plan](../plans/phase-3-atproto.md), Unit 3 |
| Recording and upload | The Record tab is a placeholder. When recording is built, it must take `CAMERA` and `RECORD_AUDIO` back out of `android.blockedPermissions` in `app.json`, and replace the iOS usage strings with ones that describe recording. | Out of scope for v1 |
| Likes, comments and sharing | Not built. The feed's overlay has no action buttons. | Not in Phase 3 |
| Feed pagination | The feed is its first page, with no pagination in the UI, no pull-to-refresh, and no retry control when the load fails. | None yet |
| View reporting | Not built. What the app records about viewing stays on the device. | [`view-counting.md`](open-problems/view-counting.md) |
| Profile | It doesn't fetch the atproto profile, so it has no display name, avatar or bio. It has no grid of the user's own videos: the author feed that would fill one isn't built. | None yet |
| Finding an AppView | Finding one through a service DID and PDS proxying isn't built. The setting takes a URL. | Decision 4 in the [Phase 3 plan](../plans/phase-3-atproto.md) |
| Web cookie auth | On web the DID sits in `localStorage` and the tokens in IndexedDB. | [Phase 3 plan](../plans/phase-3-atproto.md), Unit 7 |
| Web | There is no Service Worker streamer, so the browser plays no torrent. Nothing builds or tests the web app in CI ([Web](#web)). | None yet |
| iOS player cache | iOS doesn't cache a native post's source as Android does, and it hasn't been measured. | None yet |
| App identity | The bundle identifier and Android package are still the template's `com.anonymous.tortok`. | None yet |

## Decisions behind this

- [Decision 0004 — Client is Expo + React Native + TypeScript](decisions/0004-client-expo-react-native.md)
- [Decision 0007 — Signup UX and spam prevention](decisions/0007-signup-and-spam-prevention.md) and [Decision 0019 — v1 uses each user's existing PDS through atproto OAuth](decisions/0019-v1-uses-existing-pds-via-oauth.md) — login is atproto OAuth against the user's existing PDS.
- [Decision 0009 — Client seeding policy](decisions/0009-client-seeding-policy.md) — what the feed seeds back, via `useSeedPolicy`.
- [Decision 0010 — Bridge Bluesky video posts into the feed](decisions/0010-bluesky-video-bridge.md) — bridged posts play Bluesky's HLS playlist, with no P2P.
- [Decision 0016 — Testing strategy](decisions/0016-testing-strategy-where-each-kind-of-test-lives.md) — targeted client unit tests; Detox as the start of tier 1.
- [Decision 0017 — The AppView's Postgres is a rebuildable index](decisions/0017-appview-postgres-is-a-rebuildable-index.md) — the client must choose its AppView at runtime.
- [Decision 0021 — End-to-end tests run on GitHub-hosted runners](decisions/0021-e2e-on-hosted-runners.md) — Detox on both platforms in CI, against a throwaway stack with its own PDS.
- [Decision 0022 — Clients learn extra video sources from their AppView](decisions/0022-clients-learn-extra-video-sources-from-their-appview.md) — the feed item's `sources`, merged into each torrent.
