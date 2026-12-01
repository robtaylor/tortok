# Open problem: Who can control a video or a feed

**Status:** Open. A first model of the actors and their levers is below; no design choice is made here.
**Must resolve by:** Phase 3 Unit 3 for what a published record fixes for good: the sources it names for its video, and the hosts it names at all. Phase 4 for the rest.
**Blocks:** accepting Decision 0018 as written; publishing real `app.tortok.video.post` records (Phase 3 Unit 3).
**Related decision records:** Decision 0002 (AT Protocol), Decision 0008 (R2 origin and CDN), Decision 0013 (moderation), Decision 0017 (anyone can run the AppView), Decision 0018 (proposed: one MP4 per video on R2), Decision 0019 (each user's existing PDS), Decision 0020 (torrent metadata as a PDS blob), Decision 0022 (extra sources from the AppView).
**Related open problems:** [`cross-deployment-transport.md`](cross-deployment-transport.md), [`own-pds.md`](own-pds.md), [`feed-ranking.md`](feed-ranking.md).

TorTok aims to be a system that no country and no company can control. This page asks what that means in practice: who could stop a video playing, remove or alter a post, or shape what a feed shows, and what the target design does about each. It is a threat model, kept short, and the choices it leads to will be decision records of their own.

## The levers

What an actor might want to do, and what the design has to make hard:

- **Stop a video playing**, for everyone or in one country.
- **Alter a video**, or swap one post's video for another.
- **Remove or hide a post**, or an account.
- **Shape a feed**: decide what people see, or don't.
- **Deny access**: stop someone signing in, or stop the app being installed.

Integrity and availability are different properties. Content addressing gives TorTok integrity cheaply: a piece that doesn't match its hash is thrown away. It gives no availability: a host that holds the only copy can still withhold it.

## The actors

| Actor | Its levers over TorTok today |
|---|---|
| A country | Order a host, a registrar or an app store to act; block a domain or an address range at its border |
| Cloudflare | Holds the content origin (`content.tortok.net`), the `tortok.app` site and the AppView's public name |
| Fly.io | Runs the AppView, its database and the tracker |
| Bluesky | Runs the relay and Jetstream the AppView reads, `bsky.social` where the app resolves handles, the PDS most users are on, the AppView and video service the bridge reads, and the PLC directory |
| Apple and Google | Distribute the app; web sign-in doesn't work yet ([auth-signup](../auth-signup.md#implementation-status)) |
| TorTok as an operator | Runs the default AppView, the tracker, the content origin and the sign-in metadata |
| Another AppView's operator | Chooses what its feed shows, for the users who pick it |
| A PDS host | Holds an author's records, blobs and, for most users, their identity's keys |

## Where the design stands

What each lever meets today, read from the architecture pages.

- **Stopping a video.** Every record's magnet names one webseed host and one tracker, both TorTok's, and a record can't be changed without its author re-signing it. When no viewer has a video, which is most of the time, the webseed is its only source. So whoever controls `content.tortok.net`, or can block it, stops it. Decision 0022 lets an AppView add sources at run time, but none exist yet ([cross-deployment-transport.md](cross-deployment-transport.md)).
- **Altering a video.** Pieces are checked against the torrent, so no peer or mirror can alter one. The weak point is the torrent itself: the app takes the `.torrent` and the magnet from its AppView and doesn't check the torrent against the record's `infoHash` ([p2p-torrent](../p2p-torrent.md#implementation-status)). The app doesn't read the signed record either, only the AppView's account of it. So today an AppView can swap a post's video.
- **Removing a post.** Records live on the author's PDS, and the PDS host can delete or withhold them. An AppView can leave a post out of its index, which hides it only from that AppView's users. The design's answer is that a user can move to another PDS and pick another AppView. Both are possible in the protocol, and neither has a second choice ready on TorTok's side.
- **Shaping a feed.** The feed is whatever the chosen AppView returns. The app can be pointed at another AppView by URL, but no other exists, and there is no guide to running one ([federation](../federation.md#implementation-status)).
- **Denying access.** The OAuth client ID is a document at `tortok.app`: whoever controls that domain can stop every sign-in. A `did:plc` identity depends on the PLC directory. And without working web sign-in, the app stores decide who can install TorTok.

## Questions to answer

- **What should a record name?** Hosts in a record are permanent. Options include naming the video only by hash and leaving every source to the AppView, naming several independent webseeds, or a name the author controls. This is the question that has to be settled before Unit 3, and it reshapes Decision 0018.
- **What must the app check itself?** Candidates: the torrent against the record's `infoHash` (Decision 0020 item 2), and the record against its author's signature, fetched from the PDS rather than trusted from the AppView.
- **Who else holds the bytes?** Mirrors run by others, a seeder anyone can run, or viewers keeping more ([cross-deployment-transport.md](cross-deployment-transport.md)).
- **How does a user get a second AppView?** A self-hosting guide, discovery through records (Decision 0017 items 5 and 6), and perhaps an AppView choice that isn't TorTok's by default.
- **How does someone get the app without a store?** Web sign-in, an Android build outside Google Play, or both.
- **Which dependencies on Bluesky are acceptable?** Its relay, `bsky.social` for handles, and the PLC directory each have an alternative in the protocol. Which ones TorTok should be able to switch away from, and how soon, is open.

## Prior work

- **Bluesky's own analysis is the paper by Kleppmann and others,** [*Bluesky and the AT Protocol: Usable Decentralized Social Media*](https://arxiv.org/abs/2402.03239) (2024). Its aim is "credible exit": anyone could replace Bluesky's services from the same public data, and a user can move PDS or app without losing their identity or followers. It names the gaps itself: Bluesky runs most PDSes, the relay and the main AppView; it runs the PLC directory, which can withhold a DID's history but not alter it; and it holds most users' signing keys.
- **That paper doesn't cover media.** It notes that blobs live on the PDS and that Bluesky's AppView serves images through its own CDN, but says nothing about a video's availability. TorTok's webseed and tracker sit in exactly that gap, and this page is about them.
- **The PLC directory is moving to an independent Swiss association**, announced in [September 2025](https://atproto.com/blog/plc-directory-org).

## What isn't in scope

Moderation is a lever TorTok wants operators to have: each AppView chooses what to index and which labelers to apply (Decision 0013). The aim isn't that nobody can moderate. It is that no single actor's choice applies to everyone, and that a user who disagrees can go elsewhere.
