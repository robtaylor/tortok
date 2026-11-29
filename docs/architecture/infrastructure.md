# Infrastructure and operations

*Reference: the current design as it stands in the code. The why lives in the decision records linked from each section; the not-yet-built work is under [Implementation status](#implementation-status). Present tense means "true today". If a claim here is stale, the code moved and this doc didn't.*

This doc maps what tortok runs and where: production, the stacks used for development and tests, CI, and where configuration and secrets live. It says how each piece is deployed and watched. What each piece does is in its own area doc, linked from the tables here. The infrastructure's shape comes from [Decision 0008](decisions/0008-seeder-storage-cdn.md); the environments and the checks on them from [Decision 0016](decisions/0016-testing-strategy-where-each-kind-of-test-lives.md).

## Production

There is one environment, production. Every piece of it is deployed by hand from a developer's checkout, and no workflow deploys any of it.

![Production: a developer's checkout and GitHub Actions on the left, Cloudflare in the middle, Fly.io on the right](diagrams/deployment.svg)

*What runs where, and how it gets there. Solid arrows are requests at run time; dashed arrows are deploys and uploads made by hand. Source: [`diagrams/deployment.d2`](diagrams/deployment.d2).*

| Piece | Where it runs | Its files | Deployed with | What it does |
|---|---|---|---|---|
| AppView | Fly app `tortok-api`, region `lhr`; public as `appview.tortok.app` through Cloudflare's proxy | `backend/fly.toml`, `backend/Dockerfile` | `npm run deploy:backend` | [backend](backend.md#deployment-and-configuration) |
| Postgres | Fly Postgres app `tortok-db`, `lhr`; reached only on Fly's private network | none in the repo | `fly` commands, by hand | [backend](backend.md#database) |
| Tracker | Fly app `tortok-tracker`, `lhr` | `tracker/` | `fly deploy` from `tracker/` | [p2p-torrent](p2p-torrent.md#trackers-and-turn) |
| Content origin | Cloudflare R2 bucket, served at `content.tortok.net` | none in the repo | `npm run upload:test-clips` puts the test clips in it | [p2p-torrent](p2p-torrent.md#content-origin-and-webseed) |
| The `tortok.app` site | Cloudflare Pages project `tortok-web` | `web/public/` | `npm run deploy:web` | [auth-signup](auth-signup.md#the-tortokapp-site) |

**Fly.io**, as `fly status` and `fly ips list` gave it on 2026-11-28:

- `tortok-api` has one machine, `shared-cpu-1x` with 512 MB, always on.
- `tortok-db` has one machine, 512 MB with a 3 GB volume, running `flyio/postgres-flex:17.2`. Fly offers an update to 17.7.
- `tortok-tracker` has two 256 MB machines, one started and one stopped. `fly.toml` stops idle machines and keeps one running.

**Cloudflare** holds two zones. `tortok.app` has the site at its apex and `appview.tortok.app` as a proxied name for the Fly app, with a cache rule for `/blob/*`. `tortok.net` has `content.tortok.net` on the R2 bucket. None of this is in the repo: the DNS records, the Pages custom domain, the cache rule, the SSL mode, the bucket's domain and its CORS rule were all set in the dashboard or through the API. [backend](backend.md#deployment-and-configuration) records the AppView's settings and why Bot Fight Mode stays off.

**Deploying the site.** `scripts/deploy-web.sh` creates the Pages project `tortok-web` if there is none and uploads `web/public/` to its `main` branch with `wrangler`. It needs `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in the root `.env`. Binding `tortok.app` to the project is a one-time step in the dashboard, which the script prints the address for every time it runs.

**Deploying the tracker.** No script and no written procedure exists. `tracker/` has a `fly.toml` and a `Dockerfile`, so `fly deploy` from inside it builds and deploys.

## Configuration and secrets

| Where | What is there |
|---|---|
| `backend/fly.toml`, `[env]` | The AppView's plain settings: `PORT`, `TRACKER_URLS`, `INGEST_SEED_DIDS`, `PUBLIC_BASE_URL`, `BRIDGE_ENABLED` |
| Fly secrets on `tortok-api` | `DATABASE_URL`, `NODE_ENV`, `ALLOWED_ORIGINS`, `INSTANCE_DOMAIN`. Also `TURN_SECRET`, `JWT_SECRET` and `INSTANCE_NAME`, which no code reads: they are left from the relay and the legacy backend |
| `tracker/fly.toml` | The tracker's `PORT` |
| Root `.env` (from `.env.example`) | What the repo's scripts read: the test account's handle and app password for `seed-fixtures.mjs`, the Cloudflare account and token for `deploy-web.sh`, the R2 keys and bucket for `upload-test-clips.mjs` |
| `backend/.env` (from `backend/.env.example`) | A local backend's settings ([backend](backend.md#deployment-and-configuration)) |
| `tortok/.env.local` (from `.env.local.example`) | A developer's `EXPO_PUBLIC_*` overrides ([client](client.md#stack-and-build)) |

The secret names are as `fly secrets list` gave them on 2026-11-28. The three `.env` files are gitignored. A maintainer's root `.env` also holds credentials that no script reads and that are used by hand, such as the device rental's API key. The workflows use no repository secret, only the token GitHub gives each run.

## CI

| Workflow | Runs | What it does | Detail |
|---|---|---|---|
| `ci.yml` | Every pull request and every push to `main` | Four jobs. `backend`: typecheck and Jest against a Postgres 17 service. `client`: typecheck and Jest. `scripts`: the tests of the smoke check, the playback report and the site publisher. `docs`: the doc linter | [backend](backend.md#constraints), [client](client.md#testing) |
| `e2e.yml` | Pull requests and pushes to `main` that change the app, the backend, the test stack or its scripts; on demand | The Detox suite on an iOS simulator (`macos-26`) and an Android emulator (`ubuntu-latest` with KVM), each against its own [end-to-end stack](#local-stacks). A third job prunes `main`'s Gradle caches | [client](client.md#testing) |
| `smoke.yml` | Every 15 minutes; on demand | The read-only smoke check of production, and the check that production isn't behind `main`. Opens one issue for a failure and closes it after four passes | [backend](backend.md#deployment-and-configuration) |
| `perf-apk.yml` | On demand | Builds the perf APK and keeps it for 14 days | [client](client.md#testing) |
| `docs-site.yml` | Every pull request, again when it closes, and every push to `main` | Builds the docs as a site. Publishes `main`'s as the site, and a pull request's as a preview when it changes the docs, removing the preview otherwise | [The docs as a site](#the-docs-as-a-site) |

Nothing in CI builds or tests `tracker/`, `web/` or the app's web build. A pull request that changes only docs runs `ci.yml` and `docs-site.yml`.

## The docs as a site

`uv run docs/scripts/build-book.py` builds the docs as a site with [mdBook](https://rust-lang.github.io/mdBook/). It renders the diagrams first, with [d2](https://d2lang.com), because their SVGs aren't committed ([README](README.md#diagrams)). Both tools have to be installed. The site is `docs/` and three root files, `README.md`, `CLAUDE.md` and `CHANGELOG.md`, laid out as they are in the repo, with a sidebar made from the directory tree. The templates that `doctool.py new` copies are left out. The script writes the source mdBook reads to `.book/src` and the site to `.book/html`. `book.toml` names both, and both are gitignored.

The markdown is written to be read on GitHub, and two things make it work as a site unchanged:

- **`book.toml` turns mdBook's default preprocessors off.** With them, mdBook renders a `README.md` as `index.html` and leaves every link to one pointing at `README.html`. Without them a `README.md` is `README.html`, and the links hold as written.
- **The script gives a link that leaves the site somewhere to go.** A link to a directory goes to that directory's `README.md` when the site has it. Any other link to something the site doesn't hold, such as `LICENSE` or a script, goes to that file on GitHub. It finds links with `doctool.py`'s own functions, so the site and the linter read a link the same way.

After the build the script checks that every page was rendered and that every relative link in the site leads to a file. Either failing fails the build.

**Publishing.** `docs-site.yml` builds the site, and `docs/scripts/publish-site.sh` puts it on the `gh-pages` branch, which GitHub Pages serves at <https://robtaylor.github.io/tortok/>.

- **`main`'s docs are the site.** Every push to `main` builds them, and the site is the place to read the docs with their diagrams.
- **A pull request that changes `docs/`, `book.toml` or the workflow gets a preview**, at `https://robtaylor.github.io/tortok/pr-preview/pr-<number>/`. One comment on the pull request carries the link, and the header of every page names the pull request. The preview is removed when the pull request closes, and when a later push leaves it changing no docs.
- **A preview is built from the pull request merged into its base**, as every `pull_request` workflow's checkout is. Its links out to GitHub go to the pull request's branch.
- **A push that changes no docs publishes nothing**, to a pull request or to `main`. The build is the same, byte for byte, so the branch is left alone and Pages builds nothing. Pages serves a push that does change them a minute or so later.
- **The `gh-pages` branch is one commit.** Each publish replaces the branch, so it holds the site, the open previews and no history. When two runs publish at once, the push that lost is refused, and its run tries again on the newer branch.
- **Every run also removes the previews of closed pull requests**, the hundred most recently updated. A preview whose own removal failed, or never ran, goes with the next run.
- **A pull request from a fork gets no preview**, because its token can't push. Its site is still built, so a diagram that doesn't compile fails its run.
- **Serving the branch is a setting on the repository, not a file in it.** It was made on 2026-11-29, once the branch existed: `gh api -X POST repos/robtaylor/tortok/pages -f 'source[branch]=gh-pages' -f 'source[path]=/'`. Without it a preview's run fails saying so.
- **The workflow names the mdBook and d2 releases it downloads, and each file's checksum.** Moving to a newer one means changing its version and its checksum.

`docs/scripts/publish-site.test.mjs` tests the publishing against a bare repository in a temporary directory, with the colliding pushes among its cases. `npm run test:scripts` runs it, in CI's `scripts` job.

## Local stacks

Two scripts start a stack on the developer's machine. Both put the same three services on the same ports, so they can't run side by side.

| | `scripts/dev-up.sh` | `scripts/e2e-up.sh` |
|---|---|---|
| For | Working on the app with Metro | The Detox suite, locally and in CI |
| Backend, `:8080` | `npm run dev`, database `tortok` | Run from source, database `tortok_e2e`, dropped and made again each time |
| Tracker, `:8000` | `test-content/tracker.mjs` | The same |
| Content server, `:8090` | `test-content/seeder.mjs` | The same, and it also serves the HLS fixture |
| atproto network | The real one: Bluesky's Jetstream and `plc.directory` | A throwaway PLC on `:2582` and PDS on `:2583` (`test-network/start.mjs`); Jetstream pointed at a closed port |
| Content in the feed | None, unless `INGEST_SEED_DIDS` names an account | The five test clips, published to the test PDS, and one bridged post inserted by hand |
| Logs and PIDs | `/tmp/tortok-dev/` | `/tmp/tortok-e2e/` |
| Stopped with | `scripts/dev-down.sh` | `scripts/e2e-down.sh`, which leaves the database |

Both need a Postgres server on `localhost:5432` already running. `dev-up.sh` exits if there isn't one, and needs its `tortok` database made first (`createdb tortok`). It skips any service whose port is already in use, and it doesn't start Metro: that is `npm start` in `tortok/`. On an Android emulator `npm run android` reverses ports 8080 and 8090 to the host. It doesn't reverse 8000, the local tracker's port. On Android the Detox tests reverse all five of the end-to-end stack's ports themselves.

![The end-to-end stack: the app under Detox on a simulator or emulator, and the backend, Postgres, content server, tracker and test atproto network on the host](diagrams/e2e-stack.svg)

*The end-to-end stack. Nothing in it reaches production or Bluesky. Source: [`diagrams/e2e-stack.d2`](diagrams/e2e-stack.d2).*

## Scripts

Everything under `scripts/`, and the two generators in `test-content/`. The `npm run` names are the root `package.json`'s.

| Script | `npm run` | What it does |
|---|---|---|
| `dev-up.sh`, `dev-down.sh` | | Start and stop the development stack |
| `e2e-up.sh`, `e2e-down.sh` | | Start and stop the end-to-end stack |
| `e2e-android-dialogs.sh`, `e2e-android-dialogs.test.mjs` | `test:scripts` | Closes system error dialogs on the Android emulator before the end-to-end tests, and its tests |
| `ios-launch.sh` | | Runs `expo run:ios` on a booted simulator, asking which when several are |
| `deploy-backend.sh` | `deploy:backend` | Deploys the AppView from a clean `origin/main` and smoke-checks it |
| `deploy-web.sh` | `deploy:web` | Deploys `web/public/` to Cloudflare Pages |
| `upload-test-clips.mjs` | `upload:test-clips` | Puts the five test clips in the R2 bucket |
| `seed-fixtures.mjs` | `seed:fixtures` | Publishes the five test clips as records in the test account's repo |
| `lib/test-clips.mjs` | | The clip list and the torrent builder the two above and the content server share |
| `smoke.mjs`, `smoke.test.mjs` | `smoke`, `test:scripts` | The smoke check and its tests |
| `perf-apk.sh` | `perf:apk` | Builds the Android perf build |
| `playback-report.mjs`, `playback-report.test.mjs` | `playback:report`, `test:scripts` | Reads playback records out of a device log; its tests |
| `bsky-label-sampler.mjs` | | The tool of the [labels spike](decisions/spikes/bluesky-labels-on-bridged-video-posts.md): samples Bluesky's video posts and their labels |
| `jetstream-load.mjs` | | Measures what the bridge's Jetstream stream costs a machine (Phase 3 plan, 2.5D step 15) |
| `oauth-signup-spike.mjs` | | The tool of the [sign-up spike](decisions/spikes/creating-a-bluesky-account-inside-the-sign-in-flow.md) |
| `test-content/make-test-clips.sh` | | Cuts the five 20-second portrait clips from Big Buck Bunny |
| `test-content/make-hls-fixture.sh` | | Makes the HLS stream that stands in for a bridged Bluesky video |

The docs' own tools are in `docs/scripts/`: `doctool.py` and `render-diagrams.sh` ([README](README.md#diagrams)), and `build-book.py`, `publish-site.sh` and its tests ([The docs as a site](#the-docs-as-a-site)).

## Watching production

- **`/health`** on `appview.tortok.app` reports the database, both Jetstream streams' health, the bridge, and the commit the image was built from ([backend](backend.md#http-surface)).
- **The smoke check** runs every 15 minutes. A failure emails the repository owner and opens one issue labelled `smoke-failure`, which starts a scheduled Claude Code task that looks into it. That task has no access to Fly ([backend](backend.md#deployment-and-configuration)).
- **Logs.** `fly logs -a tortok-api` shows only the last 100 lines. Fly's Grafana at `fly-metrics.net` keeps days of them, searchable, under Explore with the VictoriaLogs source.
- **The database's disk.** `fly ssh console -a tortok-db -C "df -m /data"` shows the volume, and `fly checks list -a tortok-db` its health checks. Fly Postgres turns read-only at 90% full ([backend](backend.md#constraints)).
- **Reading the database** from the AppView's machine is described in [backend](backend.md#deployment-and-configuration).

Only the AppView is watched. Nothing checks the tracker beyond Fly's own `/stats` check.

## Constraints

- **Everything is in one region**, `lhr`, and the AppView and its database are one machine each.
- **Deploys are by hand**, from whoever has the Fly and Cloudflare credentials. Production can run behind `main`; the smoke workflow fails when it is a day behind on a backend commit.
- **Much of production's shape isn't in the repo.** Machine counts, Fly secrets, IP addresses, DNS and every Cloudflare setting live in those services. A rebuild from the repo alone would miss them; this doc and [backend](backend.md#deployment-and-configuration) are the record.
- **GitHub switches a scheduled workflow off** after 60 days with no activity in the repository. The smoke check would then stop without a failure.

## Implementation status

**Implemented:**

| Part | Where |
|---|---|
| AppView and Postgres on Fly, with blue-green deploys | `backend/fly.toml`, `backend/Dockerfile`, `scripts/deploy-backend.sh` |
| Tracker on Fly | `tracker/` |
| Content origin on R2 | `scripts/upload-test-clips.mjs` |
| The `tortok.app` site on Cloudflare Pages | `web/public/`, `scripts/deploy-web.sh` |
| CI on every pull request; end-to-end tests on both platforms | `.github/workflows/ci.yml`, `.github/workflows/e2e.yml` |
| The scheduled smoke check of production | `.github/workflows/smoke.yml`, `scripts/smoke.mjs` |
| Development and end-to-end stacks | `scripts/dev-up.sh`, `scripts/e2e-up.sh`, `test-network/`, `test-content/` |
| The docs as a site, and a preview for each pull request that changes them | `.github/workflows/docs-site.yml`, `docs/scripts/build-book.py`, `docs/scripts/render-diagrams.sh`, `docs/scripts/publish-site.sh`, `book.toml`; `docs/scripts/publish-site.test.mjs` |

**Deferred:**

| Part | Gap | Tracking |
|---|---|---|
| Staging, and promoting the image it passed | Production is the only environment and every deploy is a fresh build. Decision 0016 requires staging before public release. | [Environments plan](../plans/environments-staging-production-and-their-checks.md), WS3 |
| Deploys from CI | Nothing deploys on merge. | The same, WS3 |
| Schema rehearsal | Decision 0016's commitment 10 and Decision 0017's item 8 have a promotion first boot the candidate image against a restored production backup. There is no staging to boot it in, and nothing restores a backup. | [Environments plan](../plans/environments-staging-production-and-their-checks.md), WS4 |
| A second tracker region | Decision 0008 puts the tracker in two regions. Both machines are in `lhr`. | None yet |
| Deploy scripts and CI for the tracker and the site | Each is deployed by hand with no check before or after. | None yet |
| Leftover secrets | `TURN_SECRET`, `JWT_SECRET` and `INSTANCE_NAME` on `tortok-api` are read by nothing. | None yet |
| The database's image | `tortok-db` runs `postgres-flex` 17.2 and Fly offers 17.7. | None yet |
| A self-hosting guide | Decision 0017's item 5 asks for one, and Decision 0008's L4 for a seeder image others can run. Neither exists. | [federation](federation.md#implementation-status) |

## Decisions behind this

- [Decision 0008 — Seeder, storage, and CDN infrastructure](decisions/0008-seeder-storage-cdn.md) — R2 as the origin and tortok's own tracker on Fly.
- [Decision 0016 — Testing strategy](decisions/0016-testing-strategy-where-each-kind-of-test-lives.md) — two environments, one read-only smoke check, direct production deploys until public release.
- [Decision 0021 — End-to-end tests run on GitHub-hosted runners](decisions/0021-e2e-on-hosted-runners.md) — the throwaway stack each end-to-end job starts.
- [Decision 0027 — tortok runs no TURN relay](decisions/0027-tortok-runs-no-turn-relay.md) — why tortok runs no TURN relay, and no coturn.
- [Decision 0005 — Backend stays Node + TypeScript; evolves into an AppView](decisions/0005-backend-node-appview.md) — the one backend process this infrastructure serves.
