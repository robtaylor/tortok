# Infrastructure and operations

This page says what TorTok runs and where: production, the stacks a developer starts for development and tests, the checks a pull request runs, and where settings and secrets are kept. It also says how each piece is deployed and watched, so someone with the credentials can find and operate any of it. What each piece does is on its own page, linked from the table of pieces.

*This page gives the map, and the facts about production that are in no file. For how a script or workflow works, read the file each section names. The reasons are in the [decisions](#decisions-behind-this) at the end, what isn't built yet is under [Implementation status](#implementation-status), and terms such as PDS and AppView are in the [glossary](../glossary.md).*

## In short

- **Production is five pieces on two hosts**: the AppView, its Postgres database and the tracker on Fly.io in London, and the content origin and the `tortok.app` site on Cloudflare ([Production](#production)).
- **Everything is deployed by hand**, so production can be behind `main`.
- **Much of production isn't in the repo.** DNS, every Cloudflare setting, machine counts and Fly's secrets were set in those services ([Configuration and secrets](#configuration-and-secrets), [Constraints](#constraints)).
- **A pull request always runs `ci.yml`**, and one that changes code also runs the end-to-end tests on an iOS simulator and an Android emulator ([CI](#ci)).
- **Two scripts start everything on a developer's machine**, one stack for working on the app and one for the end-to-end tests ([Local stacks](#local-stacks)).
- **Only the AppView is watched**, by its own `/health` and a smoke check every 15 minutes ([Watching production](#watching-production)).
- **The docs build as a site**, with a preview for each pull request that changes them ([The docs as a site](#the-docs-as-a-site)).

## Production

There is one environment, production. Every piece of it is deployed by hand from a developer's checkout, and no workflow deploys any of it. So production can run behind `main`, and the smoke workflow fails when it's a day behind on a backend commit.

![Production: a developer's checkout and GitHub Actions on the left, Cloudflare in the middle, Fly.io on the right](diagrams/deployment.svg)

*What runs where, and how it gets there. Solid arrows are requests at run time; dashed arrows are deploys and uploads made by hand. Source: [`diagrams/deployment.d2`](diagrams/deployment.d2).*

| Piece | What it is | Where it runs | Its files | Deployed with |
|---|---|---|---|---|
| [AppView](backend.md#deployment-and-configuration) | The server that indexes posts and serves the feed | Fly app `tortok-api`; public as `appview.tortok.app` through Cloudflare's proxy | `backend/fly.toml`, `backend/Dockerfile` | `npm run deploy:backend` |
| [Postgres](backend.md#database) | The AppView's database | Fly Postgres app `tortok-db`; reached only on Fly's private network | none | `fly` commands, by hand |
| [Tracker](p2p-torrent.md#trackers-and-turn) | Where viewers' apps find each other to share video | Fly app `tortok-tracker` | `tracker/` | `fly deploy` from `tracker/` |
| [Content origin](p2p-torrent.md#content-origin-and-webseed) | Where video files are fetched from over HTTP | Cloudflare R2 bucket, served at `content.tortok.net` | none | `npm run upload:test-clips`, for the test clips |
| [The `tortok.app` site](auth-signup.md#the-tortokapp-site) | Three static files, one of which every sign-in depends on | Cloudflare Pages project `tortok-web` | `web/public/` | `npm run deploy:web` |

The header of each deploy script in `scripts/` has its steps, and `deploy-backend.sh` also says how to roll back. The tracker has no deploy script and no written procedure.

### On Fly.io

Fly runs each app as one or more machines, its name for a small virtual machine. All three apps are in the region `lhr`, London. Machine counts were set in Fly, and `fly status` shows them:

- `tortok-api` is covered in [backend](backend.md#deployment-and-configuration).
- `tortok-db` has one machine, 512 MB with a 3 GB volume.
- `tortok-tracker` has two machines, one started and one stopped. `tracker/fly.toml` stops idle machines and keeps one running.

### On Cloudflare

Cloudflare holds two zones, its name for a domain it manages. `tortok.app` has the site, at the domain itself, and the AppView's name, `appview.tortok.app`. `tortok.net` has the content origin's, `content.tortok.net`.

The bucket also holds the README's demo clip and its still, under `site/`. They were put there by hand with the R2 keys, under dated names, so a new recording gets a new name and the README's links change with it.

None of this is in the repo. The DNS records, the Pages custom domain, the cache rule, the SSL mode, the bucket's domain and its CORS rule were all set in the dashboard or through the API. [backend](backend.md#deployment-and-configuration) records the AppView's settings and why Bot Fight Mode stays off.

## Configuration and secrets

Plain settings are in files in the repo. Secrets are in Fly, or in `.env` files that git ignores.

- **Production's plain settings** are under `[env]` in `backend/fly.toml` and `tracker/fly.toml`.
- **The Fly secrets on `tortok-api`**, as `fly secrets list` gives them, are `DATABASE_URL`, `NODE_ENV`, `ALLOWED_ORIGINS` and `INSTANCE_DOMAIN`. Two more are read by no code, left from the legacy backend: `JWT_SECRET` and `INSTANCE_NAME`.
- **Three `.env` files** hold the rest, each made from the example beside it: the root `.env` for the repo's scripts, `backend/.env` for a local backend, and `tortok/.env.local` for the app.
- **A maintainer's root `.env` also holds credentials that no script reads** and that are used by hand, such as the device rental's API key.
- **The workflows use no repository secret**, only the token GitHub gives each run.

## CI

Five workflows run in GitHub Actions, and the header of each file in `.github/workflows/` says what it does.

| Workflow | Runs | What it is for |
|---|---|---|
| `ci.yml` | Every pull request and every push to `main` | Typechecks and tests the backend and the app, tests the scripts, and checks the docs |
| `e2e.yml` | Pull requests and pushes to `main` that change the app, the backend, the test stack or its scripts; on demand | The end-to-end tests, a Detox suite that drives the app through its screens, on an iOS simulator and an Android emulator. Each runs against its own [end-to-end stack](#local-stacks) |
| `smoke.yml` | Every 15 minutes; on demand | The read-only [smoke check](#watching-production) of production, and the check that production isn't behind `main` |
| `perf-apk.yml` | On demand | Builds the perf APK, the Android build used to measure playback |
| `docs-site.yml` | Every pull request and every push to `main` | Builds and publishes [the docs as a site](#the-docs-as-a-site) |

Nothing in CI builds or tests `tracker/`, `web/` or the app's web build.

## The docs as a site

`uv run docs/scripts/build-book.py` builds the docs as a site with [mdBook](https://rust-lang.github.io/mdBook/). It renders the diagrams first, with [d2](https://d2lang.com), because their SVGs aren't committed.

- **`docs/nav.toml` is the sidebar: a reading order, not the directory tree.** `build-book.py --check`, which `ci.yml` runs, fails when a page has no place in it.
- **`main`'s docs are the site**, at <https://robtaylor.github.io/tortok/>, and a pull request that changes the docs gets a preview, linked from a comment on it. `docs-site.yml` builds both, and `docs/scripts/publish-site.sh` puts them on the `gh-pages` branch, which GitHub Pages serves.
- **Serving the branch is a setting on the repository, not a file in it.** It was made by hand, once the branch existed: `gh api -X POST repos/robtaylor/tortok/pages -f 'source[branch]=gh-pages' -f 'source[path]=/'`. Without it a preview's run fails saying so.

The headers of those four files, and the comments in `book.toml`, say how each step works.

## Local stacks

Two scripts start a stack on the developer's machine: `scripts/dev-up.sh` for working on the app, and `scripts/e2e-up.sh` for the end-to-end tests. Each starts a backend, a tracker and a content server, `test-content/seeder.mjs`, which serves the test clips in the content origin's place. Both put the same three services on the same ports, so they can't run side by side. The scripts give the ports and where the logs go.

The difference that matters is the atproto network, meaning the account servers and the event stream the backend reads posts from. The development stack reads the real one, and its feed starts empty ([backend](backend.md#local-development)). The end-to-end stack brings its own, so its feed holds only what the stack puts there.

![The end-to-end stack: the app under Detox on a simulator or emulator, and the backend, Postgres, content server, tracker and test atproto network on the host](diagrams/e2e-stack.svg)

*The end-to-end stack. Nothing in it reaches production or Bluesky. Source: [`diagrams/e2e-stack.d2`](diagrams/e2e-stack.d2).*

## Scripts

Each script under `scripts/` opens with a comment that says what it does, and the root `package.json` lists the ones with an `npm run` name. Two things a reader wouldn't guess from there:

- **Three scripts are the tools of two spikes and one measurement**: `bsky-label-sampler.mjs` of the [labels spike](decisions/spikes/bluesky-labels-on-bridged-video-posts.md), `oauth-signup-spike.mjs` of the [sign-up spike](decisions/spikes/creating-a-bluesky-account-inside-the-sign-in-flow.md), and `jetstream-load.mjs`, which measures what the bridge's Jetstream stream costs a machine.
- **Two more directories hold scripts.** `test-content/` has the generators of the test clips and of the HLS stream that stands in for a bridged Bluesky video. `docs/scripts/` has the docs' own tools.

## Watching production

Only the AppView is watched. Nothing checks the tracker beyond Fly's own `/stats` check.

- **`/health`** on `appview.tortok.app` reports the database, both Jetstream streams' health, the bridge, and the commit the image was built from ([backend](backend.md#http-surface)).
- **The smoke check**, a short read-only test of what production serves, runs every 15 minutes (`.github/workflows/smoke.yml`). A failure emails the repository owner and opens one issue labelled `smoke-failure`, which starts a scheduled Claude Code task that looks into it. That task has no access to Fly.
- **Logs.** `fly logs -a tortok-api` shows only the last 100 lines. Fly's Grafana at `fly-metrics.net` keeps days of them, searchable, under Explore with the VictoriaLogs source.
- **The database's disk.** `fly ssh console -a tortok-db -C "df -m /data"` shows the volume, and `fly checks list -a tortok-db` its health checks. Fly Postgres turns read-only at 90% full ([backend](backend.md#constraints)).
- **Reading the database** from the AppView's machine is described in [backend](backend.md#deployment-and-configuration).

## Constraints

- **Everything is in one region**, `lhr`. The database is one machine, as the AppView is ([backend](backend.md#deployment-and-configuration)).
- **A rebuild from the repo alone would miss** the machine counts, Fly secrets, IP addresses, DNS and every Cloudflare setting. This page and [backend](backend.md#deployment-and-configuration) are the record.
- **GitHub switches a scheduled workflow off** after 60 days with no activity in the repository. The smoke check would then stop without a failure.

## Implementation status

**Implemented:** production's five pieces, CI with the end-to-end tests on both platforms, the scheduled smoke check, the two local stacks, and the docs site with its previews. The sections above name the files.

**Deferred:**

| Part | Gap | Tracking |
|---|---|---|
| Staging, and promoting the image it passed | Production is the only environment and every deploy is a fresh build. Decision 0016 requires staging before public release. | [Environments plan](../plans/environments-staging-production-and-their-checks.md), WS3 |
| Deploys from CI | Nothing deploys on merge. | The same, WS3 |
| Schema rehearsal | Decision 0016's commitment 10 and Decision 0017's item 8 have a promotion first boot the candidate image against a restored production backup. There is no staging to boot it in, and nothing restores a backup. | [Environments plan](../plans/environments-staging-production-and-their-checks.md), WS4 |
| A second tracker region | Decision 0008 puts the tracker in two regions. Both machines are in `lhr`. | None yet |
| Deploy scripts and CI for the tracker and the site | Each is deployed by hand with no check before or after. | None yet |
| Leftover secrets | `JWT_SECRET` and `INSTANCE_NAME` on `tortok-api` are read by nothing. | None yet |
| The database's image | `tortok-db` runs `postgres-flex` 17.2 and Fly offers 17.7. | None yet |
| A self-hosting guide | Decision 0017's item 5 asks for one, and Decision 0008's L4 for a seeder image others can run. Neither exists. | [federation](federation.md#implementation-status) |

## Decisions behind this

- [Decision 0008 — Seeder, storage, and CDN infrastructure](decisions/0008-seeder-storage-cdn.md) — R2 as the origin and TorTok's own tracker on Fly.
- [Decision 0016 — Testing strategy](decisions/0016-testing-strategy-where-each-kind-of-test-lives.md) — two environments, one read-only smoke check, direct production deploys until public release.
- [Decision 0021 — End-to-end tests run on GitHub-hosted runners](decisions/0021-e2e-on-hosted-runners.md) — the throwaway stack each end-to-end job starts.
- [Decision 0027 — TorTok runs no TURN relay](decisions/0027-tortok-runs-no-turn-relay.md) — why TorTok runs no TURN relay, and no coturn.
- [Decision 0005 — Backend stays Node + TypeScript; evolves into an AppView](decisions/0005-backend-node-appview.md) — the one backend process this infrastructure serves.
