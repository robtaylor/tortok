# How tortok works

tortok is a short-form video app with no platform in the middle. Accounts and posts live on the AT Protocol network, the one Bluesky runs on, and viewers' phones pass video to each other. This page shows the whole system on one screen, follows one video through it, and then points to the page that covers each part in depth.

The terms that come from the AT Protocol and from BitTorrent, such as PDS, AppView and webseed, are in the [glossary](../glossary.md).

## The system

![Everything that runs when someone watches tortok: the app, what tortok runs, and what others run](diagrams/system-context.svg)

*Who talks to whom at run time. An arrow points from the side that opens the connection. Blue is what tortok runs, grey what others run, green a viewer's device. Source: [`diagrams/system-context.d2`](diagrams/system-context.d2).*

tortok is three things it builds and a network it joins.

- **The app** (`tortok/`) signs a user in against their own PDS, the server that holds their account. It reads a feed from an AppView and plays it. A native post plays as a torrent, with pieces from the content origin and from other viewers. A post bridged from Bluesky plays Bluesky's own HLS stream.
- **The AppView** (`backend/`) is an index, not a store. It reads every repo's commits from Jetstream, keeps the video posts in Postgres, and serves them as a read-only feed. It holds no accounts and no video.
- **The delivery pieces** are a content origin on R2 and a tracker. tortok runs no TURN relay.
- **The atproto network** holds everything a user owns: their identity, their records and their blobs, on a PDS tortok doesn't run.

A post's video bytes are in none of the atproto parts. A record names a torrent, and the bytes come from the content origin and from peers.

## One video, start to finish

This is the path of a native post, a video posted to tortok itself. Each step links to the page with the detail, and [federation](federation.md) draws the whole path as one diagram.

