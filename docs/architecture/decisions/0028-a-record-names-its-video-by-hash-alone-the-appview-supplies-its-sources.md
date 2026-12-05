# Decision 0028 — A record names its video by hash alone; the AppView supplies its sources

**Status:** Accepted (2026-12-05). Revises Decision 0018's item 1, by storing each video under its info hash, and Decision 0020's record shape, by taking every host out of the magnet and the `.torrent`.

**Current architecture:** [P2P & torrent engine](../p2p-torrent.md#content-origin-and-webseed).

**TL;DR.** In the context of publishing real video records in Phase 3 Unit 3, facing a record that would fix one webseed host and one tracker for good, we chose to name the video only by its hash, store files under that hash, and have the AppView supply every source at run time, to leave nothing in a record that a country or company could take control of, accepting that a client must ask an AppView where to fetch a video.

## Context

What the code does today: the five test records' magnets name one tracker, `wss://tortok-tracker.fly.dev`, and one webseed, a URL under `content.tortok.net/test-content/`. Their `.torrent` blobs name the same two. The AppView adds its own trackers to every feed item and no webseeds (Decision 0022).

A record is signed by its author and can't be changed without them. Whatever host it names stays named for as long as the post exists. [`control-resistance.md`](../open-problems/control-resistance.md) found the consequence: when no viewer holds a video, which is most of the time, the webseed is its only source. So whoever controls or can block `content.tortok.net` can stop every video published that way, and nothing short of every author re-publishing can route around it.

Integrity doesn't depend on the host. Every piece is checked against the hash in the `.torrent`, and the `.torrent` is a blob on the author's PDS, named by its CID in the record. A host can withhold a video but can't alter it.

Two parts of the plumbing already existed:

- Decision 0022 had the AppView list extra trackers and webseeds for each feed item, and the app add them to the torrent.
- The record validator accepted a magnet with nothing but its info hash.

[`cross-deployment-transport.md`](../open-problems/cross-deployment-transport.md) already said the content key layout must be settled before Unit 3, so that a mirror can copy the origin path for path. It named a path keyed by info hash as the leading candidate.

## Decision

1. **A record names no host.** The magnet in `magnetUri` carries only the info hash, and a display name if the publisher wants one: no tracker (`tr=`) and no webseed (`ws=`). The `.torrent` blob carries no announce list and no webseed list. The Lexicon's schema doesn't change; its description of `magnetUri` does.
2. **The AppView supplies every source.** For each feed item it lists the trackers and webseeds to use, through Decision 0022's `sources`. Today's AppView lists its own tracker and a webseed on its own content origin.
3. **A video is stored under its info hash.** On the content origin, and on any mirror, a video's file is at `/v/<infohash>`, the hex info hash in lowercase. The AppView builds a webseed as `<origin>/v/<infohash>`. A mirror that copies the origin's paths serves every video, and an AppView can list several origins for one video.
4. **New uploads use 256 KiB pieces.** Each `.torrent` states its own piece size, so this sets a default for uploads, not a rule for records. It is a starting value, chosen against the 16 KiB that create-torrent picks for a 3 MB clip, about 180 webseed requests a clip. It hasn't been measured.
5. **The five test records are published again** in the new form, under the new layout, before Unit 3 publishes any real record.

## Alternatives considered

- **Keep one webseed in the record, as a hint** — rejected because it is the permanent dependency this decision removes. A hint that every client follows is the source in practice.
- **Several webseeds in the record** — rejected because they are still permanent, and someone would have to commit to running each of them for the life of every post at the moment it was published.
- **The video as a blob on the author's PDS** — not chosen as the default. It is the most author-controlled option, since the video would move with the author's account. But PDSes limit a blob's size, aren't built to serve a video to many viewers, and haven't been shown to answer byte ranges. It stays a candidate for an extra source, after a spike.
- **Decide later** — rejected because the first real record fixes its form for good, and Unit 3 publishes it.

## Consequences

- No record names a domain, so no host or country is in a position to stop every copy of a video by acting on one name. Blocking or seizing an origin becomes a gap an AppView fills by listing another.
- A client that reads a TorTok record directly, without an AppView, finds no source in it. It has to ask an AppView or know a host. That is the trade this decision makes.
- The AppView TorTok runs becomes the default source of sources. That is no worse than today, and any AppView can list its own mirrors.
- The AppView has to return webseeds, built from its content origin's address. Today it returns none.
- The smoke check reads webseeds from the `.torrent`. It has to read them from the feed item's sources instead.
- The test clips move to `/v/<infohash>` on the content origin, and their records and `.torrent` blobs are published again.
- A post's info hash is now the only name its video has, so the content origin is keyed by something an AppView can derive from any record, and a mirror can be checked file by file.

## Walk-back options

- **If 256 KiB pieces measure badly**, on webseed speed or on how quickly peers share a new video: change the default for new uploads. Existing records keep theirs.
- **If clients outside TorTok need a source in the record**, add one as an optional field alongside the hash, with an expiry or under the author's own domain, in a revising record.
- **If PDS-hosted video proves workable**, add the author's PDS as a source the AppView lists, without changing the record.

## Links

- [`control-resistance.md`](../open-problems/control-resistance.md) — the problem this answers for Unit 3.
- [`cross-deployment-transport.md`](../open-problems/cross-deployment-transport.md) — the key layout and piece size this sets.
- Decision 0018 — one MP4 per video on R2; this record keys that MP4 by hash.
- Decision 0020 — the `.torrent` as a PDS blob; this record takes the hosts out of it.
- Decision 0022 — the AppView's per-item sources, which this record makes the only sources.
