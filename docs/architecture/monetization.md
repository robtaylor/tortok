# Monetization

Monetization is how creators get paid. None of it is built: TorTok serves no ads, takes no payments and holds nobody's money, and nothing in the code lets a creator say where they want to be paid. This page says what has been decided.

*This page gives what is decided. The reasons are in the [decisions](#decisions-behind-this) at the end, and what is still undecided is in [`open-problems/monetization.md`](open-problems/monetization.md).*

## In short

- **Nothing is built.** The code has no payment field, no payout record, no creator profile screen and no view counts.
- **The direction is decided.** [Decision 0011](decisions/0011-monetization-architecture.md) puts payout behind an interface, and commits TorTok to a first-party "support open content" pool whose payment rail, the service that moves the money, isn't chosen ([What the decision fixes](#what-the-decision-fixes)).

## What the decision fixes

- TorTok takes no cut and doesn't profit from holding creators' money (item 2).
- A creator's payout destinations are a record in their own repo, and which rail moves the money is a detail of each pool (item 1).
- Each fan decides how their share of the pool is split, so the pool doesn't wait on trustworthy view counts (item 3).
- The pool waits on two prerequisites: Apple's written position on App Store guideline 3.1.1, and whether TorTok incorporates in the US (items 5 and 6).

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