1. **It's published.** The video file goes to the content origin, and a record describing it goes into the author's own repository on their PDS. The record carries a magnet link, which names the video's torrent. Today a script does this for the test clips, and the app can't publish yet ([federation](federation.md#publishing)).
2. **The AppView hears of it.** The backend follows Jetstream, a stream of every new record on the network. It checks the record, stores a row for it in its index, and looks up the author ([backend](backend.md#atproto-ingest)).
3. **The app asks for the feed.** It calls the AppView's public API and gets the newest posts, each with what the app needs to play it ([backend](backend.md#videos-and-feed), [client](client.md#api-client)).
4. **The video plays.** On a phone the app loads the torrent. Pieces come over HTTP from the content origin and, when other viewers have them, from those viewers. Every piece is checked against its hash, so a bad source can slow a video down and can't change it ([p2p-torrent](p2p-torrent.md#torrent-engine)).
5. **The viewer passes it on.** While the app is open, a phone on Wi-Fi with enough battery keeps the videos it has just watched for a while and sends pieces of them to other viewers ([p2p-torrent](p2p-torrent.md#client-seeding-policy)).

A video posted to Bluesky takes a shorter path. The bridge in the backend picks out Bluesky's square and portrait video posts and puts the ones with enough likes, reposts or followers in the feed. The app plays them from Bluesky's own video service, and tortok doesn't copy them ([backend](backend.md#bluesky-bridge)).

## Each part in depth

Each of these pages opens with a short summary and then goes into detail. They're in a reading order: the network a post is published to, the app, the index, delivery, and then what surrounds them.

| Page | What it covers | Decisions behind it |
|---|---|---|
| [Federation (atproto)](federation.md) | Identity, the Lexicon, publishing, how the parts speak atproto, outside services | 0002, 0003, 0010, 0012, 0017, 0019, 0020, 0023, 0024, 0025 |
| [Client (Expo / React Native)](client.md) | The app: build, screens, sign-in, feed and player, web, tests | 0004, 0007, 0009, 0010, 0016, 0017, 0019, 0021, 0022 |
| [Backend / AppView](backend.md) | The one backend process: routes, database, ingest, the Bluesky bridge, its deployment | 0005, 0006, 0007, 0017 |
| [P2P & torrent engine](p2p-torrent.md) | The torrent engine in the app, the content origin, the tracker, NAT traversal, seeding, device testing | 0001, 0008, 0009, 0014, 0015, 0016, 0018 (proposed), 0020, 0021, 0022, 0027 |
| [Auth & signup](auth-signup.md) | OAuth sign-in, sessions, the `tortok.app` site, what isn't gated | 0003, 0007, 0019, 0026 (proposed) |
| [Moderation](moderation.md) | Labels, what keeps a bridged post out, what nothing moderates | 0013, 0023, 0024, 0025 |
| [Monetization](monetization.md) | Nothing built; what is decided | 0011, 0012 |
| [Infrastructure and operations](infrastructure.md) | What runs where, deploys, secrets, CI, the local stacks, the scripts, watching production | 0005, 0008, 0016, 0021, 0027 |

Decision 0006, the migration from the Swift prototype, is project history more than an area of the live system. Its phasing is in the phases table in [`CLAUDE.md`](../../CLAUDE.md) and the [plans](../plans/), and [backend](backend.md) links it for the legacy-backend retirement it schedules.

Every page is written in full, with each claim checked against the code when it was written. All of them were checked against the code again on 2026-11-28. `monetization` is short because none of it is built.

## Where a question is answered

| If you want to know… | Read |
|---|---|
| What happens between a record being published and a video playing | [federation](federation.md), the sequence diagram |
| What the backend process is made of, and which part writes which table | [backend](backend.md#database) |
| Why a bridged post is or isn't in the feed | [backend](backend.md#bluesky-bridge), the lifecycle diagram; [moderation](moderation.md) for the rule |
| What a Jetstream stream does when it fails | [backend](backend.md#atproto-ingest) |
| How a native post's bytes get to the player | [p2p-torrent](p2p-torrent.md#torrent-engine) |
| What state a feed item is in and why it shows a poster | [client](client.md#feed-and-player) |
| What the app keeps on the device, and where | [client](client.md), the first diagram |
| What sign-in does, step by step | [auth-signup](auth-signup.md#sign-in) |
| What is deployed where, and how to deploy it | [infrastructure](infrastructure.md#production) |
| What a pull request runs, and what the end-to-end tests run against | [infrastructure](infrastructure.md#ci) |

## How the docs are organised

Each kind of question has one kind of page, so that a reader knows where to look and a writer knows where to put things.

- **What does the code do today?** The pages listed above. They're written in the present tense, and each ends with what is decided and not built yet.
- **Why was it built this way?** The [decision records](decisions/README.md). Each records one choice, the alternatives and the reasons, as they stood when it was made. Each page above links the decisions behind it.
- **What hasn't been decided?** The [open problems](open-problems/README.md). Each names the development phase that forces an answer.
- **What comes next?** The [plans](../plans/). The current one is [Phase 3](../plans/phase-3-atproto.md), and the [release plan](../plans/release-plan.md) covers the road to a public release.

[`CLAUDE.md`](../../CLAUDE.md) has the rules for where each kind of writing goes. To start a new area page, run `uv run docs/scripts/doctool.py new area "<title>"`, which copies `_template.md`, and add the page to this table and to [`docs/nav.toml`](../nav.toml), the site's sidebar.

## Diagrams

A diagram is a set of present-tense claims about the code, like the prose beside it. When the code moves, the diagram moves in the same change.

Each one is written in [D2](https://d2lang.com) at `diagrams/<name>.d2` and committed with its rendered `diagrams/<name>.svg`, so reading the docs needs no tool. The `.d2` source is plain text and is the better thing for an agent to read: it names every part and every arrow. Each embedded diagram links to its source.

```sh
bash docs/scripts/render-diagrams.sh            # render every diagram
bash docs/scripts/render-diagrams.sh --check    # fail if an .svg is missing, stale, or has no .d2
```

Rendering needs `d2` (`brew install d2`). `diagrams/_style.d2` holds the shared look, which every diagram imports: blue is what tortok runs, grey what others run, green what is on a viewer's device, and a cylinder is stored data. A dashed outline marks something that exists and isn't used. What a dashed line means is said in each diagram's header.

Each rendered file ends with a stamp, a hash of the source it was rendered from, the shared style and the render flags. `--check` compares stamps, so it catches a `.d2` edited without rendering, and it needs no `d2`. CI runs it.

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

`uv run docs/scripts/build-book.py` builds these docs as a site with a sidebar and search. Every pull request that changes the docs gets that site published as a preview, linked from a comment on the pull request. The sidebar follows the reading order in [`docs/nav.toml`](../nav.toml). [Infrastructure](infrastructure.md#the-docs-as-a-site) says how all of it works.
