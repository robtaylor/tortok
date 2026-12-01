# Auth & signup

TorTok has no accounts of its own. A person signs in with the atproto account they already have, usually a Bluesky one, on the server that holds it, and the app never sees their password. This page covers that sign-in, what the app keeps from it, and what TorTok doesn't check.

*This page gives the design. How sign-in is built is in [client](client.md#authentication) and the source it names. The reasons are in the [decisions](#decisions-behind-this) at the end, what isn't built yet is under [Implementation status](#implementation-status), and terms such as PDS and AppView are in the [glossary](../glossary.md).*

## In short

- **Sign-in is OAuth against the user's own PDS**, the server that holds their account. What the app learns is the account's permanent ID, its DID ([Sign-in](#sign-in)).
- **Sign-in depends on a file served at `tortok.app`**, which the user's PDS fetches every time ([The tortok.app site](#the-tortokapp-site)).
- **There is no sign-up, and no spam prevention.** An account is created on a PDS, and any atproto account can sign in ([Signup](#signup)).
- **Today, signing in only decides which screens the app shows.** The feed is public, and the app writes nothing to the user's account yet ([Sessions](#sessions)).
- **The automated tests don't go through OAuth** ([Test sign-in](#test-sign-in)).

## Sign-in

The login screen asks for a Bluesky handle. The app resolves it through `https://bsky.social`, opens the system browser on the user's PDS, and gets the answer back at its own address, `app.tortok:/auth/callback`. The flow is atproto OAuth, run by `@atproto/oauth-client-expo` (`tortok/lib/atproto/oauth.ts`).

![Signing in on a phone: the app, the handle resolver, the system browser, the user's PDS and tortok.app](diagrams/oauth-sign-in.svg)

*Signing in on iOS or Android. The protocol steps are the OAuth package's; TorTok's code is the first step and the last three. Source: [`diagrams/oauth-sign-in.d2`](diagrams/oauth-sign-in.d2).*

TorTok is a public OAuth client, meaning one that holds no secret. Its `client_id` is the address of a metadata document it serves, `https://tortok.app/.well-known/oauth-client-metadata.json`. The app bundles a copy.

What the app keeps from a sign-in is the DID and the handle as the user typed it.

## The tortok.app site

`web/public/` is the whole site: three static files on Cloudflare Pages, with no build step ([infrastructure](infrastructure.md#production)).

- **The client metadata document.** Every sign-in depends on it being served, because the user's PDS fetches it.
- **The web redirect page**, `auth/callback.html`. Sign-in on a phone never loads it.
- **A placeholder front page.**

## Signup

There is none. An account is created, and recovered, on the user's PDS. Any atproto account on any PDS can sign in: nothing in the app or the backend holds an allowlist, an invite check or an age check.

TorTok has no spam prevention of its own either. Signup spam is the PDS's to stop ([Decision 0007](decisions/0007-signup-and-spam-prevention.md), as revised by Decision 0019). The AppView indexes every valid record from any account, and has no rate limits.

## Sessions

Signing in leaves two things on the device (`tortok/stores/auth.ts`, `tortok/lib/atproto/oauth.ts`):

- **The DID and the last handle**, in the platform's secure store on a phone and in `localStorage` on web.
- **The OAuth tokens and keys**, in the OAuth package's own store. On a phone that store is not encrypted, so the public DID is in the keychain and the tokens are not.

The app shows its tabs when there is a DID and the login screen when there isn't. Signing out revokes the session and clears the DID.

Today the session authorises nothing. The AppView's API is public and read-only, so the app calls it without credentials, and the backend holds no accounts, passwords or sessions. The app writes nothing to the user's PDS.

## Test sign-in

The end-to-end tests can't drive the system browser that OAuth opens. So an end-to-end build has a second form on the login screen, which signs in to the test stack's throwaway PDS with an app password (`tortok/lib/atproto/devSignIn.ts`). It exists only behind a build flag that user builds never set.

## Constraints

- **The three copies of the client metadata must be identical:** the hosted document, its source in `web/public/.well-known/`, and the app's bundled copy. Nothing checks this in CI.
- **The host that resolves handles, `https://bsky.social`, is fixed in the client.**
- **The automated tests don't cover the OAuth flow.**

## Implementation status

**Implemented:** OAuth sign-in with session restore and revocation, the client metadata, the web redirect page, the gating of the app's screens, and the test sign-in.

**Deferred:**

| Part | Gap | Tracking |
|---|---|---|
| Using the session | Nothing is written to the user's PDS yet, so the session is unused. | [Phase 3 plan](../plans/phase-3-atproto.md), Unit 3 |
| OAuth on Android and web | The round trip was verified on the iOS simulator only. On web, sign-in is untested and, from reading the code, can't finish: the app has no route for the answer, and the redirect page sends the browser to `app.tortok.app`, which nothing in the repo deploys. | [Phase 3 plan](../plans/phase-3-atproto.md), Unit 2 and "What carries forward from attempt 1" |
| Web cookie auth | On web the sign-in state sits in browser storage, not a cookie. | [Phase 3 plan](../plans/phase-3-atproto.md), Unit 7 |
| A test of the real OAuth flow | No suite drives the auth browser. One per platform is planned, run nightly or by hand. | [Phase 3 plan](../plans/phase-3-atproto.md), decision 3 of Unit 2.5 |
| A CI check on the client metadata | The copies are compared by hand. | None yet |
| Rate limits | Decisions 0007 and 0019 (item 3) keep per-user rate limits at the AppView. None exist, at its ingest or at its endpoints. | None yet |
| Age verification | Decision 0013's UK age gate isn't built. | [moderation](moderation.md) |
| A way in without an account | The login screen has no sign-up action. A "Create a Bluesky account" button, which opens Bluesky's sign-up inside the OAuth flow, is proposed and not built. | [Decision 0026](decisions/0026-the-sign-in-screen-offers-to-create-a-bluesky-account.md) (Proposed) and its [spike](decisions/spikes/creating-a-bluesky-account-inside-the-sign-in-flow.md) |
| TorTok's own signup | TorTok runs no PDS, so it can't create accounts. | [`open-problems/own-pds.md`](open-problems/own-pds.md) |

## Decisions behind this

- [Decision 0007 — Signup UX and spam prevention](decisions/0007-signup-and-spam-prevention.md)
- [Decision 0019 — v1 uses each user's existing PDS through atproto OAuth](decisions/0019-v1-uses-existing-pds-via-oauth.md)
- [Decision 0003 — Identity uses DIDs](decisions/0003-identity-dids.md)
- [Decision 0026 — The sign-in screen offers to create a Bluesky account](decisions/0026-the-sign-in-screen-offers-to-create-a-bluesky-account.md) _(proposed, not built)_
