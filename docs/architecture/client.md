# Client (Expo / React Native)

The client is the tortok app: one codebase in `tortok/` that runs on iOS,
Android and the web. It signs a person in with the atproto account they
already have, shows a vertical feed of short videos, and plays them. It's
written in TypeScript on React Native and Expo, the toolkit that builds one
React Native app for all three platforms.

*This page describes the code as it is today. The reasons are in the [decisions](#decisions-behind-this) at the end, what isn't built yet is under [Implementation status](#implementation-status), and terms such as PDS and AppView are in the [glossary](../glossary.md).*

## In short

- **It's an atproto client.** Login is atproto OAuth against the user's own
  PDS, the server that holds their account and data. The app has no legacy
  email/password path. See [Authentication](#authentication).
- **The feed comes from an AppView**, the server that indexes posts from the
  network and serves them as a feed. The app reads tortok's AppView unless
  the user points it at another. See [API client](#api-client) and
  [Profile](#profile).
- **The feed holds two kinds of post.** A native post is an
  `app.tortok.video.post` record. A bridged post is a Bluesky video post that
  the AppView's bridge has qualified.
- **Each kind plays its own way.** On iOS and Android a native post plays
  over WebTorrent, where viewers pass pieces of the video to each other. A
  bridged post plays Bluesky's HLS stream, which is video cut into short
  segments and fetched over plain HTTP. See
  [Feed and player](#feed-and-player). The P2P engine itself is documented in
  [p2p-torrent](p2p-torrent.md).
- **It's read-only for now.** The feed is the first ten posts, with no
  pagination, refresh, likes, comments or sharing. The app can't publish
  either: the Record tab is a placeholder, and nothing uses the OAuth session
  that signing in creates. See
  [Implementation status](#implementation-status).
- **Nothing the app records about viewing leaves the device.** A watch
  history is kept on the phone and a timing record of each playback goes to
  the log. Neither is sent anywhere.
- **Web is the least finished platform.** It plays a native post from an HTTP
  copy with no P2P, and nothing in CI builds or tests it. See [Web](#web).
- **Three kinds of test cover the app:** Jest unit tests, a Detox end-to-end
  suite on both phone platforms, and playback measured by hand on real
  phones. See [Testing](#testing).

![The app's code by layer: screens, state, lib, and what each keeps on the device](diagrams/client-structure.svg)

*The app's own code by layer. An arrow means "uses". Source:
[`diagrams/client-structure.d2`](diagrams/client-structure.d2).*

## Stack and build

The app is built on Expo SDK 54, with React Native 0.81 and React 19.1.

- **New Architecture:** enabled (`app.json`).
- **Routing:** Expo Router 6 with typed routes (entry `expo-router/entry`).
- **Video:** **`expo-video`** (`useVideoPlayer` / `VideoView`), not
  react-native-video.
- **State:** server state goes through TanStack Query 5, and client state
  through Zustand 5.
- **Web:** builds with Metro to static output.

### App configuration

`app.json` sets:

- the URL scheme `app.tortok`, used as the OAuth redirect;
- an iOS deployment target of 26.3;
- Android cleartext traffic, which allows plain HTTP;
- the `react-native-webrtc` config plugin.

Cleartext is on in every build. The torrent bridge serves the player over
plain HTTP on the phone's own loopback address, and development and e2e
builds reach their backend the same way.

The bundle identifier and Android package are still the template's
`com.anonymous.tortok`.

### Permissions

The app needs no camera, microphone or related access, because P2P uses
WebRTC data channels only. The `react-native-webrtc` plugin asks for them all
the same, and each platform deals with that differently.

- **Android.** The plugin adds `CAMERA`, `RECORD_AUDIO`, `BLUETOOTH`,
  `SYSTEM_ALERT_WINDOW` and `MODIFY_AUDIO_SETTINGS` to the Android manifest
  unconditionally. So `app.json` lists all five under
  `android.blockedPermissions`, which strips them from the merged manifest.
- **iOS.** The plugin's camera and microphone usage strings stay. The WebRTC
  library references those APIs, and Apple rejects a binary that references
  them without purpose strings. The app never requests either permission.

### Scripts

`package.json` has these scripts:

- `start`, `ios` and `android`. The last two are `expo run:*`. `android`
  first runs `adb:ports`, which reverses ports 8080 and 8090 to the host, so
  the emulator reaches the services running there.
- `web`.
- `test`, the Jest unit tests.
- The Detox scripts: `e2e:build:ios`, `e2e:test:ios`, `e2e:build:android` and
  `e2e:test:android`.
- `postinstall`, which runs `patch-package`.

### Build flags

Expo inlines `EXPO_PUBLIC_*` variables into the bundle when it is built, so
each is fixed for a build. The app reads five:

| Variable | Effect | Set by |
|---|---|---|
| `EXPO_PUBLIC_API_URL` | The build's default AppView (`stores/appview.ts`) | The e2e builds, the perf build, a developer's `tortok/.env.local` |
| `EXPO_PUBLIC_E2E=1` | Adds the test sign-in form (`lib/atproto/devSignIn.ts`) and lets the AppView setting take `http` | The `e2e:build:*` scripts |
| `EXPO_PUBLIC_PERF=1` | The perf build: the feed opens signed out (`lib/perfBuild.ts`) | `scripts/perf-apk.sh` |
| `EXPO_PUBLIC_PERF_PINS` | Posts the perf build mixes into its feed | `scripts/perf-apk.sh` |
| `EXPO_PUBLIC_USE_P2P=0` | Switches the torrent engine off (`lib/webtorrent/client.ts`). On iOS and Android a native post then gets no playback URL and stays on its poster; nothing falls back to the webseed | A developer's `tortok/.env.local` |

User builds set none of them.

### Patches and config plugins

`patches/` holds two patches, which `patch-package` applies at install.

- **`bittorrent-tracker`.** Its check for `ws://` trackers read
  `window.location.protocol`, and React Native has no `window.location`
  outside development builds, so any `ws://` tracker crashed a release build.
  The patch reads it with optional chaining.
- **`expo-video`.** Its Android HTTP client is patched to reach loopback
  addresses without a proxy ([p2p-torrent](p2p-torrent.md#torrent-engine)).
  `package.json`'s `expo.autolinking.android.buildFromSource` makes the build
  compile that module so the patch applies, and the Android e2e job fails if
  the compiled module lacks it. Compiling leaves build output inside
  `node_modules/expo-video`, so remake the patch with
  `npx patch-package expo-video --exclude '^(package\.json|android/build/.*)$'`.

`plugins/` holds two local config plugins.

- `plugins/withDetoxAndroid.js` adds Detox's Android test runner at
  `expo prebuild`.
- `plugins/withQuietDependencyWarnings.js` silences compiler warnings from
  dependencies' native code: `inhibit_all_warnings!` for every pod, and
  suppressed Kotlin, Java and C/C++ warnings for every Android module except
  `app`. The app's own native code still warns.

About 580 iOS warnings remain, from umbrella headers, libtool, nullability
and Hermes. They're left for the SDK 55 upgrade. Prebuilding with
`TORTOK_NATIVE_WARNINGS=1` removes the plugin's blocks and brings every
warning back.

## Navigation and session gating

Routes live in `tortok/app/`. The root layout chooses between the login
screen and the tabs by whether a DID, the account's permanent identifier, is
stored on the device.

| Route | What it is |
|---|---|
| `_layout.tsx` | The root. It loads fonts, calls the auth store's `hydrate()`, provides a TanStack `QueryClient`, and gates on the stored DID. |
| `(auth)/` | Holds `login`, the atproto sign-in screen. Accounts are created and recovered on the user's PDS, not in the app. |
| `(tabs)/` | Holds three tabs: **Home** (`index`, the feed), **Record** (`record`, a "Coming soon" placeholder) and **Profile** (`profile`). |
| `+not-found.tsx` | Links back home. |
| `+html.tsx` | The web document shell. It installs `process.nextTick` and `process.cwd` shims for WebTorrent in the browser. |

### The gate

The root layout decides what to show from the stored DID:

- While the auth store is still restoring what it saved, it renders nothing.
- With no DID outside `(auth)`, it redirects to `/(auth)/login`.
- With a DID inside `(auth)`, it redirects to `/(tabs)`.

The gate uses `<Redirect>`, so the redirect resolves before the stack mounts.
A perf build ([Testing](#testing)) skips the redirect to login and shows the
tabs with nobody signed in.

In dev the root layout also prefixes console output with elapsed time and
drops `rn-webrtc:` debug lines.

### Polyfills

`app/_layout.tsx` imports `lib/polyfills.ts` first. It adds
`AbortSignal.timeout` and `AbortSignal.prototype.throwIfAborted`, which the
atproto OAuth client needs on Hermes, React Native's JavaScript engine. The
WebTorrent-only polyfills are separate and described in
[p2p-torrent](p2p-torrent.md#torrent-engine).

## Authentication

Login is atproto OAuth against the user's own PDS, using the PAR and DPoP
extensions to OAuth. The `@atproto/oauth-client-expo` package runs it
(`lib/atproto/oauth.ts`):

1. The user enters a Bluesky handle.
2. The client resolves it via `https://bsky.social`.
3. It opens the system auth browser.
4. It receives the redirect at `app.tortok:/auth/callback`.

The steps are drawn in [auth-signup](auth-signup.md#sign-in).

### Where the session is kept

The OAuth client keeps its sessions and DPoP keys itself, apart from the
app's own state.

- **On iOS and Android** they're in its own MMKV stores, whose ids begin
  `expo-atproto-oauth-client`. MMKV is a key-value store on the device.
- **On web** the package is its browser client, which signs in through a
  popup and keeps them in IndexedDB.

### Client metadata

The client metadata is bundled at `tortok/assets/oauth-client-metadata.json`.
It must match the hosted `client_id` document,
`https://tortok.app/.well-known/oauth-client-metadata.json`, whose source is
`web/public/.well-known/`. The three were identical when checked on
2026-11-28.

The document requests scope `atproto transition:generic` and registers two
redirect URIs: the app scheme and `https://tortok.app/auth/callback`.

### The auth store

The Zustand auth store (`stores/auth.ts`) holds two values, set by
`signInWithDid` after OAuth:

- `did`, which is what the root layout gates on.
- `lastHandle`, which survives sign-out so the login field is pre-filled.

The store persists to `expo-secure-store` on native and to `localStorage` on
web. `hydrate()` restores both values and starts loading the OAuth session in
the background, without awaiting it. `signOut()` revokes the OAuth session
and clears the DID. A failed revoke is logged and the sign-out goes ahead.

## API client

`lib/api.ts` talks to the AppView, whose routes are described in
[backend](backend.md#http-surface). It makes unauthenticated GETs, since the
AppView's API is read-only.

### Which AppView

Which AppView the app reads is the user's choice, held in
`stores/appview.ts`. Callers pass it to each request, and the feed's query
key includes it.

Until the user picks one, the build's default applies. It's the first of
these that fits:

1. `EXPO_PUBLIC_API_URL`, if the build sets it. The e2e builds do.
2. In dev, the Metro host's address on port 8080, so simulators, emulators
   and LAN devices reach the dev machine.
3. tortok's AppView, `https://appview.tortok.app`.

### Requests

`lib/api.ts` makes two requests:

- `getFeed` reads `/videos/feed`, with `limit=10` and the cursor sent as
  `offset`.
- `getVideo` reads one post by its AT-URI, the address of a record on the
  network (`/videos/:id`). Only the perf build calls it.

It tells two failures apart. `APIError` means the server answered with an
error status, and `NetworkError` means the request never completed.

Two more requests reach the AppView from elsewhere: the check that an address
the user enters serves a feed (`stores/appview.ts`), and the fetch of a
post's `.torrent` (`lib/webtorrent/client.ts`).

### The feed item

`Video` is the feed item ([backend](backend.md#videos-and-feed)). It has an
AT-URI `id`, an `author` whose `handle` is `null` unless it verified, and a
`playback` of one of two kinds:

- `torrent` for native posts: the magnet, the `.torrent` URL and the
  AppView's extra `sources`.
- `hls` for posts bridged from Bluesky: a playlist URL (Decision 0010).

Four helpers read it:

- `torrentOf()` and `hlsUrlOf()` pick out the playback of each kind.
- `blueskyPostUrl()` gives a bridged post's bsky.app page from its AT-URI.
- `authorLabel()` shows `@handle`, else the display name, else the DID.

## Feed and player

The feed (`app/(tabs)/index.tsx`) is a full-height vertical list that shows
one video at a time. Each item shows its poster until its video can play,
and the app prepares the items next to the active one before they're swiped
to.

### The list

The list is a vertical, paged `FlatList`. Each item is exactly the measured
height of the feed area. It snaps one item per swipe however fast, via
`disableIntervalMomentum`, and `viewAreaCoveragePercentThreshold: 50`
decides the active item.

On web the column is held to a 9:16 phone width, and a pointer drag of 50 px
or more moves one item up or down.

### Loading the feed

The feed query is keyed `['feed', appViewUrl]` and calls
`getFeed(appViewUrl)`. The feed is public and needs no session.

It loads the first page only. There is no pagination in the UI and no
pull-to-refresh, and the query's cache is in memory. So a feed is as it was
when the screen loaded until the app restarts or the AppView setting changes.

When the load fails the screen says "Failed to load feed", with no retry
control, and the log says why. An empty feed says "No videos yet".

### Display states

Each `VideoItem` runs a small display state machine with five states:

- `idle`: the poster is shown.
- `loading`: the poster is shown and the player is buffering.
- `playing`.
- `paused`.
- `error`, with a Retry button.

![The five display states of a feed item and what moves it between them](diagrams/feed-item-states.svg)

*A feed item's display states. Source:
[`diagrams/feed-item-states.d2`](diagrams/feed-item-states.d2).*

`error` comes only from the player. An item whose playback URL never arrives
stays `idle` on its poster, with no message and no Retry. That is what
happens to a torrent that can't be added, or on web to a post with no
webseed.

While a native post's URL is being resolved the item is also `idle`, not
`loading`. That wait lasts until the torrent's first piece is in, up to 15 s
([p2p-torrent](p2p-torrent.md#torrent-engine)).

An item that is `loading`, `playing` or `paused` also returns to `idle` if
its URL goes away.

### Playback URLs

An item resolves a playback URL only when it is wanted, through
`usePlaybackUrl(video, wanted)`, which switches on the playback kind.

- **A bridged post's URL** is its HLS playlist, played as it is over plain
  HTTP with no P2P.
- **A native post's URL** comes from `useP2PUrl(playback)`, keyed by the
  magnet. What it returns depends on the platform:
  - On native it returns a local URL served from the torrent by the
    WebTorrent bridge (see [p2p-torrent](p2p-torrent.md#torrent-engine)). The
    torrent is added with the AppView's extra trackers and webseeds.
  - On web it skips WebTorrent and returns the magnet's first webseed
    (`ws=`), else the first extra webseed. A webseed is an HTTP copy of the
    file, so web playback is plain HTTP with no P2P.

### The player

Each item creates one `expo-video` player at mount and swaps sources with
`replaceAsync`. That avoids a native player construction on every scroll.

Players loop, unmuted. Tapping the video toggles pause. Leaving the item
pauses it and returns it to `idle`.

### Warming the next bridged post

Which items are wanted decides which players hold a source. The active item
is wanted, and so is a bridged post that is next.

The next bridged post's player is given the stream while the item before it
plays. It loads the stream behind the poster with the display state still
`idle`, so when it is swiped to it only has to play. It shows in about 0.1 s
on a slow phone, against 1.2 to 1.4 s started cold.

An item that is neither active nor next gives its source up
(`replaceAsync(null)`), so at most two players hold one. Each item's changes
of source run one at a time, in order.

What this costs:

- The next bridged post is buffered whether or not it is watched, up to the
  player's buffer, which is 50 s on Android.
- Returns behave differently by direction. A bridged post left for the item
  before it is still the next item, so it keeps its source and resumes where
  it was left. Every other return starts cold and from the beginning,
  including a bridged post returned to from the item after it.
- The first video after launch starts cold too.

Two cases aren't warmed. A native post that is next is not warmed in the
player; its first bytes are read ahead instead
([Prefetch and seeding](#prefetch-and-seeding)). Web doesn't warm, because
giving a player a source there also starts it.

### Caching on Android

On Android a native post's source is given to the player with `useCaching`,
so the player fetches a clip from the bridge once.

The player buffers 50 s ahead and loops. With no cache it fetched a 20 s clip
from the bridge four times before the first loop ended and once for each loop
after. Each fetch passes through the JavaScript thread
([p2p-torrent](p2p-torrent.md#torrent-engine)).

The cache is keyed by the bridge's URL, whose port changes with every launch.
So the root layout clears it at launch, before any player exists.

iOS doesn't cache. Its player loops by seeking and its cache loads
differently, and it hasn't been measured.

### Prefetch and seeding

Three things are prepared around the active item:

- `usePrefetch(videos, activeIndex)` holds the torrents of the items directly
  before and after it and reads their first 512 KB from the torrent.
- `useSeedPolicy(activeVideo)` applies the
  [client seeding policy](p2p-torrent.md#client-seeding-policy).
- Posters for items −2 to +2 are prefetched into `expo-image`'s
  memory-and-disk cache.

On web the bridge is a stub that rejects, so prefetch yields no URL there.
[Web](#web) has what that leaves behind.

### The overlay

The overlay shows the author (`authorLabel`), the caption and hashtags. A
bridged post also gets a "via Bluesky" badge that opens the post on bsky.app.

The overlay has no action buttons: Phase 3 ships no likes, comments or
sharing.

### Watch history

`lib/watchHistory.ts` keeps a log of view events on the device. It is never
sent anywhere, and nothing reads it yet.

One event is written per stint as the active item in which something played.
It holds:

- the post, and when;
- time watched, with pauses and seeks excluded;
- loops, and whether it completed;
- the video's duration and the post's hashtags.

The viewing figures are read from the player's time updates. A skip, which is
under 2 s watched without finishing, and per-post totals are derived from the
log (`statsFor`).

It is a log rather than totals because ranking's modes and explanations need
each view's time ([`feed-ranking.md`](open-problems/feed-ranking.md)).

The log is kept in MMKV, capped at 20,000 events. Each new one past that
drops the oldest.

### Playback record

`lib/playbackTrace.ts` ends each stint as the active item with one log line:
`[playback]` and a JSON record of how the playback went. Every build logs
it, and nothing is sent anywhere. `scripts/playback-report.mjs` reads the
records from a device log ([Testing](#testing)).

The record holds:

- the post and its playback kind;
- the time from becoming active to each of four points: a playback URL, the
  player being ready, the poster giving way, and the first frame
  (`onFirstFrameRender`);
- how long it was active, the media time played and the loops;
- how many times it stalled and for how long in all, where a stall is the
  player buffering once the video was showing;
- the longest the app was held up, measured as how late a 250 ms timer
  fired, which the JavaScript thread or the main thread can cause;
- the player's error, if it failed.

The record ends when the item is left or the app leaves the foreground,
whichever comes first.

## Profile

`app/(tabs)/profile.tsx` shows the signed-in handle and DID from the auth
store, with the sign-out button. It doesn't fetch the atproto profile, so it
has no display name, avatar or bio.

The screen has no grid of the user's own videos. The author feed that would
fill one isn't built.

### The AppView setting

Below the handle and DID, the **AppView setting** shows the AppView in use
and lets the user enter another: an origin with no path.

- **What it accepts.** Release builds take only `https`, apart from the
  build's own default. Development and e2e builds also take `http`.
- **The check before saving.** The address must serve a feed, meaning
  `GET /videos/feed?limit=1` answers with a `videos` array. Otherwise the
  screen shows why and keeps the current one.
- **Where it's kept.** The choice persists in MMKV, since it isn't secret,
  and is read synchronously when the store is created. "Use the default"
  forgets it.
- **What a change does.** The feed's query is keyed by the AppView, so a
  change loads the new AppView's feed.

## Web

The web build shares the app's code and differs in the four ways below.
Nothing in CI or the scripts builds or tests it: `npm run web` starts it
under Metro, and that is the only way in.

- **Playback.** A native post plays from its first webseed over plain HTTP
  ([Feed and player](#feed-and-player)). No player is warmed and none caches.
- **The torrent engine still loads.** `useP2PUrl` skips WebTorrent on web,
  but `usePrefetch` and `useSeedPolicy` don't check the platform. Each calls
  `requestUrl`, which makes the WebTorrent client and adds the torrent before
  the stub bridge rejects, and nothing removes a torrent added that way. This
  is read from `lib/webtorrent/client.ts`; it hasn't been watched in a
  browser.
- **Storage.** The DID and last handle are in `localStorage`. MMKV's web
  build is also `localStorage`, so the AppView choice and the watch history
  are there too. The OAuth client keeps its tokens in IndexedDB.
- **Sign-in** runs the OAuth package's browser client, in a popup. It hasn't
  been verified ([auth-signup](auth-signup.md#implementation-status)).

## Testing

The app has three kinds of test: Jest unit tests, a Detox end-to-end suite
that drives the built app on a simulator or emulator, and a measurement of
playback on real phones that is run by hand.

### Unit tests

Jest unit tests cover six parts of the app:

| Test file | Covers |
|---|---|
| `stores/auth.test.ts` | The auth store |
| `stores/appview.test.ts` | The AppView store |
| `lib/watchHistory.test.ts` | The watch history |
| `lib/playbackTrace.test.ts` | The playback record |
| `lib/perfBuild.test.ts` | The perf build's feed |
| `lib/webtorrent/bridge.native.test.ts` | The bridge's read-ahead |

In them MMKV is replaced by `__mocks__/react-native-mmkv.ts`.

`npm test` from `tortok/` runs them. It runs every `*.test.ts(x)` outside
`e2e/` (`jest.config.js`). CI runs them with the app's typecheck
(`.github/workflows/ci.yml`, job `client`).

### End-to-end tests

`tortok/e2e/` holds the Detox suite: `auth`, `feed`, `navigation`, `profile`
and `session`. It runs on the iOS simulator and the Android emulator against
release builds ([Decision 0021](decisions/0021-e2e-on-hosted-runners.md)).
[Infrastructure](infrastructure.md#local-stacks) draws the stack it runs
against.

The suite covers:

- sign-in and its errors: an empty handle, a wrong password;
- the feed loading the five test clips;
- playback reaching `playing`, pause and resume on tap, and swiping to the
  next clip and back;
- reaching the bridged post, which is badged and plays over HLS, then leaving
  it and coming back;
- the three tabs;
- the profile's handle and DID;
- the AppView setting: its default, a refused address, a switch and a reset;
- session persistence across a relaunch, and sign-out.

#### The stack

`scripts/e2e-up.sh` starts what the app talks to, on the host, and
`scripts/e2e-down.sh` stops it. Starting it takes three steps:

1. It starts a throwaway PLC and PDS with a test account
   (`test-network/start.mjs`), the tracker, and the content server. The PLC
   is the directory that atproto accounts' DIDs are looked up in.
2. It publishes the five test clips as `app.tortok.video.post` records to the
   test PDS (`scripts/seed-fixtures.mjs`, with local webseeds and tracker).
3. It starts the backend on its own `tortok_e2e` database, whose ingest
   indexes the records by backfilling the test account.

The test handle can't verify, so the feed shows its profile's display name.

The script also inserts one qualified bridged Bluesky post, oldest so it's
last. The content server serves that post's playlist and thumbnail from
`test-content/hls/` (built by `make-hls-fixture.sh`) in place of Bluesky's
video service, through the backend's `BRIDGE_VIDEO_BASE`.

On Android the tests reverse the stack's ports to the emulator.

#### Test sign-in

e2e builds are bundled with `EXPO_PUBLIC_E2E=1`, which adds a test sign-in
form to the login screen (`lib/atproto/devSignIn.ts`): an app password
against the test PDS. User builds never set the flag, and the real OAuth flow
isn't driven by the suite.

#### Test hooks

The screens carry these hooks for the tests to find:

| Where | Hooks |
|---|---|
| The active feed item | `activeVideoState` (its display state as an accessibility label), `activeVideoAuthor`, `activeVideoCaption` and, on a bridged post, `activeVideoBlueskyBadge` |
| The feed list | `videoFeed` |
| The tabs | `homeTab`, `recordTab` and `profileTab` |
| The login screen | `handleTextField`, `signInButton`, `errorMessage` and the test form's `devServiceField`, `devHandleField` and `devPasswordField` |
| Profile | `username`, `did`, `logoutButton`, `profileScroll`, `appViewUrlField`, `appViewSaveButton`, `appViewError` and `appViewResetButton` |

The tests run with Detox's synchronization off (`e2e/helpers.ts`).

#### Running it

From `tortok/`, run `npm run e2e:build:ios` then `npm run e2e:test:ios`, or
the `android` pair. Both come after `npx expo prebuild` and need the stack
up.

CI runs both platforms on every pull request that changes code
(`.github/workflows/e2e.yml`). It slims the iOS simulator first with
`simslim` to fit the runner's 7 GB.

Running the stack locally needs:

- `npm ci` in the repo root, `backend/`, `test-content/` and `test-network/`;
- a Postgres server at `E2E_PG_URL` (default `postgresql://localhost:5432`);
- `psql`, `jq` and `curl`.

`.detoxrc.js` reads `DETOX_IOS_DEVICE`, `DETOX_IOS_UDID`, `DETOX_AVD` and
`E2E_ANDROID_ARCH`. The last defaults to `x86_64` and must be `arm64-v8a` for
an emulator on Apple silicon.

#### Lost taps, system dialogs and logs

On the hosted iOS simulator a tap sometimes never reaches the app, and the
app logs no state change. So `tapVideoUntil()` in `e2e/helpers.ts` resends
it, and CI logs say `tapping again` when it does.

On the hosted Android emulator a system dialog such as "Pixel Launcher isn't
responding" can be up before the tests start, and it fails every test by
covering the app. So the job first runs `scripts/e2e-android-dialogs.sh`,
which closes it and leaves a notice on the run naming it, or fails the step
if it won't close.

A release build's JS logs are in Detox's `device.log` artifact under
`com.facebook.react.log`, kept for failing tests only.

### Playback on real phones

Playback on real phones is measured by hand with a perf build, on phones
rented by the session.
[The spike](decisions/spikes/does-the-feed-start-quickly-and-play-smoothly-on-real-android-phones.md)
holds the method and the results.

#### The build

`npm run perf:apk`, from the repo root (`scripts/perf-apk.sh`), makes an
arm64 release APK bundled with `EXPO_PUBLIC_PERF=1` (`lib/perfBuild.ts`).
User builds never set the flag. `.github/workflows/perf-apk.yml` runs the
same script on demand and keeps the APK as an artifact.

The perf build differs from a user build in two ways:

- **It opens the feed signed out**, because nobody can sign in on a rented
  phone. Profile then reads "Not signed in".
- **Its feed is made for measuring.** It is the 30 newest posts with the
  posts named in `EXPO_PUBLIC_PERF_PINS` mixed in, one after every second
  post, each fetched by `GET /videos/:id`. A pin the AppView doesn't have
  fails the load.

The script pins production's five test clips, because the newest posts there
are all bridged. It reads production's AppView unless `PERF_APPVIEW` names
another.

The script sets four flags itself: `EXPO_PUBLIC_PERF`,
`EXPO_PUBLIC_PERF_PINS`, `EXPO_PUBLIC_API_URL` and `EXPO_PUBLIC_USE_P2P`. It
has to, since Expo also reads a developer's `tortok/.env.local` when it
bundles. It doesn't set `EXPO_PUBLIC_E2E`. It makes the bundle afresh from
its own Metro cache, since neither Gradle nor Metro treats those values as an
input.

#### The figures

`npm run playback:report -- <device log>...`, from the repo root
(`scripts/playback-report.mjs`), reads the `[playback]` records out of
`adb logcat` output or a rental's log download. For each log and playback
kind it prints:

- how many videos started;
- the median, 90th-percentile and longest start, where a start is the later
  of the poster giving way and the first frame;
- how many stalled, and what share of playing time the stalls took;
- the share of the time after starting in which the video's position didn't
  advance. This is a check on the stalls the player reports, and it also
  counts pauses;
- how many were given up on, meaning left unstarted after 5 seconds or more;
- errors;
- the longest hold-up.

`--each` lists every video. The report's tests
(`scripts/playback-report.test.mjs`) run in CI with the smoke check's.

#### What it can't show

Dropped video frames, which the player doesn't report, and peers on home
networks.

## Implementation status

- **Built:** Expo app on iOS, Android and web; atproto OAuth login with
  session restore and revocation; an in-app AppView URL setting; the snapping
  feed with the poster/player state machine; WebTorrent playback, prefetch
  and seeding policy on iOS and Android (Phase 2, see
  [p2p-torrent](p2p-torrent.md)); bridged Bluesky posts over HLS, with the
  next one warmed; the on-device watch history; the playback record and the
  perf build that measures it. Web plays from the webseed over HTTP only.
- **Built and unused:** the OAuth session. Nothing builds an agent from it or
  writes to the PDS, and an e2e build's test sign-in keeps no session at all,
  so Detox can't yet drive anything that needs one.
- **Not built: recording and upload.** The Record tab is a placeholder, out of
  scope for v1. When recording is built, it must take `CAMERA` and
  `RECORD_AUDIO` back out of `android.blockedPermissions` in `app.json`, and
  replace the iOS usage strings with ones that describe recording.
- **Not built, other:** publishing records to the PDS (Phase 3 Unit 3);
  comments, likes and sharing; feed pagination; view reporting; and web
  cookie auth (Phase 3 Unit 7). On web the DID sits in `localStorage` and the
  tokens in IndexedDB today. Finding an AppView through a service DID and PDS
  proxying isn't built either: the setting takes a URL (decision 4 in
  [`phase-3-atproto.md`](../plans/phase-3-atproto.md)).
- **Not built, web:** a Service Worker streamer, so the browser plays no
  torrent; and any build or test of the web app in CI ([Web](#web)).
- **Placeholder identity:** the bundle identifier and package are still
  `com.anonymous.tortok`.

## Decisions behind this

- [Decision 0004 — Client is Expo + React Native + TypeScript](decisions/0004-client-expo-react-native.md)
- [Decision 0007 — Signup UX and spam prevention](decisions/0007-signup-and-spam-prevention.md) and [Decision 0019 — v1 uses each user's existing PDS through atproto OAuth](decisions/0019-v1-uses-existing-pds-via-oauth.md) — login is atproto OAuth against the user's existing PDS.
- [Decision 0009 — Client seeding policy](decisions/0009-client-seeding-policy.md) — what the feed seeds back, via `useSeedPolicy`.
- [Decision 0010 — Bridge Bluesky video posts into the feed](decisions/0010-bluesky-video-bridge.md) — bridged posts play Bluesky's HLS playlist, with no P2P.
- [Decision 0016 — Testing strategy](decisions/0016-testing-strategy-where-each-kind-of-test-lives.md) — targeted client unit tests; Detox as the start of tier 1.
- [Decision 0017 — The AppView's Postgres is a rebuildable index](decisions/0017-appview-postgres-is-a-rebuildable-index.md) — the client must choose its AppView at runtime.
- [Decision 0021 — End-to-end tests run on GitHub-hosted runners](decisions/0021-e2e-on-hosted-runners.md) — Detox on both platforms in CI, against a throwaway stack with its own PDS.
- [Decision 0022 — Clients learn extra video sources from their AppView](decisions/0022-clients-learn-extra-video-sources-from-their-appview.md) — the feed item's `sources`, merged into each torrent.
