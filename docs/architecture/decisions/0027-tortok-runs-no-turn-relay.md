# Decision 0027 — tortok runs no TURN relay

**Status:** Accepted (partial) (2026-11-28). Revises the TURN relay of [Decision 0008](0008-seeder-storage-cdn.md); that record's other layers stay in force. The relay is switched off (item 1). The app doesn't yet name its own STUN servers (item 3).

**Current architecture:** [P2P & torrent engine](../p2p-torrent.md#trackers-and-turn).

**TL;DR.** In the context of WebRTC between viewers, facing a self-hosted TURN server that nothing could reach and the app had never used, and a webseed whose bytes cost nothing to serve, we chose to run no relay and let a viewer who can't reach a peer play from the webseed, to stop paying for a server and for relayed bytes the origin serves free, accepting that two viewers behind strict NATs exchange no pieces.

## Context

Decision 0008 had tortok self-host coturn on one Fly machine, at an estimated $10 a month. It reckoned that 15 to 30% of WebRTC connections fall back to a relay, and that 1,000 daily users would relay about 60 GB a month. Decision 0009 then gated seeding to Wi-Fi as "a preemptive cost control", to keep that relay load down.

A check of the architecture docs against the code on 2026-11-28 found that the relay had never been in use:

- **The app never asked for it.** It made its WebTorrent client with no options. It never called the AppView's `GET /turn/credentials`, and WebRTC ran on the peer library's default ICE servers: Google's and Twilio's public STUN, and no TURN.
- **Nothing could reach it.** The Fly app `tortok-turn` ran two machines and had no IP address, so its host name didn't resolve. Fly needs a dedicated IPv4 address for an app to take UDP, and a UDP service there must bind to Fly's `fly-global-services` address; the app had neither. Its `fly.toml` opened port 3478 only, not the relay ports its config named.
- **Every P2P figure so far was measured without it**, the Phase 2 spike's 89 to 91% offload between two simulators included.

Two more facts bore on the choice:

- **A relayed byte costs money, and the same byte from the webseed costs none.** Every native post has a webseed on R2, which charges nothing for egress. Decision 0008's own cost table gives $0 for origin egress, and says the bill is about the same with no P2P offload at all.
- **Nobody knows how many viewer pairs need a relay.** The public figures are old, and most say 15 to 22% of connections. The real-device P2P tier that would measure it for tortok (Decisions 0014 and 0015) hadn't run.

Prices read on 2026-11-28:

| Option | Fixed | Per relayed GB |
|---|---|---|
| coturn on Fly, made to work | About $4.20 a month: one 256 MB machine at $2.19 and a dedicated IPv4 at $2 | From about $0.02, by the viewer's region; the current rate wasn't confirmed |
| Cloudflare Realtime TURN | None | $0.05, after the first 1,000 GB each month, which is free |
| Twilio | None | $0.40 in the US and Europe |
| Metered's Open Relay | None | Free to 20 GB a month |

Cloudflare's STUN, at `stun.cloudflare.com:3478`, was free and unlimited. tortok already used Cloudflare for the AppView's domain, the site and the content origin. The two idle machines cost about $4.40 a month.

## Decision

1. **tortok runs no TURN relay.** A viewer who can't connect to a peer directly gets those pieces from the webseed, which is what the app did already. `tortok-turn` was scaled to zero machines on 2026-11-28 and stays off.
2. **If a relay is needed later, it is Cloudflare's Realtime TURN, not a server tortok runs.** "Needed" means a measurement, or a case the webseed can't cover: the real-device P2P tier showing that phones seldom peer without one, or posts with no webseed a viewer can use. The AppView would issue Cloudflare's short-lived credentials and the app would pass them to WebTorrent.
3. **The app names its STUN servers itself.** It gives WebTorrent an ICE configuration of its own, with Cloudflare's public STUN server in it, and no longer inherits a library's defaults. Whether a second server stands behind it is for the build to settle.

## Alternatives considered

- **Make the coturn on Fly work** — rejected because it is a server to run and about $4.20 a month before a byte is relayed, to carry bytes the webseed serves for nothing. It needed an IP address, a different bind address, its relay ports opened, and the app wired to it. Cloudflare's free allowance also covers more than Decision 0008 expected the first 16,000 daily users to relay.
- **Adopt Cloudflare's TURN now** — rejected because nothing had shown a relay was needed. Wiring it costs a secret, a backend route and an app change, for a path whose bytes cost more than the webseed's. Item 2 keeps it as the choice for when it is needed.
- **A metered relay such as Twilio** — rejected on price: eight times Cloudflare's rate, with no free allowance. Metered's free tier stops at 20 GB.
- **Leave things as they were** — rejected because two machines were billed for a server nothing could reach, and the docs and three decisions spoke of a relay that didn't work.

## Consequences

- The Fly bill is two machines lighter, about $4.40 a month.
- Two viewers who both sit behind NATs that STUN can't open exchange no pieces. Each still plays, from the webseed. What is lost is P2P offload between such pairs, and how much that is hasn't been measured.
- Decision 0009 gave relay cost as its reason for gating seeding to Wi-Fi. With no relay, that reason no longer holds. This record doesn't change the gate. Whether it stays, for the viewer's data allowance or battery, is a question for a record of its own.
- Decision 0015 planned the real-device P2P tier around tortok's own TURN as "the production path". That tier now measures peering over STUN alone, and its result is what item 2 waits on.
- A STUN server sees the IP address of every viewer who tries to peer. Once item 3 is built that is Cloudflare, which already sees every viewer's requests for the feed and for content, in place of Google and Twilio.
- Until item 3 is built, the app goes on using the peer library's defaults, and an upgrade of that library could change them.
- What the relay left behind now serves nothing: the `coturn/` directory, the empty Fly app `tortok-turn` and its secret, `TURN_SECRET` on the AppView, the `/turn/credentials` route, and the smoke check's test that the route offers a TURN server. This record leaves them in place. Removing them changes the smoke check's contract (Decision 0016, commitments 4 and 8), so it is a change of its own.

## Walk-back options

- **If the real-device tier shows that phones seldom peer without a relay:** take up item 2. The measure of whether it pays is offload gained against Cloudflare's price per GB, since the webseed's price is nothing.
- **If posts with no usable webseed become real**, as cross-deployment posts might: take up item 2 for those, since for them a relay is the difference between playing and not.
- **If Cloudflare's price or free allowance changes for the worse:** coturn on a host with traffic included in its price. The image in `coturn/`, if it is still there, is a start.

## Links

- [Decision 0008](0008-seeder-storage-cdn.md) — the TURN layer this revises, and the cost table.
- [Decision 0009](0009-client-seeding-policy.md) — the Wi-Fi gate, justified by relay cost.
- [Decision 0015](0015-tier3-p2p-testing-lambdatest.md) — the real-device P2P tier, which assumed tortok's own TURN.
- [Decision 0016](0016-testing-strategy-where-each-kind-of-test-lives.md) — the smoke check's contract, which names `/turn/credentials`.
- [`cross-deployment-transport.md`](../open-problems/cross-deployment-transport.md) — where posts with no usable webseed would come from.
