# P2P & torrent engine

This page covers how a tortok video's bytes get from where they're stored to
the player. A native post is delivered as a torrent: the video is cut into
pieces, each with a hash to check it against, so the app can take pieces from
other viewers and from a plain HTTP copy at the same time. Viewers pass on
what they've just watched, which is the peer-to-peer (P2P) part, and the HTTP
copy keeps a video playing when no other viewer has it.

*This page describes the code as it is today. The reasons are in the [decisions](#decisions-behind-this) at the end, what isn't built yet is under [Implementation status](#implementation-status), and terms such as webseed and tracker are in the [glossary](../glossary.md).*

## In short

- **Only native posts use the torrent engine.** A post bridged from Bluesky
  plays Bluesky's HLS playlist over plain HTTP, with no P2P. HLS is a format
  that serves a video as a playlist of short HTTP downloads
  ([client](client.md#feed-and-player)).
- **On a phone, the app downloads a native post with WebTorrent**, a
  BitTorrent library whose peers connect over WebRTC. The player never sees a
  torrent: the app serves the video to it from a small HTTP server on the
  phone itself ([Torrent engine](#torrent-engine)).
- **Every torrent has an HTTP copy to fall back on.** Each published torrent
  names a webseed, an HTTP address that serves the same file. tortok's is on
  Cloudflare R2, and it is enough on its own: a video with no other viewers
  still downloads in full
  ([Content origin and webseed](#content-origin-and-webseed)).
- **tortok runs one tracker**, the server that introduces viewers of the same
  video to each other. It runs no seeder and no relay, so two viewers who
  can't connect directly each play from the webseed
  ([Trackers and TURN](#trackers-and-turn)).
- **A phone passes on only what it has just watched.** It seeds, meaning it
  uploads pieces to other viewers, what it watched in the last 30 minutes,
  and only in the foreground, on Wi-Fi and with at least 30% battery. That is
  the policy; the section lists where the code falls short of it
  ([Client seeding policy](#client-seeding-policy)).
- **On web the engine isn't in the playback path.** The browser plays the
  webseed over plain HTTP ([On web](#on-web)).
- **A phone has no fallback when the engine fails.** When the engine can't
  start or can't add a torrent, the post stays on its poster. Nothing plays
  the webseed directly on iOS or Android
  ([Implementation status](#implementation-status)).
- **Peer delivery is measured only between simulators.** Peers delivered
  89–91% of the bytes between two simulators on one machine. That share is
  called the offload. Nothing has measured it between real phones
  ([Device testing](#device-testing)).

![How a native post's bytes reach the player: the feed item, the torrent manager, WebTorrent, the loopback bridge and the player, and the four places bytes come from](diagrams/playback-path.svg)

*A native post on iOS or Android, from the feed item to the player. Source:
[`diagrams/playback-path.d2`](diagrams/playback-path.d2).*

## Torrent engine

tortok uses **WebTorrent end to end** (Decision 0001). WebTorrent is a
BitTorrent library written in JavaScript whose peers connect to each other
over WebRTC, the peer-to-peer connection built into browsers. The app runs
it, and so does the content server of the local stacks. Production's origin
is plain HTTP, with no torrent client behind it. libtorrent, the common
native BitTorrent library, is used nowhere.

Three terms come up throughout this page:

- A **magnet link** is a short text link that names a torrent by its **info
  hash**, the fingerprint of the torrent's contents. It can also list
  trackers and webseeds.
- A **`.torrent` file** is the torrent's full description, including the
  hash of every piece.
- A **peer** is another device that has the same torrent open.

### Where the code is

The client's code is in `tortok/lib/webtorrent/`:

- `client.ts` is the torrent manager: one WebTorrent client for the app, made
  on first use, and one entry for each magnet with a count of who holds it.
- `bridge.native.ts` serves torrents to the player over a local HTTP server.
  `bridge.web.ts` is a stub that rejects, because no Service Worker streamer
  is built.
- `useP2PUrl.ts` turns a native post's playback into a URL for the active
  item. The feed reaches it through `lib/usePlaybackUrl.ts`, which sends
  bridged posts to their HLS URL instead.
- `usePrefetch.ts` holds the torrents of the items directly before and after
  the active one and reads their first 512 KB.
- `seedPolicy.ts` and `useSeedPolicy.ts` hold recently watched torrents
  ([Client seeding policy](#client-seeding-policy)).
- `types.ts` holds the types the other files share.

### Adding a torrent

`requestUrl()` in `client.ts` adds a torrent to the engine and returns the
URL the player loads.

It adds each torrent from its `.torrent` file when that loads, and from its
magnet when it doesn't. The `.torrent` is fetched from the AppView's blob
route (Decision 0020).

It also passes on the feed item's extra `sources` (Decision 0022):
`client.add(torrent, { store, urlList, announce })`. WebTorrent 2.8.5 appends
them to the torrent's own webseeds and trackers. The backend lists its own
trackers there, so its clients find each other even when a post's magnet
names another deployment's tracker. It lists no extra webseeds until mirrors
exist.

`requestUrl()` then waits for the torrent's first downloaded bytes, 15 s at
most, before it registers the torrent with the bridge and returns the URL.
Without that wait the bridge would serve an empty stream.

### Holds

A torrent stays in the engine for as long as something holds it. Each caller
of `requestUrl()` holds the torrent, and `release()` gives the hold back. A
torrent is removed, with its pieces, 5 s after its last hold goes. The delay
keeps a quick scroll back from adding it again.

When a download finishes, the log has one line with the share of bytes that
came from peers and from the webseed.

### Pieces are kept in memory

Nothing is written to disk, and nothing survives a launch. The store is
`memory-chunk-store`.

WebTorrent downloads a whole torrent once it is added. Prefetch's 512 KB read
decides which pieces come first; it doesn't limit what is downloaded.

### The bridge

A video player loads URLs, not torrents. So on iOS and Android the app runs a
small HTTP server on the phone and gives the player a URL on it. The code
calls this server the bridge. It is a different thing from the Bluesky
bridge, which brings Bluesky's posts into the feed.

The bridge listens on `127.0.0.1`, the loopback address that only the phone
itself can reach, at a port the system picks. It serves
`/<infoHash>/<filePath>`, with byte ranges, one request per connection. A
range it can't satisfy gets the whole file with status 200.

Only the player fetches from the bridge. Prefetch reads the torrent's file
directly (`readAhead`), because the app's own `fetch` of a loopback URL goes
to a proxy when the phone has one.

The bridge's log is the only record of what it was asked, because the player
reports a failed load as a status code alone. The bridge logs its port, one
line for each request and its answer, and one when the request ends: the
bytes sent, when the first byte went, the time spent writing, and the time in
all.

### Pacing the bridge's writes

Serving costs the JavaScript thread, the one thread the app's own code runs
on. Every chunk is base64-encoded there and handed to
`react-native-tcp-socket`. On a Moto G22 a 2.9 MB clip takes about 3.3 s of
that thread, some 0.9 MB a second.

So the bridge writes 16 KB at most at a time, whatever the torrent's piece
size, and makes the next write only once the socket has taken the last. That
leaves the thread free in between. Written as the stream delivers it, the
same clip holds the thread for 3.2 s, and the app can't act on the player
being ready until it ends
([the playback spike](decisions/spikes/does-the-feed-start-quickly-and-play-smoothly-on-real-android-phones.md)).
Paced like this, that phone passes about 4 Mbit/s.

On Android the player caches what it fetched, so a clip is served once
([client](client.md#feed-and-player)).

### Proxies on Android

Android sends requests for loopback addresses to a proxy like any other, when
the network or a VPN sets one, and a proxy can't reach an address on the
phone. So `patches/expo-video+3.0.16.patch` gives `expo-video` an HTTP client
with no proxy for a source at `127.0.0.1` or `localhost`, and leaves every
other source to the system's proxy.

Expo ships that module prebuilt, and a patch to its Kotlin only takes effect
when it is compiled, so `package.json` lists it under
`expo.autolinking.android.buildFromSource`. Rented phones, whose traffic goes
through the rental's proxy, need the patch
([the playback spike](decisions/spikes/does-the-feed-start-quickly-and-play-smoothly-on-real-android-phones.md)).
iOS hasn't been checked.

### Polyfills on Hermes

Hermes is the JavaScript engine the app runs on, on iOS and Android. On
Hermes the WebRTC surface needs the polyfills in `polyfills.native.ts`,
which stand in for built-ins a browser has and Hermes lacks. The notable
ones are a `self` shim and `AbortSignal.timeout`.

Without them, BEP-19 webseed fetches fall back to a slow WebRTC path. BEP-19
is the BitTorrent standard that defines webseeds. `metro.config.js` wires the
matching module resolution, and `polyfills.web.ts` is the lighter browser
equivalent.

### On web

On web the engine isn't in the playback path. `useP2PUrl.ts` skips it and
returns the magnet's first webseed, else the AppView's first extra one, so
playback is plain HTTP.

The engine isn't idle there, though. `usePrefetch` and `useSeedPolicy` call
`requestUrl()` on every platform, which makes the WebTorrent client and adds
the torrent before the stub bridge rejects, and nothing removes a torrent
added that way. This is read from the code and hasn't been watched in a
browser ([client](client.md#web)).

## Content origin and webseed

The content origin is the HTTP copy of every video. It is what a viewer falls
back on when no peer has a piece. Each published torrent carries a BEP-19
**webseed** URL, an HTTP address that serves the same file the torrent
describes, so the client pulls pieces over HTTP when no peers are available.

tortok runs no origin seeder, meaning no always-on peer of its own that holds
every video.

### The origin in production

In production the webseed origin is Cloudflare **R2**, an object store. It is
served through the bucket's custom domain `content.tortok.net` behind
Cloudflare's cache (Decision 0008's R2-origin layer). It answers byte ranges,
and allows `GET` from any web origin with the range headers exposed (checked
2026-11-28). The bucket's `r2.dev` URL is not used; the reasons for the
custom domain are in
[`cross-deployment-transport.md`](open-problems/cross-deployment-transport.md).

The origin URL is written into every magnet and `.torrent` file, so the
content hostname is effectively permanent.

A webseed on R2 is sufficient on its own. With no seeder, tracker or DHT, a
client downloads complete, verified content from R2
([webseed-only spike](decisions/spikes/webseed-only-origin.md)). DHT is
BitTorrent's way of finding peers without a tracker.

### What puts content there

Three scripts put content at an origin and name it. All take the origin from
`CONTENT_ORIGIN_URL` (default `https://content.tortok.net`) through
`scripts/lib/test-clips.mjs`:

- `scripts/upload-test-clips.mjs` puts the five test clips' MP4s in the
  bucket, under `test-content/`.
- `scripts/seed-fixtures.mjs` builds each clip's torrent and publishes the
  record whose magnet names the clip's URL as its webseed.
- `test-content/seeder.mjs`, the content server, does both jobs locally: it
  serves the clips on `http://localhost:8090` with byte ranges, and it joins
  the local tracker as a WebTorrent peer for all five.

The end-to-end stack publishes records whose webseed is the content server.
`scripts/dev-up.sh` starts the content server too, but publishes nothing, so
a local backend's feed doesn't point at it ([backend](backend.md#local-development)).

### Building a torrent that a webseed can serve

Two rules decide whether a webseed works for a torrent.

The webseed URL depends on the torrent's layout. For a directory (multi-file)
torrent the webseed URL is the *parent* of the torrent directory, because
WebTorrent appends `<name>/<file>`. For a single-file torrent it is the
file's URL.

A torrent built for a **file** never sets the `name:` option. The default
fs-chunk-store resolves pieces by torrent name, so a name that differs from
the file's basename makes every piece read fail with ENOENT, the "no such
file" error. `buildClipTorrent()` in `scripts/lib/test-clips.mjs` builds
every test torrent that way, and the content server adds each one with the
clips' directory as its path.

## Trackers and TURN

Two things help viewers of the same video find and reach each other: a
tracker, which tortok runs, and STUN servers, which it borrows. tortok runs
no relay for the viewers who still can't connect.

### The tracker

A tracker is a server that the viewers of a torrent report to, so that it can
introduce them to each other. It carries no video.

tortok runs its own (`tracker/server.js`, the tracker layer of Decision 0008,
which that record calls L3), and tortok's torrents announce to no public
tracker. The
[Phase 2 spike](decisions/spikes/phase-2-p2p-offload.md) records why.

It is the `bittorrent-tracker` server with WebSocket and HTTP on and UDP off.
Peers announce and exchange WebRTC offers over the WebSocket, and HTTP serves
`/announce` and `/stats`. It accepts any info hash.

Clients reach it as `wss://tortok-tracker.fly.dev`, which every test torrent
names and the AppView lists on every feed item (`TRACKER_URLS`).

### Where the tracker runs

It runs as the Fly app `tortok-tracker` in `lhr` (`tracker/fly.toml`), with:

- a 256 MB machine;
- HTTPS forced;
- a `/stats` check every 30 s;
- at most 1,200 connections a machine;
- machines that stop when idle, with one kept running.

Nothing in the repo deploys it; `fly deploy` from `tracker/` does.

Local development and the end-to-end stack run a different file,
`test-content/tracker.mjs`, on port 8000, so no test exercises
`tracker/server.js`.

### Trackers and webseeds that a record names

The rule against public trackers is about tortok's own torrents. The client
announces to every tracker a record's magnet or `.torrent` names, and fetches
from any webseed it names. Nothing in the app restricts either.

### Getting through NAT

Most phones sit behind a NAT, a router that shares one public address among
many devices, so two phones can't simply open a connection to each other. A
STUN server tells a device how it looks from outside, which is often enough
for two devices to connect directly. A TURN server is a relay that carries
the traffic when that fails.

**NAT traversal uses other people's STUN servers.** The app makes its
WebTorrent client with no options, so WebRTC gets the peer library's default
ICE servers, which is WebRTC's name for the STUN and TURN servers it is
given. The defaults are Google's and Twilio's public STUN, and no TURN
(`@thaunknown/simple-peer`). tortok has no account or agreement with either.
They are the library's choice, and an upgrade could change them.

The app is to name its own, with Cloudflare's in them
([Decision 0027](decisions/0027-tortok-runs-no-turn-relay.md), item 3), and
doesn't yet.

Two phones that both sit behind NATs STUN can't open have no relay to fall
back on: each plays from the webseed, and they exchange no pieces.

### No TURN relay

tortok runs no TURN relay
([Decision 0027](decisions/0027-tortok-runs-no-turn-relay.md)). A viewer who
can't reach a peer directly gets those pieces from the webseed, whose bytes
cost nothing to serve. If a relay is ever needed, the decision names
Cloudflare's.

## Client seeding policy

Seeding is uploading pieces of a video to other viewers. The client seeds
back the content it has recently watched, by keeping a hold on each torrent
after the viewer has moved on. Decision 0009's policy bounds it, and
`tortok/lib/webtorrent/seedPolicy.ts` implements it on top of `client.ts`'s
holds.

### The limits

The numbers in the code:

| Limit | iOS and Android | Elsewhere |
|---|---|---|
| Torrents held | at most 5 | unbounded |
| Budget | 150 MB | 500 MB |
| Time a torrent is held | 30 minutes | 30 minutes |

The code calls the 30-minute limit a TTL, a time to live. A hold that is past
a limit is given back when the next new video is watched, and by a check that
runs on a 60-second interval.

These numbers are starting guesses pending the offload validation (see the
[Phase 2 spike](decisions/spikes/phase-2-p2p-offload.md)).

### When a phone seeds

Whether a phone seeds depends on its battery and its network.
`deviceConditions.native.ts` decides, using `expo-battery` and
`expo-network`: a phone below 30% battery or off Wi-Fi doesn't seed, and the
network is polled every 30 seconds.

`useSeedPolicy.ts` also stops seeding when the app leaves the foreground
(`AppState`).

### Where the code falls short of the policy

Three things about how it behaves, each read from the code and none measured:

- **The budget counts an estimate, not bytes.** A video counts as its
  duration times 2 MiB a second. A 20-second test clip of 2.9 MB counts as 40
  MiB, so the fourth such clip passes 150 MB and a phone holds three of them,
  not five.
- **The gate is lost after a trip to the background.** Leaving the foreground
  clears the policy's paused flag, and coming back doesn't ask the conditions
  again; `deviceConditions` reports only a change. A phone that stays on
  mobile data or under 30% then holds a torrent for every video watched from
  its first return to the foreground. No test covers `seedPolicy.ts`.
- **The web numbers govern nothing.** On web a hold can't be taken or given
  back ([Torrent engine](#torrent-engine)). `deviceConditions.web.ts` has a
  rule of its own all the same: seed when charging or at 80% battery or more,
  with no network check.

## Device testing

Decision 0014 sets three tiers of testing on devices, and Decisions 0015,
0016 and 0021 revise where and how they run. Where each stands:

- **Tier 1, the regression gate on emulators: part built.** The Detox suite
  of end-to-end tests runs on a hosted iOS simulator and Android emulator on
  every pull request that changes code (Decision 0021;
  [client](client.md#testing)). What the tier is for isn't built: no test has
  two emulators peer, and nothing in `tortok/e2e/` asserts anything about
  peers or offload.
- **Tier 2, playback on one real device: answered once, by hand.** Feed
  playback was measured on rented Android phones with a perf build
  ([the playback spike](decisions/spikes/does-the-feed-start-quickly-and-play-smoothly-on-real-android-phones.md);
  [client](client.md#testing)). It isn't a standing setup: nothing runs it
  again, iOS wasn't measured, and the rental's app profiling wasn't used.
- **Tier 3, P2P between real devices on LambdaTest/TestMu (Decision 0015):
  not set up.**

## Implementation status

**Built:**

- The WebTorrent client and its bridge on iOS and Android. Web plays the
  webseed over HTTP, and the web bridge is a stub.
- The torrent manager, which counts the holds on each torrent.
- The Hermes polyfills.
- The client seeding policy, with battery and network gating.
- R2 webseeds.
- tortok's own tracker.
- One measurement: two-simulator P2P offload at 89–91%, in the Phase 2 spike.

**Decided and not built:**

- The app naming its own STUN servers (Decision 0027, item 3). It uses the
  peer library's defaults.
- The client's check of a `.torrent` against the record's `infoHash`
  (Decision 0020, item 2). The app adds whatever the blob route returns. The
  AppView has checked those bytes against the blob's CID, the hash that names
  the blob, so they are what the author's record points at. That they
  describe the video the record's `infoHash` names is not checked on the
  phone.

**Decided and not in effect:** three of Decision 0008's four layers.
[Decision 0018](decisions/0018-content-origin-mp4-webseeds.md) (proposed)
would record all three.

- **The stored format** (the record's L1). The decision stores each video as
  an HLS playlist and segments. The origin holds one MP4 for each video.
- **The seeder** (L2). It ran, and was destroyed on 2026-11-04, as below.
- **A seeder image for others to run** (L4). It was never written.

**Missing:**

- **No fallback on native.** When the engine is off
  (`EXPO_PUBLIC_USE_P2P=0`), fails to start, or can't add a torrent, a native
  post gets no playback URL and stays on its poster. Nothing plays the
  webseed directly on iOS or Android.
- **No seeder runs in production.** The `tortok-seeder` Fly app was destroyed
  on 2026-11-04 after the webseed-only spike, and Phase 3 Unit 2.5C removed
  the backend's in-process one. Whether tortok runs an always-on peer at all
  is part of the transport open problem.
- **Most of device testing.** Of the three device-testing tiers, only tier
  1's Detox half runs ([Device testing](#device-testing)).

**Open:** where bytes come from once several deployments serve the same posts
(mirrors or seeders), the content key layout and piece size; see
[`open-problems/cross-deployment-transport.md`](open-problems/cross-deployment-transport.md).
How clients learn extra sources is settled (Decision 0022).

**Unvalidated on real devices:**

- The 89–91% offload was two simulators on one machine.
- Whether phones seed reliably over WebRTC behind real NAT, the real offload
  ratio, and the battery cost of Decision 0009's starting numbers haven't
  been measured. The phone runs so far measured playback, not peers.
- The only battery figures are pre-tortok operator reports for libtorrent
  clients: 15–25% per seeding hour uncontrolled, 5–8% gated on battery above
  50%, and 2–3% seeding only the playing video.
- If the scroll-back window costs more than about 5% an hour, Decision 0009
  itself names the fallback: seed only the playing video, in a superseding
  record.

## Decisions behind this

- [Decision 0001](decisions/0001-webtorrent-end-to-end.md) — torrent engine is WebTorrent, end to end.
- [Decision 0008](decisions/0008-seeder-storage-cdn.md) — seeder, storage, and CDN infrastructure (R2 origin, four layers).
- [Decision 0009](decisions/0009-client-seeding-policy.md) — Phase 2 client seeding scope and policy.
- [Decision 0018](decisions/0018-content-origin-mp4-webseeds.md) _(proposed)_ — one MP4 per video on R2 as the webseed; no origin seeder.
- [Decision 0020](decisions/0020-torrent-metadata-as-pds-blob.md) — posts carry their `.torrent` as a PDS blob, so they start with no peer.
- [Decision 0022](decisions/0022-clients-learn-extra-video-sources-from-their-appview.md) — each feed item lists extra webseeds and trackers from the AppView, merged into WebTorrent.
- [Decision 0014](decisions/0014-device-testing-strategy.md) — device testing strategy (three tiers).
- [Decision 0015](decisions/0015-tier3-p2p-testing-lambdatest.md) — tier-3 real-device P2P testing on LambdaTest/TestMu.
- [Decision 0016](decisions/0016-testing-strategy-where-each-kind-of-test-lives.md) — testing strategy: tier 1 as the primary regression gate, integration tests for new backend code, no legacy-backend backfill.
- [Decision 0021](decisions/0021-e2e-on-hosted-runners.md) — tier 1's Detox suite runs on GitHub-hosted simulators and emulators, not self-hosted ones.
- [Decision 0027](decisions/0027-tortok-runs-no-turn-relay.md) — no TURN relay; Cloudflare's if one is needed; the app names its own STUN servers.
