# Glossary

tortok borrows its vocabulary from two places most people haven't met together: the AT Protocol, which holds accounts and posts, and BitTorrent, which moves the video. This page explains the terms the docs use, in the sense the docs use them. Each entry is short on purpose, and links to the page that has the detail where there is one.

## AT Protocol terms

- **AT Protocol (atproto)** is the open protocol behind Bluesky. An account's identity and data sit on a server the account holder picks, in a form any app can read. tortok is an app on that network, so a Bluesky account is already a tortok account.
- **PDS** (personal data server) is the server that holds one account's data and signs its owner in. Most people's is one Bluesky runs, such as `bsky.social`. tortok runs none.
- **DID** (decentralized identifier) is an account's permanent ID, for example `did:plc:teqobv6pqer5nw7roqrgi55v`. It stays the same when the account's name or PDS changes. A `did:plc` is registered in the PLC directory, and a `did:web` is a domain name.
- **PLC directory** is the public registry, at `plc.directory`, that says which PDS and keys a `did:plc` has today.
- **Handle** is an account's readable name, such as `alice.bsky.social`. It's a domain name that points at a DID, and its owner can change it.
- **Repository**, or repo, is the signed collection of one account's records, kept on its PDS.
- **Record** is one item in a repo: a post, a like, a profile. A video posted to tortok is a record.
- **Lexicon** is the schema for a kind of record or API call, named like a reversed domain. tortok has one, `app.tortok.video.post` ([federation](architecture/federation.md#lexicon)).
- **AT-URI** is a record's address: `at://`, then the account's DID, the Lexicon's name and the record's key. The feed uses it as a post's ID.
- **CID** is a hash that identifies a piece of content exactly. Every record and blob has one, so a copy can be checked against it.
- **Blob** is a file attached to a record and stored on the PDS. tortok's posts attach a poster image and a `.torrent` file. The video itself is not a blob.
- **Relay** is a service that gathers the changes from every PDS into one stream, so an app doesn't have to watch each PDS itself.
- **Jetstream** is Bluesky's lighter form of the relay's stream: JSON, with a filter for the kinds of record wanted. tortok's backend reads it.
- **AppView** is a service that reads the network's records and builds what an app shows from them, such as a feed. tortok's backend is one ([backend](architecture/backend.md)). Bluesky runs its own, which tortok's bridge asks about Bluesky posts.
- **Label** is a tag on a post or an account, such as `porn` or `!hide`. A **labeler** is a moderation service that publishes labels, and a **self-label** is one an author puts on their own post. Each app decides what to do with them ([moderation](architecture/moderation.md)).
- **atproto OAuth** is how an app signs someone in at their PDS without seeing their password ([auth and signup](architecture/auth-signup.md)).

## Video delivery terms

- **Peer to peer (P2P)** means viewers' devices send pieces of a video to each other, where otherwise every viewer would download it from a server.
- **Torrent** is a file shared in pieces, with a hash for every piece so that each one can be checked on arrival. A `.torrent` file is the list of those hashes.
- **Info hash** is the hash that identifies a torrent.
- **Magnet link** is a link that names a torrent by its info hash. It can also list trackers and webseeds.
- **Peer** is a device taking part in a torrent. The peers sharing one torrent are its **swarm**.
- **Seeding** is sending pieces of a torrent to other peers. A phone seeds the videos it has just watched ([P2P and torrents](architecture/p2p-torrent.md#client-seeding-policy)).
- **Tracker** is a server that introduces a torrent's peers to each other. It carries no video.
- **Webseed** is a plain HTTP address where a torrent's file can also be downloaded. It lets a video play when no peer has it.
- **Content origin** is tortok's webseed: an HTTP copy of every native video, at `content.tortok.net`.
- **WebTorrent** is the BitTorrent implementation tortok uses. Its peers connect over WebRTC, so the same code runs in a browser and in the app.
- **WebRTC** is the standard browsers use for direct connections between two devices.
- **NAT, STUN and TURN.** Most devices sit behind a router that hides their address, which is NAT. A STUN server tells a device its public address, so that two devices can connect directly. A TURN server relays their traffic when they can't. tortok uses public STUN servers and runs no TURN relay ([P2P and torrents](architecture/p2p-torrent.md#trackers-and-turn)).
- **Offload** is the share of a video's bytes that came from other viewers and not from the content origin.
- **HLS** (HTTP Live Streaming) is video cut into short segments and listed in a playlist, fetched over plain HTTP. Bluesky serves its video this way.

## tortok terms

- **Native post** is a video posted to tortok: an `app.tortok.video.post` record. It plays as a torrent.
- **Bridged post** is a Bluesky video post that tortok's feed shows. It plays from Bluesky's HLS stream, with no P2P.
- **The bridge** is the part of the backend that finds Bluesky's video posts, decides which reach the feed, and keeps checking them ([backend](architecture/backend.md#bluesky-bridge)). The app has an unrelated bridge of its own: a small HTTP server on the phone that hands a torrent's video to the player ([P2P and torrents](architecture/p2p-torrent.md#the-bridge)).
- **Firehose** is the network's stream of every change. In the backend's pages, "the firehose" is the half of the bridge that reads Bluesky's posts from that stream as they are written ([backend](architecture/backend.md#firehose)).
- **Poller** is the other half of the bridge. It reads each bridged post again from Bluesky's AppView, on a schedule, and decides whether the post stays in the feed ([backend](architecture/backend.md#engagement-poller)).
- **Qualified** describes a bridged post that has enough likes, reposts or author followers to be shown.
- **Ingest** is the part of the backend that reads the network's stream and writes native posts into the index ([backend](architecture/backend.md#atproto-ingest)).
- **Cursor** is the place in a stream the backend has read up to. It's saved, so that a restart resumes from there.
- **Backfill** is reading an account's records again from its PDS, to catch what the stream missed.
- **Known account** is an account the backend has seen post a tortok video, or was told about in its settings.
- **Content server** is a stand-in for the content origin on a developer's machine. It serves the test clips over HTTP, and joins the local tracker as a peer for them ([infrastructure](architecture/infrastructure.md#local-stacks)).
- **Smoke check** is a read-only check of a running backend: its health, its feed, and that a few of the feed's videos can be fetched. It runs against production every 15 minutes ([backend](architecture/backend.md#smoke-check)).
- **Perf build** is a build of the app for measuring playback on real phones. Its feed opens without signing in ([client](architecture/client.md#playback-on-real-phones)).
- **Phase** and **unit.** Development runs in numbered phases, listed in [`CLAUDE.md`](../CLAUDE.md). A unit is one step of a phase's [plan](plans/phase-3-atproto.md).

## Tools and services

- **Expo** and **React Native** are the framework the app is built with: one TypeScript codebase for iOS, Android and the web ([client](architecture/client.md)).
- **Hermes** is the JavaScript engine the app runs on, on iOS and Android.
- **Detox** is the tool that drives the app in a simulator or emulator for the end-to-end tests.
- **Fly.io** hosts the backend, its Postgres database and the tracker.
- **Cloudflare R2** is file storage that doesn't charge for downloads. It holds the content origin. **Cloudflare Pages** serves the static `tortok.app` site.
- **D2** is the text language the diagrams are written in ([architecture](architecture/README.md#diagrams)).
- **mdBook** builds these docs as a site ([infrastructure](architecture/infrastructure.md#the-docs-as-a-site)).
