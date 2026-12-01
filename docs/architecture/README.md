# How TorTok works

TorTok is a short-form video app with no platform in the middle. Accounts and posts live on the AT Protocol network, the one Bluesky runs on, and viewers' phones pass video to each other. This page shows the whole system on one screen, follows one video through it, and then points to the page that covers each part in depth.

The terms that come from the AT Protocol and from BitTorrent, such as PDS, AppView and webseed, are in the [glossary](../glossary.md).

## The system

![Everything that runs when someone watches TorTok: the app, what TorTok runs, and what others run](diagrams/system-context.svg)

*Who talks to whom at run time. An arrow points from the side that opens the connection. Blue is what TorTok runs, grey what others run, green a viewer's device. Source: [`diagrams/system-context.d2`](diagrams/system-context.d2).*

TorTok is three things it builds and a network it joins.

- **The app** (`tortok/`) signs a user in against their own PDS, the server that holds their account. It reads a feed from an AppView and plays it. A native post plays as a torrent, with pieces from the content origin and from other viewers. A post bridged from Bluesky plays Bluesky's own HLS stream.
- **The AppView** (`backend/`) is an index, not a store. It reads every repo's commits from Jetstream, keeps the video posts in Postgres, and serves them as a read-only feed. It holds no accounts and no video.
- **The delivery pieces** are a content origin on R2 and a tracker. TorTok runs no TURN relay.
- **The atproto network** holds everything a user owns: their identity, their records and their blobs, on a PDS TorTok doesn't run.

A post's video bytes are in none of the atproto parts. A record names a torrent, and the bytes come from the content origin and from peers.

## One video, start to finish

This is the path of a native post, a video posted to TorTok itself. Each step links to the page with the detail, and [federation](federation.md) draws the whole path as one diagram.

