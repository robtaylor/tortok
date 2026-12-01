# Open problem: Where video bytes come from across deployments

**Status:** Partly resolved. The Phase 3 requirement (how clients learn extra sources) is met by Decision 0022: each AppView lists extra webseeds and trackers per feed item. Mirrors vs seeders, the content key layout and piece size remain open.
**Must resolve by:** Unit 3 of Phase 3 for the content key layout and piece size, because the first real records are published then and their magnets can't be changed afterwards. Phase 4 for choosing between seeders and mirrors.
**Blocks:** publishing real `app.tortok.video.post` records (Phase 3 Unit 3; the five test clips' records already carry production URLs and default 16 KB pieces); any third-party AppView serving TorTok video reliably.
**Related decision records:** Decision 0001 (WebTorrent end to end), Decision 0002 (AT Protocol), Decision 0008 (R2 origin and CDN), Decision 0010 (Bluesky bridge), Decision 0017 (the AppView's Postgres is a rebuildable index), Decision 0020 (torrent metadata as a PDS blob), Decision 0022 (clients learn extra sources from their AppView); also Decision 0009 (client seeding policy), Decision 0013 (moderation, for volunteer seeders), Decision 0018 (proposed: one MP4 per video, no origin seeder) and Decision 0027 (no TURN relay; it points here for posts with no usable webseed).
**Related open problems:** `own-pds.md`.

This page is about where a post's video comes from once more than one group runs TorTok's software. A post's signed record names where its video can be fetched, and whoever published the post chose those sources for good. How an app learns of extra sources is settled (Decision 0022); still open are who provides them, and the path layout and piece size of TorTok's own content, which the first real posts will fix for good.

## The problem

A TorTok post's video is reached through the magnet URI in its signed record. The magnet names a tracker, the server through which viewers' apps find each other, and a BEP-19 webseed, a copy of the file served over HTTP. Both were fixed by whoever published the post, and the record can't be edited without the author re-signing it.

That works while there is one deployment. Once anyone can run an AppView, the server that indexes posts and serves the feed (Decision 0017), the magnet causes four problems.

- The publishing deployment pays for its posts' bytes forever, including when users of another AppView watch them. R2 egress is free (Decision 0008), so the cost is storage and requests, but the dependency is permanent.
- If a deployment shuts down, every post it published loses its webseed. Anyone still holding the pieces can keep it alive, but phones hold a video for at most 30 minutes (Decision 0009).
- A deployment with its own tracker splits the swarm. Its peers can't find ours, and the DHT is off in our client.
- Durability is R2's durability. A video nobody is watching exists only in R2, so Decision 0010's "P2P-backed durability" pitch overstates what P2P provides. P2P cuts cost; R2 keeps content alive.

## The requirement Phase 3 must meet

Met by [Decision 0022](../decisions/0022-clients-learn-extra-video-sources-from-their-appview.md): the AppView supplies them per feed item.

**Clients learn extra sources at runtime.** The magnet's tracker and webseed are hints, not the only options. A client also asks for more sources for an infohash, either from its AppView or from published records. Piece hashes in the torrent verify every byte, so an extra source can't serve wrong data, only slow or missing data.

If Phase 3 ships a client that uses only the magnet's sources, each candidate below means changing the client, and every record published in the meantime stays tied to its original origin. With runtime sources from the start, every candidate becomes something added at deploy time.

## Candidate approaches

### 1. HTTP mirrors

A mirror is any HTTP host holding the same file. BEP-19 allows several webseeds, and a client given extra URLs fetches pieces from them in the same way. Mirrors need no WebRTC, no UDP and no long-running process.

Pros: cheapest by far; covers durability and independence from Cloudflare.
Cons: still needs the runtime-source mechanism; someone has to pay for each mirror's storage.

### 2. Seeders we run

An always-on WebTorrent peer, as the backend's `SeederService` and the `tortok-seeder` app were before both were removed. The one seeder left in the repo is the development content server, `test-content/seeder.mjs`.

Pros: a fast, always-present peer in every swarm.
Cons: phones and browsers only connect over WebRTC, so the seeder must be reachable over UDP. On Fly that means binding to `fly-global-services` and probably a dedicated IPv4, which has never been shown to work. It needs a spike first. With R2 egress free, a seeder rarely beats the webseed.

If TorTok runs seeders, it also has to choose what they hold. The Phase 0b seeder design (Decision 0008, L2) planned demand-pull caching only, with pre-warming as a later config change. PeerTube's three pre-warming strategies were the candidates: `most-views` (top N by views over 7 days), `trending` (accelerating view rate) and `recently-added` (the newest N posts). The starting guesses were N = 100 per strategy, a 100 GB LRU cap per seeder, and refreshes every 30 minutes (every 6 hours for `most-views`). The first two rank on view counts, so they're only as trustworthy as [`view-counting.md`](view-counting.md) makes them.

### 3. Seeders anyone can run

Volunteers or other deployments seed content they choose.

Pros: the only option that lets the network keep content alive without any single origin.
Cons: a volunteer re-hosting arbitrary video is exposed to whatever it contains. It needs labeler-driven drop lists (Decision 0013), clear opt-in scope and per-source offload accounting.

## Constraints that apply whichever approach wins

- **The content domain is permanent.** Production content is served from `content.tortok.net` (since 2026-11-08), the R2 bucket's custom domain behind Cloudflare's cache. It replaced the bucket's `r2.dev` URL, which Cloudflare rate-limits, doesn't cache, and describes as for development only. It is deliberately not on `tortok.app`, so that a blocklisting caused by uploaded content can't take down the app, API, OAuth or the Lexicon domain. All three TorTok domains auto-renew at Gandi. A lapsed content domain would break every old post, and whoever registered it next would control those URLs.
- **A key layout a mirror can copy path for path.** Keying real content by infohash, e.g. `/v/<infohash>/<file>`, is the leading candidate; the layout itself is still open (see the header). The test clips use `test-content/<name>.mp4`.
- **No retention or deletion policy exists.** R2 storage grows without limit, and deleting a post's record doesn't delete its R2 objects. See also the deferred "R2 reliability and backup strategy" item in [`README.md`](README.md).
- **Piece size is a webseed cost.** create-torrent's default gives 16 KB pieces for 3 MB clips, about 180 HTTP requests per clip, and request latency dominates webseed speed. Larger pieces cut that, but changing piece size changes the infohash, so it should be settled before real records are published.

## Spikes this needs

- WebRTC seeder on Fly (UDP, ICE) — only if candidate 2 is chosen.

## What would resolve it

A decision record that says which of mirrors and seeders TorTok runs at launch, and sets the content key layout and piece size for real uploads. How clients learn extra sources is already settled (Decision 0022). Decision 0018, if accepted, answers the first part for v1: no origin peer and no community seeder.
