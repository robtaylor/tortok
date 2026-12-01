# Open problems

An open problem is a design question TorTok has deliberately not answered
yet. Each one sets out the candidate answers and names the development phase
that will force a choice. This page lists them, along with smaller decisions
that are deferred and what is out of scope for the first version.

Each problem has a file of its own, with a **`Must resolve by:`** header
naming the phase that forces the decision. The phases are in the table in
[`CLAUDE.md`](../../../CLAUDE.md). When a problem is resolved it becomes a
[decision record](../decisions/README.md) and its file is deleted: the
decision is the permanent home, and the file was scaffolding.

> **This kind of doc is a TorTok extension.** The stock Claude Project
> Discipline has five kinds (architecture reference, decision, spike, plan,
> handoff) and no home for a decision that is deliberately not made yet and is
> forced by a known future phase. TorTok's phased development depends on
> exactly that, so it keeps one. **Upstream follow-up:** propose this "open
> problem" kind, or a documented stock way to express a phase-gated forced
> decision, to `claude-project-discipline`.

## Unresolved design problems

- **[View counting](view-counting.md): how to count views a creator can
  trust, without tracking viewers.** Resolve by the Phase 4 AppView cutover,
  or earlier if feed ranking uses view counts. Under the external
  monetization model (see `monetization.md`) this becomes the single most
  important signal TorTok provides to creators.
- **[Monetization](monetization.md): how creators get paid.** The philosophy
  is decided, and Decision 0011 sets the architecture's direction:
  interface-first, a first-party pool committed, and Stripe+USDC-on-Base the
  leading candidate for the V1 rail. Two prerequisites remain open before a
  V1 rail is committed: Apple's written position on App Store Guideline
  3.1.1, and the TorTok US-incorporation decision. Sub-problem A, the
  payout-destination Lexicon, is unblocked and resolves by Phase 4,
  independently of the rail.
- **[Who can control a video or a feed](control-resistance.md): what a
  country or a company could do to TorTok's videos and feeds, and what the
  target design does about it.** Resolve what a published record names by
  Phase 3 Unit 3; it blocks accepting Decision 0018 as written.
- **[Transport across deployments](cross-deployment-transport.md): where
  video bytes come from once several deployments serve the same posts.**
  Partly resolved: runtime sources come from the AppView (Decision 0022). Key
  layout and piece size resolve by Phase 3 Unit 3, before real records fix
  their magnets, and mirrors versus seeders by Phase 4. It also covers the
  permanent content domain and durability.
- **[The signed-out feed](signed-out-feed.md): whether people can watch
  before signing in.** Resolve by Phase 4 with `view-counting.md`, before
  public release at the latest. It weighs easier onboarding and sign-in-free
  production smoke tests against views with no account behind them.
- **[Feed ranking](feed-ranking.md): how a user's feed adapts to them.**
  Resolve by Ramp graduation, a stage of the
  [release plan](../../plans/release-plan.md). The client already records its
  local signals (`tortok/lib/watchHistory.ts`). The leaning: everything
  personal, meaning behaviour and context modes, stays on the device, which
  ranks moderated candidates from the AppView with an explainable, shareable
  recipe in a small bounded language.
