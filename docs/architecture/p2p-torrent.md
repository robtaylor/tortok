# P2P & torrent engine

What tortok's peer-to-peer video delivery does today: the torrent engine, the
content origin, the trackers and TURN server it signals through, the client-side
seeding policy, and how the whole thing is tested on devices. Present tense,
tracking the code; the *why* is in the [decisions behind this](#decisions-behind-this).

## Torrent engine

tortok uses **WebTorrent end to end** (Decision 0001) — the same WebRTC/BitTorrent
stack on the client and the origin, no libtorrent anywhere. The client wraps it
in a platform-split bridge. On native, `tortok/lib/webtorrent/bridge.native.ts`
serves torrents to the player over a local HTTP server. On web,
`bridge.web.ts` is a stub that rejects, because no Service Worker streamer is
built; `useP2PUrl.ts` plays the magnet's webseed URL directly, and the browser
does no P2P. `client.ts` holds the shared refcounted torrent manager and
`types.ts` the shared surface. Playback URLs are
resolved through `useP2PUrl.ts`, and `usePrefetch.ts` warms upcoming feed items.

The bridge listens on `127.0.0.1` at a port the system picks and serves
`/<infoHash>/<filePath>`, with byte ranges. It logs its port, one line for
each request and its answer, and one when the request ends: the bytes sent,
when the first byte went, the time spent writing, and the time in all. The
player reports a failed load as a status code alone, so
that log is the only record of what the bridge was asked.

Serving costs the JavaScript thread: every chunk is base64-encoded there and
handed to `react-native-tcp-socket`. On a Moto G22 a 2.9 MB clip takes about
3.3 s of that thread, some 0.9 MB a second. So the bridge writes 16 KB at
most at a time, whatever the torrent's piece size, and the next write only
once the socket has taken the last, which leaves the thread free in between.
Written as the stream delivered it, as it was at first, the same clip held
the thread for 3.2 s, and the app couldn't act on the player being ready
until it ended ([the playback spike](decisions/spikes/does-the-feed-start-quickly-and-play-smoothly-on-real-android-phones.md)).
Paced like this, that phone passes about 4 Mbit/s.
On Android the player caches what it fetched, so a clip is served once
([client](client.md#feed-and-player)).
Only the player fetches from it. Prefetch reads the torrent's file directly
(`readAhead`), because the app's own `fetch` of a loopback URL goes to a proxy
when the phone has one.

Android sends requests for loopback addresses to a proxy like any other, when
the network or a VPN sets one, and a proxy can't reach an address on the
phone. So `patches/expo-video+3.0.16.patch` gives `expo-video` an HTTP
client with no proxy for a source at `127.0.0.1` or `localhost`, and leaves
every other source to the system's proxy. Expo ships that module prebuilt,
and a patch to its Kotlin only takes effect when it is compiled, so
`package.json` lists it under `expo.autolinking.android.buildFromSource`.
Found on rented phones, whose traffic goes through the rental's proxy
([the playback spike](decisions/spikes/does-the-feed-start-quickly-and-play-smoothly-on-real-android-phones.md)).
iOS hasn't been checked.

Each torrent is added from its `.torrent` (fetched from the AppView's blob
route, Decision 0020) when it loads, else from its magnet, and with the
feed item's extra `sources` (Decision 0022): `client.add(torrent, { urlList,
announce })`, which WebTorrent 2.8.5 appends to the torrent's own webseeds
and trackers. The backend lists its own trackers there, so its clients find
each other even when a post's magnet names another deployment's tracker; it
lists no extra webseeds until mirrors exist.

On Hermes the WebRTC surface needs the polyfills in `polyfills.native.ts`,
notably a `self` shim and `AbortSignal.timeout`. Without them, BEP-19 webseed
fetches fall back to a slow WebRTC path. `metro.config.js` wires the matching module
resolution, and `polyfills.web.ts` is the lighter browser equivalent.

## Content origin and webseed

tortok runs no origin seeder. Each published torrent carries a BEP-19
**webseed** URL, so the client pulls pieces over HTTP when no peers are
available. The webseed origin is Cloudflare **R2** in production, served
through the bucket's custom domain `content.tortok.net` behind Cloudflare's
cache (Decision 0008's R2-origin layer). `scripts/upload-test-clips.mjs` puts
the test clips there, and `scripts/seed-fixtures.mjs` publishes records whose
magnets name them; both build torrents with `scripts/lib/test-clips.mjs` and
take the origin from `CONTENT_ORIGIN_URL`. In local development and the e2e
stack the origin is the content server (`test-content/seeder.mjs` on
`http://localhost:8090`), which also seeds `test-content/clips/*.mp4` over
WebTorrent. The bucket's `r2.dev` URL is not used; the
reasons for the custom domain are in
[`cross-deployment-transport.md`](open-problems/cross-deployment-transport.md).
The origin URL is baked into every magnet and `.torrent` file, so the content
hostname is effectively permanent. A webseed on R2 is sufficient on its own: with no
seeder, tracker or DHT, a client downloads complete, verified content from R2
([webseed-only spike](decisions/spikes/webseed-only-origin.md)). For a directory
(multi-file) torrent the webseed URL is the *parent* of the torrent directory,
because WebTorrent appends `<name>/<file>`; for a single-file torrent it is the
file's URL.

A seeded **file** is never renamed with `seed()`'s `name:` option: the default
fs-chunk-store resolves pieces by torrent name, so a name that differs from the
file's basename makes every piece read fail with ENOENT. The spike seeder seeds
files by path alone for this reason.

## Trackers and TURN

tortok runs its **own WebSocket tracker** (`tracker/server.js`, deployed on
Fly.io via `tracker/fly.toml`) and announces to no public tracker (Decision
0008's L3; the [Phase 2 spike](decisions/spikes/phase-2-p2p-offload.md) records
why). It also runs its **own TURN server** (`coturn/`, a coturn image on Fly.io)
for WebRTC ICE when peers are behind NAT. Device-testing tier 3 is planned to
use the same TURN server.

## Client seeding policy

The client seeds back the content it has recently watched, bounded by
Decision 0009's policy and implemented in `tortok/lib/webtorrent/seedPolicy.ts`
on top of `client.ts`'s refcount holds. The starting numbers: on mobile, at most
5 held torrents, a 150 MB byte budget, and a 30-minute TTL; on desktop/web the
seed count is unbounded and the budget is 500 MB. Eviction runs on a 60-second
interval. Seeding is **battery- and network-gated** by
`deviceConditions.native.ts`, which uses `expo-battery` and `expo-network`: a
phone below 30% battery or off Wi-Fi doesn't seed, and the network is polled
every 30 seconds. `useSeedPolicy.ts` also stops seeding when the app leaves the
foreground (`AppState`). These numbers are starting guesses pending the
offload validation (see the [Phase 2 spike](decisions/spikes/phase-2-p2p-offload.md)).

## Device testing

No device-testing rig exists yet. The plan is three tiers (Decision 0014): tier
1 self-hosted emulators as the CI gate, tier 2 a single real device for playback
tuning, and tier 3 real-device P2P on LambdaTest/TestMu (Decision 0015). Tier 1
is the primary regression gate (Decision 0016). The only device tests today are
the Detox suite, run in CI on hosted simulators and emulators, described in [client](client.md#testing).

## Implementation status

- **Built:** WebTorrent client bridge on native (web plays the webseed over
  HTTP; the web bridge is a stub), refcounted torrent manager,
  Hermes polyfills, client seeding policy with battery/network gating, R2
  webseeds, the own tracker, and the coturn TURN server. Two-simulator P2P offload measured at 89–91% in the Phase 2 spike.
- **Pending:** No seeder runs in production: the `tortok-seeder` Fly app was
  destroyed on 2026-11-04 after the webseed-only spike, and Phase 3 Unit 2.5C
  removed the backend's in-process one. Whether tortok runs an always-on peer
  at all is part of the transport open problem.
  None of the three device-testing tiers is stood up yet; they begin once
  Phase 3 work clears, tiers 1 and 2 before the tier-3 rig (Decision 0014).
- **Open:** where bytes come from once several deployments serve the same
  posts (mirrors or seeders), the content key layout and piece size; see
  [`open-problems/cross-deployment-transport.md`](open-problems/cross-deployment-transport.md).
  How clients learn extra sources is settled (Decision 0022).
- **Unvalidated on real devices:** the 89–91% offload was two simulators on
  one machine. Whether phones seed reliably over WebRTC behind real NAT, the
  real offload ratio, and the battery cost of Decision 0009's starting numbers
  are all measured by the real-device tiers, which haven't run. The only
  battery figures are pre-tortok operator reports for libtorrent clients:
  15–25% per seeding hour uncontrolled, 5–8% gated on battery above 50%, and
  2–3% seeding only the playing video. If the scroll-back window costs more
  than about 5% an hour, Decision 0009 itself names the fallback: seed only
  the playing video, in a superseding record.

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
