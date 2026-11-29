# Infrastructure and operations

This page says what tortok runs and where: production, the stacks a developer starts for development and tests, the checks a pull request runs, and where settings and secrets are kept. It also says how each piece is deployed and watched, so someone with the credentials can find and operate any of it. What each piece does is on its own page, linked from the tables here.

*This page describes the code as it is today. The reasons are in the [decisions](#decisions-behind-this) at the end, what isn't built yet is under [Implementation status](#implementation-status), and terms such as PDS and AppView are in the [glossary](../glossary.md).*

## In short

- **Production is five pieces on two hosts.** The AppView is the server that indexes posts and serves the feed. It runs on Fly.io, a host that runs containers as small virtual machines, in London, beside its Postgres database and the tracker, where viewers' apps find each other to share video. Video files come from the content origin, a bucket in Cloudflare's R2 file storage, and Cloudflare also serves the `tortok.app` site. [Production](#production) has the table.
- **Everything is deployed by hand.** A developer with the Fly and Cloudflare credentials runs a script or a `fly` command from their checkout. Nothing deploys when a pull request merges, so production can be behind `main`. [Production](#production) says how each piece is deployed.
- **Much of production isn't in the repo.** DNS, every Cloudflare setting, machine counts and Fly's secrets were set in those services. [Configuration and secrets](#configuration-and-secrets) says which setting lives where, and [Constraints](#constraints) what that means for a rebuild.
- **A pull request always runs `ci.yml`.** It typechecks and tests the backend and the app, tests the scripts, and checks the docs. A pull request that changes code also runs the end-to-end tests on an iOS simulator and an Android emulator. One that changes the docs also gets a preview of them. [CI](#ci) lists every workflow.
- **Two scripts start everything on a developer's machine.** `scripts/dev-up.sh` starts a backend, a tracker and a content server for working on the app. `scripts/e2e-up.sh` starts the same three beside throwaway account servers of its own, so the end-to-end tests reach nothing in production or on Bluesky. [Local stacks](#local-stacks) compares them.
- **Only the AppView is watched.** It reports its own health at `/health`. A smoke check, a short read-only test of what production serves, runs every 15 minutes and opens an issue when it fails. [Watching production](#watching-production) says where to look.
- **The docs build as a site.** `uv run docs/scripts/build-book.py` builds it, and a pull request that changes the docs gets it published as a preview. [The docs as a site](#the-docs-as-a-site) says how.

## Production

There is one environment, production. Every piece of it is deployed by hand from a developer's checkout, and no workflow deploys any of it.

The infrastructure's shape comes from [Decision 0008](decisions/0008-seeder-storage-cdn.md). The environments and the checks on them come from [Decision 0016](decisions/0016-testing-strategy-where-each-kind-of-test-lives.md).

![Production: a developer's checkout and GitHub Actions on the left, Cloudflare in the middle, Fly.io on the right](diagrams/deployment.svg)

*What runs where, and how it gets there. Solid arrows are requests at run time; dashed arrows are deploys and uploads made by hand. Source: [`diagrams/deployment.d2`](diagrams/deployment.d2).*

### The five pieces

Each piece's name links to the page that says what it does.

| Piece | What it is | Where it runs | Its files | Deployed with |
|---|---|---|---|---|
| [AppView](backend.md#deployment-and-configuration) | The server that indexes posts and serves the feed | Fly app `tortok-api`, region `lhr`; public as `appview.tortok.app` through Cloudflare's proxy | `backend/fly.toml`, `backend/Dockerfile` | `npm run deploy:backend` |
| [Postgres](backend.md#database) | The AppView's database | Fly Postgres app `tortok-db`, `lhr`; reached only on Fly's private network | none in the repo | `fly` commands, by hand |
| [Tracker](p2p-torrent.md#trackers-and-turn) | Where viewers' apps find each other to share video | Fly app `tortok-tracker`, `lhr` | `tracker/` | `fly deploy` from `tracker/` |
| [Content origin](p2p-torrent.md#content-origin-and-webseed) | Where video files are fetched from over HTTP | Cloudflare R2 bucket, served at `content.tortok.net` | none in the repo | `npm run upload:test-clips` puts the test clips in it |
| [The `tortok.app` site](auth-signup.md#the-tortokapp-site) | Three static files, one of which every sign-in depends on | Cloudflare Pages project `tortok-web` | `web/public/` | `npm run deploy:web` |

### On Fly.io

Fly runs each app as one or more machines, its name for a small virtual machine. This is what `fly status` and `fly ips list` gave on 2026-11-28:

- `tortok-api` has one machine, `shared-cpu-1x` with 512 MB, always on.
- `tortok-db` has one machine, 512 MB with a 3 GB volume, running `flyio/postgres-flex:17.2`. Fly offers an update to 17.7.
- `tortok-tracker` has two 256 MB machines, one started and one stopped. `fly.toml` stops idle machines and keeps one running.

### On Cloudflare

Cloudflare holds two zones, its name for a domain it manages:

- `tortok.app` has the site at the domain itself. It also has `appview.tortok.app`, a name Cloudflare proxies to the Fly app, with a cache rule for `/blob/*`.
- `tortok.net` has `content.tortok.net` on the R2 bucket.

None of this is in the repo. The DNS records, the Pages custom domain, the cache rule, the SSL mode, the bucket's domain and its CORS rule were all set in the dashboard or through the API. [backend](backend.md#deployment-and-configuration) records the AppView's settings and why Bot Fight Mode stays off.

### Deploying

The table of the five pieces names the command for each. Three of them need more said:

- **The AppView.** `npm run deploy:backend` deploys a clean checkout of `origin/main` and then smoke-checks production. [backend](backend.md#deployment-and-configuration) has the steps and how to roll back.
- **The site.** `scripts/deploy-web.sh` creates the Pages project `tortok-web` if there is none and uploads `web/public/` to its `main` branch with `wrangler`. It needs `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in the root `.env`. Binding `tortok.app` to the project is a one-time step in the dashboard, and the script prints the address for it every time it runs.
- **The tracker.** No script and no written procedure exists. `tracker/` has a `fly.toml` and a `Dockerfile`, so `fly deploy` from inside it builds and deploys.

## Configuration and secrets

Plain settings are in files in the repo. Secrets are in Fly, or in `.env` files that git ignores.

| Where | What is there |
|---|---|
| `backend/fly.toml`, `[env]` | The AppView's plain settings: `PORT`, `TRACKER_URLS`, `INGEST_SEED_DIDS`, `PUBLIC_BASE_URL`, `BRIDGE_ENABLED` |
| Fly secrets on `tortok-api` | `DATABASE_URL`, `NODE_ENV`, `ALLOWED_ORIGINS`, `INSTANCE_DOMAIN`. Also `TURN_SECRET`, `JWT_SECRET` and `INSTANCE_NAME`, which no code reads: they're left from the relay and the legacy backend |
| `tracker/fly.toml` | The tracker's `PORT` |
| Root `.env` (from `.env.example`) | What the repo's scripts read: the test account's handle and app password for `seed-fixtures.mjs`, the Cloudflare account and token for `deploy-web.sh`, the R2 keys and bucket for `upload-test-clips.mjs` |
| `backend/.env` (from `backend/.env.example`) | A local backend's settings ([backend](backend.md#deployment-and-configuration)) |
| `tortok/.env.local` (from `.env.local.example`) | A developer's `EXPO_PUBLIC_*` overrides ([client](client.md#stack-and-build)) |

Four things the table doesn't show:

- The secret names are as `fly secrets list` gave them on 2026-11-28.
- The three `.env` files are gitignored.
- A maintainer's root `.env` also holds credentials that no script reads and that are used by hand, such as the device rental's API key.
- The workflows use no repository secret, only the token GitHub gives each run.

## CI

Five workflows run in GitHub Actions. A pull request that changes only docs runs two of them, `ci.yml` and `docs-site.yml`. One that changes the app, the backend or the test stack runs `e2e.yml` as well.

| Workflow | Runs | What it does | Detail |
|---|---|---|---|
| `ci.yml` | Every pull request and every push to `main` | Four jobs, in the next table | [backend](backend.md#constraints), [client](client.md#testing) |
| `e2e.yml` | Pull requests and pushes to `main` that change the app, the backend, the test stack or its scripts; on demand | The end-to-end tests, a Detox suite that drives the app through its screens, on an iOS simulator (`macos-26`) and an Android emulator (`ubuntu-latest` with KVM). Each runs against its own [end-to-end stack](#local-stacks). A third job prunes `main`'s Gradle caches | [client](client.md#testing) |
| `smoke.yml` | Every 15 minutes; on demand | The read-only smoke check of production, and the check that production isn't behind `main`. Opens one issue for a failure and closes it after four passes | [backend](backend.md#deployment-and-configuration) |
| `perf-apk.yml` | On demand | Builds the perf APK, the Android build used to measure playback, and keeps it for 14 days | [client](client.md#testing) |
| `docs-site.yml` | Every pull request, again when it closes, and every push to `main` | Builds the docs as a site. Publishes `main`'s as the site, and a pull request's as a preview when it changes the docs, removing the preview otherwise | [The docs as a site](#the-docs-as-a-site) |

### What `ci.yml` runs

| Job | What it does |
|---|---|
| `backend` | Typecheck, and Jest against a Postgres 17 service |
| `client` | Typecheck and Jest |
| `scripts` | The tests of the smoke check, the playback report and the site publisher |
| `docs` | The doc linter, and a check that every page has its place in the docs site's sidebar |

### What CI doesn't cover

Nothing in CI builds or tests `tracker/`, `web/` or the app's web build.

## The docs as a site

`uv run docs/scripts/build-book.py` builds the docs as a site with [mdBook](https://rust-lang.github.io/mdBook/). It renders the diagrams first, with [d2](https://d2lang.com), because their SVGs aren't committed ([README](README.md#diagrams)). Both tools have to be installed. The site is `docs/` and three root files, `README.md`, `CLAUDE.md` and `CHANGELOG.md`, laid out as they are in the repo. The templates that `doctool.py new` copies are left out. The script writes the source mdBook reads to `.book/src` and the site to `.book/html`. `book.toml` names both, and both are gitignored.

**The sidebar is a reading order, not the directory tree.** `docs/nav.toml` lists it from top to bottom for someone new to tortok: what it is, how it works, each part in depth, the decisions, what comes next, and how to work on it. The sidebar opens with every directory folded, so all of it fits on a screen.

- **`docs/nav.toml` orders the site and doesn't choose what is in it.** A page is named there by its path, the three root files included.
- **A directory named there brings every page in it**, folded under its `README.md`. So a new decision, spike, plan, open problem or handoff needs no entry.
- **A page anywhere else needs a line there.** `uv run docs/scripts/build-book.py --check` fails, naming the page, when one is left out or listed twice. It needs neither tool, and `ci.yml`'s `docs` job runs it on every pull request. A build makes the same check before mdBook runs.
- **Under a directory, a long title is shortened.** The sidebar drops the kind of doc, which the heading above already names, and stops at the title's first dash, semicolon or bracket. "Decision 0013: Moderation strategy — atproto labelers, illegal-content floor, UK age-verification gate" is listed as "0013 Moderation strategy". The page keeps its whole title.
- **`[titles]` in `docs/nav.toml` names a page where neither title reads well.** The Phase 3 plan is listed as "Phase 3: atproto integration", for example. A path there that has no line in the sidebar fails the check, so an entry can't outlive its page.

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

Two scripts start a stack on the developer's machine: `dev-up.sh` for working on the app, and `e2e-up.sh` for the end-to-end tests. Both put the same three services on the same ports, so they can't run side by side.

The difference that matters is the atproto network, meaning the account servers and the event stream the backend reads posts from. The development stack reads the real one. The end-to-end stack brings its own, so its feed holds only what the stack puts there. In the table, the PLC is the directory that says where each account lives, a PDS is a server that holds accounts and their posts, and Jetstream is the stream of new records the backend reads.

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

### Before starting one

Both need a Postgres server on `localhost:5432` already running. `dev-up.sh` exits if there isn't one, and needs its `tortok` database made first (`createdb tortok`).

`dev-up.sh` skips any service whose port is already in use. It doesn't start Metro, the bundler that serves the app's JavaScript to a simulator or phone. That is `npm start` in `tortok/`.

### Ports on an Android emulator

An Android emulator's `localhost` is the emulator itself. A port on the host has to be reversed to it with `adb` before the app can reach it there.

- `npm run android`, in `tortok/`, reverses ports 8080 and 8090 to the host. It doesn't reverse 8000, the local tracker's port.
- The Detox tests on Android reverse all five of the end-to-end stack's ports themselves.

### The end-to-end stack

![The end-to-end stack: the app under Detox on a simulator or emulator, and the backend, Postgres, content server, tracker and test atproto network on the host](diagrams/e2e-stack.svg)

*The end-to-end stack. Nothing in it reaches production or Bluesky. Source: [`diagrams/e2e-stack.d2`](diagrams/e2e-stack.d2).*

## Scripts

This table lists everything under `scripts/`, and the two generators in `test-content/`. Where a script has an `npm run` name, it is the root `package.json`'s.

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

Only the AppView is watched. Nothing checks the tracker beyond Fly's own `/stats` check.

Two things report on the AppView:

- **`/health`** on `appview.tortok.app` reports the database, both Jetstream streams' health, the bridge, and the commit the image was built from ([backend](backend.md#http-surface)).
- **The smoke check** runs every 15 minutes. A failure emails the repository owner and opens one issue labelled `smoke-failure`, which starts a scheduled Claude Code task that looks into it. That task has no access to Fly ([backend](backend.md#deployment-and-configuration)).

The rest a person looks at by hand:

- **Logs.** `fly logs -a tortok-api` shows only the last 100 lines. Fly's Grafana at `fly-metrics.net` keeps days of them, searchable, under Explore with the VictoriaLogs source.
- **The database's disk.** `fly ssh console -a tortok-db -C "df -m /data"` shows the volume, and `fly checks list -a tortok-db` its health checks. Fly Postgres turns read-only at 90% full ([backend](backend.md#constraints)).
- **Reading the database** from the AppView's machine is described in [backend](backend.md#deployment-and-configuration).

## Constraints

- **Everything is in one region**, `lhr`, and the AppView and its database are one machine each.
- **Deploys are by hand**, from whoever has the Fly and Cloudflare credentials. Production can run behind `main`. The smoke workflow fails when it's a day behind on a backend commit.
- **Much of production's shape isn't in the repo.** Machine counts, Fly secrets, IP addresses, DNS and every Cloudflare setting live in those services. A rebuild from the repo alone would miss them. This page and [backend](backend.md#deployment-and-configuration) are the record.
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