1. **It's published.** The video file goes to the content origin, and a record describing it goes into the author's own repository on their PDS. The record carries a magnet link, which names the video's torrent. Today a script does this for the test clips, and the app can't publish yet ([federation](federation.md#publishing)).
2. **The AppView hears of it.** The backend follows Jetstream, a stream of every new record on the network. It checks the record, stores a row for it in its index, and looks up the author ([backend](backend.md#atproto-ingest)).
3. **The app asks for the feed.** It calls the AppView's public API and gets the newest posts, each with what the app needs to play it ([backend](backend.md#videos-and-feed), [client](client.md#api-client)).
4. **The video plays.** On a phone the app loads the torrent. Pieces come over HTTP from the content origin and, when other viewers have them, from those viewers. Every piece is checked against its hash, so a bad source can slow a video down and can't change it ([p2p-torrent](p2p-torrent.md#torrent-engine)).
5. **The viewer passes it on.** While the app is open, a phone on Wi-Fi with enough battery keeps the videos it has just watched for a while and sends pieces of them to other viewers ([p2p-torrent](p2p-torrent.md#client-seeding-policy)).

A video posted to Bluesky takes a shorter path. The bridge in the backend picks out Bluesky's square and portrait video posts and puts the ones with enough likes, reposts or followers in the feed. The app plays them from Bluesky's own video service, and TorTok doesn't copy them ([backend](backend.md#bluesky-bridge)).

## Each part in depth

They're in a reading order: the network a post is published to, the app, the index, delivery, and then what surrounds them. Each page ends with the decisions behind it.

| Page | What it covers |
|---|---|
| [Federation (atproto)](federation.md) | Identity, the record a post is, how the parts speak atproto, and what TorTok depends on others to run |
| [Client (Expo / React Native)](client.md) | The app: screens, sign-in, the feed and player, web, tests |
| [Backend / AppView](backend.md) | The one backend process: routes, database, ingest, the Bluesky bridge, its deployment |
| [P2P & torrent engine](p2p-torrent.md) | The torrent engine in the app, the content origin, the tracker, seeding, device testing |
| [Auth & signup](auth-signup.md) | OAuth sign-in, sessions, the `tortok.app` site, what isn't gated |
| [Moderation](moderation.md) | What keeps a bridged post out, and what nothing moderates |
| [Monetization](monetization.md) | Nothing built; what is decided |
| [Infrastructure and operations](infrastructure.md) | What runs where, deploys, secrets, CI, the local stacks, watching production |

## How the docs are organised

Each kind of question has one kind of page, so that a reader knows where to look and a writer knows where to put things.

- **How is it designed today?** The pages listed above. Each gives the design and names the source to read for the mechanics, and ends with what is decided and not built yet.
- **Why was it built this way?** The [decision records](decisions/README.md). Each records one choice, the alternatives and the reasons, as they stood when it was made. Each page above links the decisions behind it.
- **What hasn't been decided?** The [open problems](open-problems/README.md). Each names the development phase that forces an answer.
- **What comes next?** The [plans](../plans/). The current one is [Phase 3](../plans/phase-3-atproto.md), and the [release plan](../plans/release-plan.md) covers the road to a public release.

[`CLAUDE.md`](../../CLAUDE.md) has the rules for where each kind of writing goes. To start a new area page, run `uv run docs/scripts/doctool.py new area "<title>"`, which copies `_template.md`, and add the page to the table above and to [`docs/nav.toml`](../nav.toml), the site's sidebar.

## Diagrams

A diagram is a set of present-tense claims about the code, like the prose beside it. When the code moves, the diagram moves in the same change.

Each one is written in [D2](https://d2lang.com) at `diagrams/<name>.d2`. The `.d2` source is plain text and is the better thing for an agent to read: it names every part and every arrow. Each embedded diagram links to its source.

The picture a page embeds, `diagrams/<name>.svg`, is rendered from the source and is not committed. The [docs site](https://robtaylor.github.io/tortok/) renders them when it is built, and is where to see them. GitHub's view of a page shows only the diagram's description in its place. To see the diagrams in an editor's preview, render them yourself:

```sh
bash docs/scripts/render-diagrams.sh
```

Rendering needs `d2` (`brew install d2`). `diagrams/_style.d2` holds the shared look, which every diagram imports: blue is what TorTok runs, grey what others run, green what is on a viewer's device, and a cylinder is stored data. A dashed outline marks something that exists and isn't used. What a dashed line means is said in each diagram's header.

| Diagram | Shows | In |
|---|---|---|
| `system-context` | Everything that runs, and who talks to whom | This page |
| `native-post-flow` | A native post from publishing to playback, as a sequence | [federation](federation.md) |
| `backend-process` | The parts of the backend process and how data moves through them | [backend](backend.md) |
| `backend-schema` | The six tables and the joins between them | [backend](backend.md#database) |
| `jetstream-subscription` | The states of one Jetstream subscription | [backend](backend.md#atproto-ingest) |
| `bridge-post-lifecycle` | A bridged post's row from indexing to deletion | [backend](backend.md#bluesky-bridge) |
| `client-structure` | The app's code by layer, and what it keeps on the device | [client](client.md) |
| `feed-item-states` | The display states of one feed item | [client](client.md#feed-and-player) |
| `playback-path` | How a native post's bytes reach the player | [p2p-torrent](p2p-torrent.md) |
| `oauth-sign-in` | Sign-in on a phone, as a sequence | [auth-signup](auth-signup.md#sign-in) |
| `deployment` | What runs where in production, and how it is deployed | [infrastructure](infrastructure.md#production) |
| `e2e-stack` | The stack the end-to-end tests run against | [infrastructure](infrastructure.md#local-stacks) |
| `decision-map` | Which decision records revise which | [decisions](decisions/README.md#how-the-records-relate) |

## The docs as a site

These docs are published as a site at <https://robtaylor.github.io/tortok/>, with a sidebar in the reading order of [`docs/nav.toml`](../nav.toml). [Infrastructure](infrastructure.md#the-docs-as-a-site) says how it is built.
