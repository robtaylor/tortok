# Monetization

Monetization is how creators get paid. None of it is built: tortok serves no ads, takes no payments and holds nobody's money, and nothing in the code lets a creator say where they want to be paid. This page says what the code has today that bears on it, and what has been decided.

*This page describes the code as it is today. The reasons are in the [decisions](#decisions-behind-this) at the end, what isn't built yet is under [Implementation status](#implementation-status), and terms such as PDS and AppView are in the [glossary](../glossary.md).*

## In short

- **Nothing is built**, and the code has little for it to build on yet ([What the code has today](#what-the-code-has-today)).
- **The direction is decided.** [Decision 0011](decisions/0011-monetization-architecture.md) puts payout behind an interface, and commits tortok to a first-party "support open content" pool whose payment rail, the service that moves the money, isn't chosen. tortok takes no cut ([What the decision fixes](#what-the-decision-fixes)).
- **What is still undecided** is in [`open-problems/monetization.md`](open-problems/monetization.md).

## What the code has today

- The only tortok Lexicon is `app.tortok.video.post` (`lexicons/app/tortok/video/post.json`). There is no `app.tortok.payout.destination`, and the post record has no payment field.
- The feed gives an author's DID, handle, display name and avatar. It doesn't give their bio, so a link a creator puts there doesn't reach the app.
- The app has no creator profile screen. Its screens are the feed, a placeholder Record tab, the signed-in user's own Profile tab and login (`tortok/app/`). The one outward link is from a bridged post to its page on Bluesky.
- The backend has no payment code. Its HTTP surface is `/health`, `/videos` and `/blob` (`backend/src/index.ts`).
- Nothing counts views. The app keeps a watch history on the device and never sends it ([`client.md`](client.md)), and the backend records none ([`backend.md`](backend.md)).

## What the decision fixes

- tortok takes no cut and doesn't profit from holding creators' money (item 2).
- A creator's payout destinations are a record in their own repo, and which rail moves the money is a detail of each pool (item 1).
- Each fan decides how their share of the pool is split, so the pool doesn't wait on trustworthy view counts (item 3).
- The pool waits on two prerequisites: Apple's written position on App Store guideline 3.1.1, and whether tortok incorporates in the US (items 5 and 6).

## Implementation status

**Implemented:** nothing.

**Deferred:**

| Part | Gap | Tracking |
|---|---|---|
| Payout destinations (sub-problem A) | `app.tortok.payout.destination` isn't designed. There is no Lexicon and nothing in the app to show one. | [`open-problems/monetization.md`](open-problems/monetization.md), by Phase 4; [`release-plan.md`](../plans/release-plan.md), Track 5. The Phase 3 plan doesn't schedule it |
| One-off tips (item 10) | They go to a creator's payout destinations, which don't exist. | The same |
| First-party pool (sub-problem C) | No rail is chosen and both prerequisites are open. No code collects, allocates or pays out. | [`open-problems/monetization.md`](open-problems/monetization.md); [`release-plan.md`](../plans/release-plan.md), Track 5 |
| Lightning as a second rail (item 7) | Not built. | [`open-problems/monetization.md`](open-problems/monetization.md) |
| Pools anyone can create (sub-problem B, item 8) | Left to V2. | [`open-problems/monetization.md`](open-problems/monetization.md) |
| View counts a creator can show a sponsor | Nothing counts views. | [`open-problems/view-counting.md`](open-problems/view-counting.md), Phase 4 |

## Decisions behind this

- [Decision 0011 — Monetization architecture (interface-first payout, first-party pool)](decisions/0011-monetization-architecture.md)
- [Decision 0012 — Lexicon namespace](decisions/0012-lexicon-namespace.md), which sets the payout record's NSID
