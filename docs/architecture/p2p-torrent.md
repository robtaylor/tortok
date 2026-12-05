# P2P & torrent engine

This page covers how a TorTok video's bytes get from where they're stored to the player. A native post is delivered as a torrent: the video is cut into pieces, each with a hash to check it against, so the app can take pieces from other viewers and from a plain HTTP copy at the same time. Viewers pass on what they've just watched, which is the peer-to-peer (P2P) part, and the HTTP copy keeps a video playing when no other viewer has it.

*This page gives the design of video delivery: its parts, what each promises, and what the code can't tell you. For how a part works, read the source each section names. The reasons are in the [decisions](#decisions-behind-this) at the end, what isn't built yet is under [Implementation status](#implementation-status), and terms such as webseed and tracker are in the [glossary](../glossary.md).*

## In short

- **Only native posts use the torrent engine.** A post bridged from Bluesky plays over plain HTTP ([client](client.md#feed-and-player)).
- **On a phone the video is downloaded by WebTorrent**, a BitTorrent library, and served to the player by a small HTTP server on the phone ([Torrent engine](#torrent-engine)).
- **A record names its video by hash alone**, and the AppView supplies a webseed, an HTTP copy of the file, which is enough on its own ([Content origin and webseed](#content-origin-and-webseed)).
- **TorTok runs one tracker**, which introduces viewers of a video to each other, and no seeder or relay ([Trackers and TURN](#trackers-and-turn)).
- **A phone passes on only what it has just watched**, in the foreground, on Wi-Fi and with enough battery ([Client seeding policy](#client-seeding-policy)).
- **On web the browser plays the webseed over plain HTTP** ([On web](#on-web)).
- **A phone has no fallback when the engine fails**: the post stays on its poster ([Implementation status](#implementation-status)).
- **Peer delivery is measured only between simulators**, never between real phones ([Device testing](#device-testing)).

![How a native post's bytes reach the player: the feed item, the torrent manager, WebTorrent, the loopback bridge and the player, and the four places bytes come from](diagrams/playback-path.svg)

*A native post on iOS or Android, from the feed item to the player. Source: [`diagrams/playback-path.d2`](diagrams/playback-path.d2).*

## Torrent engine

TorTok uses **WebTorrent end to end** (Decision 0001): a BitTorrent library in JavaScript whose peers connect over WebRTC, the peer-to-peer connection built into browsers. The app's code is in `tortok/lib/webtorrent/`, and `client.ts` is the torrent manager. What it promises:

- **A torrent is added from its `.torrent` file**, its full description, fetched from the AppView's blob route (Decision 0020), and only if its info hash is the one in the signed record. When that doesn't load or doesn't match, the manager uses the magnet link, a short link that names the torrent by that hash.
- **Every source comes from the AppView**: its trackers and webseeds for the feed item (Decisions 0022 and 0028). Pieces come from the webseeds and from other viewers at the same time.
- **The player's URL waits for the torrent's first bytes**, up to a time limit. Without that wait the bridge would serve an empty stream.
- **A torrent stays for as long as something holds it**: the active item, prefetch for the items either side of it, or the seeding policy. It is removed, with its pieces, soon after its last hold goes.
- **Pieces are kept in memory**, and nothing survives a launch.
- **A torrent is downloaded whole once it is added.** Prefetch's read decides which pieces come first; it doesn't limit what is downloaded.

### The bridge

A video player loads URLs, not torrents. So on iOS and Android the app runs a small HTTP server on `127.0.0.1`, the loopback address that only the phone itself can reach, at a port the system picks, and gives the player a URL on it. The code calls it the bridge (`bridge.native.ts`). It is a different thing from the Bluesky bridge.

- **Serving costs the JavaScript thread**, the one thread the app's own code runs on. So the bridge writes a little at a time and waits for the socket to take each write ([the playback spike](decisions/spikes/does-the-feed-start-quickly-and-play-smoothly-on-real-android-phones.md)).
- **Android sends requests for loopback addresses to a proxy**, when the network or a VPN sets one, and a proxy can't reach an address on the phone. So the `expo-video` patch in `tortok/patches/` has the player skip the proxy for a source on the phone, and prefetch reads the torrent's file directly, with no request. The patch takes effect only because `tortok/package.json` has that module built from source. iOS hasn't been checked.

### Polyfills on Hermes

Hermes, the JavaScript engine the app runs on, lacks built-ins a browser has, and `polyfills.native.ts` stands in for them. Without its `self` shim and `AbortSignal.timeout`, webseed fetches fall back to a slow WebRTC path.

### On web

On web the engine isn't in the playback path: `useP2PUrl.ts` returns the magnet's first webseed, else the AppView's first extra one. No Service Worker streamer is built.

## Content origin and webseed

The content origin is the HTTP copy of every video, at `/v/<infohash>`. A record names no host: the AppView lists that address on each of its origins as a **webseed** for the feed item, so the client pulls pieces over HTTP when no peers are available ([Decision 0028](decisions/0028-a-record-names-its-video-by-hash-alone-the-appview-supplies-its-sources.md)). A mirror that copies the origin's paths can be listed beside it. That is sufficient on its own: with no seeder and no tracker, a client downloads complete, verified content ([webseed-only spike](decisions/spikes/webseed-only-origin.md)). TorTok runs no origin seeder, meaning no always-on peer of its own.

In production the origin is Cloudflare **R2**, an object store, served through the bucket's custom domain `content.tortok.net` behind Cloudflare's cache (Decision 0008).

- **It answers byte ranges**, and allows `GET` from any web origin with the range headers exposed (checked 2026-11-28).
- **The hostname is the AppView's choice**, not the record's, so it can change without any record changing.

Locally `test-content/seeder.mjs` stands in for the origin ([infrastructure](infrastructure.md#local-stacks)).

Two rules decide whether a webseed works for a torrent:

- **A single-file torrent's webseed is the file's URL.** A directory torrent's is the *parent* of the torrent directory, because WebTorrent appends `<name>/<file>`.
- **A torrent built for a file never sets the `name:` option.** The default fs-chunk-store resolves pieces by torrent name, so a name that differs from the file's basename makes every piece read fail (`buildClipTorrent()` in `scripts/lib/test-clips.mjs`).

## Trackers and TURN

A tracker is a server that the viewers of a torrent report to, so that it can introduce them to each other. TorTok runs its own (`tracker/server.js`, the layer Decision 0008 calls L3), and TorTok's torrents announce to no public tracker. The [Phase 2 spike](decisions/spikes/phase-2-p2p-offload.md) records why.

- **It is the Fly app `tortok-tracker`**, reached as `wss://tortok-tracker.fly.dev` and deployed by hand ([infrastructure](infrastructure.md)). It accepts announces for any torrent.
- **No test exercises `tracker/server.js`.** The local stacks run a different file, `test-content/tracker.mjs`.
- **The rule against public trackers is about TorTok's own torrents.** The client announces to every tracker a record names, and fetches from any webseed it names.

### Getting through NAT

- **NAT traversal uses other people's STUN servers.** A STUN server tells a device behind a NAT, a router that shares one public address among many devices, how it looks from outside. The app makes its WebTorrent client with no options, so WebRTC gets the peer library's defaults: Google's and Twilio's public STUN, and no TURN (`@thaunknown/simple-peer`). TorTok has no account or agreement with either. The app is to name its own ([Decision 0027](decisions/0027-tortok-runs-no-turn-relay.md), item 3), and doesn't yet.
- **TorTok runs no TURN relay**, the server that carries the traffic of two devices that can't connect directly ([Decision 0027](decisions/0027-tortok-runs-no-turn-relay.md)). Two such phones exchange no pieces, and each plays from the webseed.

## Client seeding policy

Seeding is uploading pieces of a video to other viewers. The client seeds back what it has recently watched, by keeping a hold on each torrent after the viewer has moved on (`seedPolicy.ts`, `useSeedPolicy.ts`). Decision 0009's policy bounds it: a phone holds a few torrents, each for a limited time and within a byte budget, and seeds only in the foreground, on Wi-Fi and with enough battery. The numbers are in the code, and are starting guesses.

Where the code falls short of the policy, each read from the code and none measured:

- **The Wi-Fi and battery gate is lost after a trip to the background.** Leaving the foreground clears the policy's paused flag, and coming back doesn't ask the conditions again. A phone that stays on mobile data or low on battery then holds a torrent for every video watched from its first return.
- **The budget counts an estimate, not bytes**: a video's duration times a fixed bitrate. A 2.9 MB test clip counts as 40 MiB.
- **No test covers `seedPolicy.ts`.**

## Device testing

Decision 0014 sets three tiers of testing on devices, and Decisions 0015, 0016 and 0021 revise where and how they run. Where each stands:

- **Tier 1, the regression gate on emulators: part built.** The Detox suite runs on every pull request that changes code ([client](client.md#testing)), but no test has two emulators peer, and none asserts anything about peers.
- **Tier 2, playback on one real device: answered once, by hand**, on rented Android phones ([the playback spike](decisions/spikes/does-the-feed-start-quickly-and-play-smoothly-on-real-android-phones.md)). Nothing runs it again, and iOS wasn't measured.
- **Tier 3, P2P between real devices on LambdaTest/TestMu (Decision 0015): not set up.**

## Implementation status

**Implemented:** WebTorrent playback through the bridge, prefetch and the seeding policy on iOS and Android (`tortok/lib/webtorrent/`), webseeds on R2, and TorTok's own tracker (`tracker/`).

**Deferred:**

| Part | Gap | Tracking |
|---|---|---|
| Fallback on native | When the engine is off (`EXPO_PUBLIC_USE_P2P=0`), fails to start, or can't add a torrent, a native post stays on its poster. Nothing plays the webseed directly on iOS or Android. | None yet |
| The app's own STUN servers | Decided and not built ([Trackers and TURN](#trackers-and-turn)). | [Decision 0027](decisions/0027-tortok-runs-no-turn-relay.md), item 3 |
| Decision 0008's layers L1, L2 and L4 | Decided and not in effect. L1 stores each video as HLS, a playlist of short segments; the origin holds one MP4 for each. L2's seeder ran, and was destroyed after the webseed-only spike. L4's seeder image for others to run was never written. | [Decision 0018](decisions/0018-content-origin-mp4-webseeds.md) (proposed) would record all three |
| Sources across deployments | Open: mirrors or seeders, and with that whether TorTok runs an always-on peer at all; the content key layout; and piece size. | [`cross-deployment-transport.md`](open-problems/cross-deployment-transport.md) |
| Seeding policy | The shortfalls under [Client seeding policy](#client-seeding-policy). | [Phase 3 plan](../plans/phase-3-atproto.md#not-in-any-unit), for the gate |
| Torrents on web | Prefetch and the seeding policy add torrents on web, where nothing plays or removes them, so the web seeding rules govern nothing. | [client](client.md#web) |
| Device testing | Only tier 1's Detox half runs ([Device testing](#device-testing)). The one measurement, 89–91% of bytes from peers, was two simulators on one machine ([Phase 2 spike](decisions/spikes/phase-2-p2p-offload.md)). Whether phones seed reliably behind real NAT, and what share peers deliver there, hasn't been measured. | Decisions 0014 and 0015 |
| Battery cost of seeding | Not measured. The only figures are pre-tortok operator reports for libtorrent clients: 15–25% per seeding hour uncontrolled, 5–8% gated on battery above 50%, and 2–3% seeding only the playing video. | [Decision 0009](decisions/0009-client-seeding-policy.md) names the fallback |

## Decisions behind this

- [Decision 0001](decisions/0001-webtorrent-end-to-end.md) — torrent engine is WebTorrent, end to end.
- [Decision 0008](decisions/0008-seeder-storage-cdn.md) — seeder, storage, and CDN infrastructure (R2 origin, four layers).
- [Decision 0009](decisions/0009-client-seeding-policy.md) — Phase 2 client seeding scope and policy.
- [Decision 0018](decisions/0018-content-origin-mp4-webseeds.md) _(proposed)_ — one MP4 per video on R2 as the webseed; no origin seeder.
- [Decision 0028](decisions/0028-a-record-names-its-video-by-hash-alone-the-appview-supplies-its-sources.md) — a record names its video by hash alone, files are stored under that hash, and the AppView supplies every source.
- [Decision 0020](decisions/0020-torrent-metadata-as-pds-blob.md) — posts carry their `.torrent` as a PDS blob, so they start with no peer.
- [Decision 0022](decisions/0022-clients-learn-extra-video-sources-from-their-appview.md) — each feed item lists extra webseeds and trackers from the AppView, merged into WebTorrent.
- [Decision 0014](decisions/0014-device-testing-strategy.md) — device testing strategy (three tiers).
- [Decision 0015](decisions/0015-tier3-p2p-testing-lambdatest.md) — tier-3 real-device P2P testing on LambdaTest/TestMu.
- [Decision 0016](decisions/0016-testing-strategy-where-each-kind-of-test-lives.md) — testing strategy: tier 1 as the primary regression gate, integration tests for new backend code, no legacy-backend backfill.
- [Decision 0021](decisions/0021-e2e-on-hosted-runners.md) — tier 1's Detox suite runs on GitHub-hosted simulators and emulators, not self-hosted ones.
- [Decision 0027](decisions/0027-tortok-runs-no-turn-relay.md) — no TURN relay; Cloudflare's if one is needed; the app names its own STUN servers.