- **[TorTok's own PDS](own-pds.md): whether TorTok should run one.** Parked.
  v1 uses users' existing atproto identities, typically on `bsky.social`, and
  no TorTok PDS is in scope. The file documents what a stock PDS covers, what
  running one would still cost, the risks taken on, and the triggers that
  would force a revisit and a new decision record.

## Execution risks

Uncertainties that needed a spike or a measurement, not a design decision. All
three sit in now-completed phases (0–2); kept for the record with their outcomes.

1. **WebTorrent on React Native / Hermes.** Does WebTorrent's WebRTC surface work
   on Hermes with `react-native-webrtc`? Was the single biggest rewrite risk.
   **Resolved in Phase 2** — validated by the two-sim P2P spike (89–91% offload);
   see [`../decisions/spikes/phase-2-p2p-offload.md`](../decisions/spikes/phase-2-p2p-offload.md).
2. **Vertically-scrolling video feed in RN.** TikTok-style UX, memory management
   for simultaneously-loaded players, prefetching, gesture feel. **Resolved in
   Phase 1** — the Expo feed shipped with `expo-video`.
3. **P2P offload ratio in practice.** Decision 0008's cost envelope assumed ~50%
   of bytes peer-to-peer. **Measured in Phase 2** at 89–91% between two
   simulators on a local swarm. Whether the number survives real NAT and
   playback is for the real-device tiers (Decisions 0014/0015), which haven't
   run for P2P.

## Deferred decisions

These become decision records at a specific phase boundary. Listed so they are
not forgotten; each gets a real record when the phase that forces it arrives.

- **Recording requirements, for the future recording plan.** Carried over
  from the retired Swift-era MVP specs; none is decided. Front/back camera
  flip; portrait 9:16 capture at 720p/30 fps; a hard duration cap; a trim
  and caption step after recording; the poster taken from the first frame;
  and a processing budget of under 30 s for a 60 s clip. Open question: the
  specs capped native posts at 15–60 s, but `app.tortok.video.post` allows
  up to 600,000 ms (10 minutes) and bridged Bluesky video runs longer, so
  "short-form means 60 s" needs a decision. Recording must also re-enable
  the blocked Android camera and microphone permissions (see
  [`client.md`](../client.md)).
- **Showing seeding to the user.** Decision 0009 gates seeding on battery and
  network with no visible indicator or toggle. Whether to show seeding
  activity, and whether a power-user "contributor mode" switch exists, is a
  UX decision; the release plan's App Review question may force it before
  1.0.
- **AppView running-cost estimate** (back-of-envelope, 2026-04-29). Indexing and
  feed generation add a small fixed cost on top of the Decision 0008 envelope;
  v1 uses users' existing PDSes, so PDS storage costs us nothing; the AppView
  does serve posters, avatars and `.torrent` files through its blob route,
  behind Cloudflare's cache.
  ~$41/mo at 1k DAU, ~$100/mo at 10k, ~$515/mo at 100k. Detailed estimate is
  Phase 4 when real ingest rates are measured.
- **AppView ingest scale.** Decision 0017 settled the source: the AppView
  reads the relay through Jetstream, filtered with `wantedCollections`. What
  stays open is the rate at full network scale and whether a tortok-specific
  relay is ever worth running. Phase 4.
- **`did:web` migration UX.** In-app flow (DNS verification, PLC op, account
  migration) for power users moving off a `bsky.social`-managed `did:plc` (per
  Decision 0003). Not blocking v1; prototype before promising it.
- **R2 reliability and backup strategy.** Weekly backup to Backblaze B2
  (~$5/mo) once the catalog warrants it. Revisit after Phase 4.
- **Fly.io reliability tolerance trigger.** Define a concrete migration trigger
  (e.g. "two P1s in a quarter, or one P0 with data loss") → Hetzner VPS fallback
  for the API and tracker. Define before the Beta launch so the
  decision is mechanical.

## Explicitly out of scope (v1)

- **Camera capture.** The `Record` tab is a stub, and the Android camera and
  microphone permissions are blocked in `app.json`; see
  [`client.md`](../client.md#implementation-status) for what recording must
  re-enable. Publishing a video the user already has is not out of scope: it
  is Phase 3 Unit 3.
- **Direct platform monetization via ads or paid content.** TorTok serves no
  ads, hosts no paid content, and takes no cut of creator earnings. Creators
  monetize externally, plus the first-party fan-allocated pool (Decision
  0011). Nothing publishes engagement signals yet
  ([`view-counting.md`](view-counting.md)).
- **Self-hosted PDS tooling.** Parked by Decision 0019; see
  [`own-pds.md`](own-pds.md).
- **Payment processing / creator KYC / pool payouts for the V1 rail.** Direction
  set in Decision 0011; rail commitment gated on Apple guidance and the
  US-incorporation decision. The external-monetization path needs no tortok-side
  payment processing.
- **Native desktop (macOS, Windows, Linux).** Expo web covers desktop for v1.
- **Social features beyond the feed.** Direct messages, stories and other
  ephemeral content, a sound library, effects and filters, duets and
  stitching, live streaming, and advanced search. (Carried over from the
  retired Swift-era MVP specs, which listed the same non-goals.)
