# Handoff — Bluesky bridge (Unit 2.5 done; playback checked on phones; the architecture docs next, then Unit 3)

**Created:** 2026-11-13
**Working tree:** clean (untracked `.DS_Store`, `.idea/`, `backend/.expo/` are not ours to touch; Critical context lists the local leftovers)
**Branch:** `main`

<!--
Reminder: a handoff is ephemeral. At resolution, everything below that
needs to outlive this file migrates into a docs/architecture/ (area doc, decision, spike) or
docs/plans/ home, and this file is then `git rm`'d in the same commit as the migration.

See docs/handoff-discipline.md for the migration table.
-->

This is the working note for the thread that built the Bluesky bridge,
the part of the backend that brings Bluesky's video posts into tortok's
feed, and switched it on in production. That work is finished and
deployed. The note stays open for what it left behind: the follow-ups
below, starting with the architecture docs and then Unit 3, publishing
from the app.

## Goal & next-up

**Goal of this session:** check the bridge in production after its
switch-on, do step 22 of [plan 2.5D](../plans/phase-3-atproto.md), the
integration tests, and finish 2.5E. All done: Unit 2.5 is closed, and the
Decision 0024 and 0025 builds are deployed (2026-11-20).

Production then stopped the bridge twice, and both causes are fixed and
deployed (follow-up 5 has the detail):

- From 2026-11-19 Jetstream left the bridge's connection open and silent
  for 26 hours. PR #57.
- From 2026-11-22 one Bluesky post with a NUL in its text held the stream
  for 36 hours. PR #58.

Since then, on 2026-11-27 and 28:

- The smoke check samples bridged items across authors, after one
  account's dead videos failed it (PR #64).
- Feed playback was measured on rented Android phones. Three fixes came
  out of it, and the [playback spike](../architecture/decisions/spikes/does-the-feed-start-quickly-and-play-smoothly-on-real-android-phones.md)
  resolved yes (PRs #65 to #71).
- Unit 3's groundwork was started, then paused on 2026-11-28 so that the
  architecture docs are finished first (follow-ups 1 and 2).

**Next session should pick up:**

1. **The architecture docs** (follow-up 1): to be finished before Unit 3
   goes further, decided 2026-11-28. Every area doc is written and was
   checked against the code again that day, with diagrams; two decisions
   are still Proposed. The check's findings in the code are follow-up 8.
2. **Unit 3's groundwork** (follow-up 2): paused with seven choices put
   and none answered. Nothing is built.
3. **The poller, where one failure still fails a whole batch**
   (follow-up 3): the one cause found is fixed; the shape wants a design.
4. **The database's growth** (follow-up 4): resized on 2026-11-24, which
   buys months; the design that stops the growth is still to do.
5. **Watch the bridge** (follow-up 5).
6. **The sign-up button**: one real sign-up, then Decision 0026
   (follow-up 6).
7. **Small things waiting on the project owner** (follow-up 7).

**Verification command:**

```sh
curl -s https://appview.tortok.app/health
# Expect: "ingest":"ok","bridge":"ok", and sha 455e0a2… or a later backend commit
fly logs -a tortok-api --no-tail | grep -E '\[(bridge|poller)\]' | tail -3
# Expect: [poller] checked=… lines every 15 s or so; no "stalled". One
# "resyncing" is a failure the stream recovered from; a run of them isn't.
# A "skipped" line names an event that kept failing: read why
gh run list --workflow smoke.yml --limit 3
# Expect: success
(cd backend && npx jest) # Expect: 187 passed
npm run test:scripts     # Expect: 47 passed
(cd tortok && npx jest)  # Expect: 58 passed
```

## Done this session

| Commit | Subject | Notes |
|---|---|---|
| `250e025` (PR #50) | the Bluesky bridge end to end; an excluded author loses every post [step 22] | `bskyBridge.test.ts`; the poller and firehose now delete every bridged row of an excluded author. Deployed 2026-11-13 |
| (PR #51) | `federation.md` and `auth-signup.md` written in full [2.5E step 19] | each claim checked against the code |
| (PR #51) | the end-to-end run [2.5E step 18] | recorded under step 18 in the plan; no code change |
| (PR #51) | Unit 2.5 closed [2.5E steps 20 and 21] | the `unit-2.5-attempt-1` tag stays; Decision 0023 is Accepted (partial); phase status in `CLAUDE.md` and the plan |
| `f13e034` (PR #54; decided in PR #52) | Decision 0024: the bridge keeps only posts it still re-reads | a bridged post is deleted at 30 days, ages count from indexing, an excluded author is re-read at their next post. Deployed 2026-11-20 |
| `a211f48` (PR #55) | Decision 0025: the feed leaves out a bridged post whose check is overdue | a post is served only while its check is under a day late, so a stopped poller or the off switch empties the feed of bridged posts within two days. Deployed 2026-11-20 |
| `a57b1a0` (PR #56) | Decision 0026 proposed, with its spike | a "Create a Bluesky account" button; one spike step left (follow-up 6) |
| `d73593a` (PR #57) | a silent or flooding Jetstream socket no longer stalls the stream or loses events | found by the deploy; see follow-up 5. Deployed 2026-11-20 |
| `08dcaec` (PR #58) | one event that can't be handled no longer holds a Jetstream stream | an event that fails three times running with the database up is skipped; NULs dropped where network JSON is parsed; reconnects back off unless the socket worked. Deployed 2026-11-24 |
| `455e0a2` (PR #60) | the poller's AppView requests are sized to fit | a full batch of long addresses got 414 every time and blocked every other check; deleting the post a failing batch fails on was tried first and dropped (follow-up 3). Deployed 2026-11-24 |
| (no commit) | Bot Fight Mode switched off for `tortok.app` | it challenged GitHub's runners, so every scheduled smoke run failed; a manual run passed afterwards. `backend.md` Constraints says why it stays off |
| `8e06d04` (PR #62) | a failing smoke check opens one issue for the incident | the issue starts the production watch (follow-up 5) |
| `13e4256` (PR #64) | the smoke check samples bridged items across authors, from the 50 newest | one account's dead videos had failed it (issue #63); a dead video is a warning unless no sampled author's video plays |
| `3fa8ad4` (PR #65) | a playback record per video, and a build for measuring it on real phones | `npm run perf:apk` and `npm run playback:report`; `client.md`, Testing |
| `3803a84` (PR #67) | native posts play on an Android phone that has a proxy | the player skips any proxy for the app's own bridge; an `expo-video` patch, built from source |
| `f0b5d38` (PR #68) | on Android a native post is fetched from the bridge once | the player caches it; the bridge logs what it served |
| `5a3abe9` (PR #69) | the bridge writes 16 KB at a time and waits for each write | with PR #68, native posts on a Moto G22 start in 0.5 s at the median, down from 3.0 s |
| `7b768a2` (PR #70) | the next bridged post loads while the one before it plays | a bridged post swiped forward to shows in about 0.1 s |
| (PRs #66 and #71) | the playback spike's findings, and its resolution | resolved yes on 2026-11-28; Q3 and iOS were left out |

## Open follow-ups (priority-ordered)

### 1. The architecture docs, before Unit 3 (docs, small now)

Decided 2026-11-28: the architecture docs are finished before Unit 3
goes further. What "finished" covers wasn't listed. A check of
`docs/architecture/` that day found four things unfinished.

Done, in PR #72 (open on 2026-11-28): `moderation.md` and
`monetization.md` were stubs and are written in full. Two things the
moderation write-up found bear on Unit 3:

- Nothing enforces Decision 0013's rule that sign-up stays with the team
  until its launch criteria are met. Any account signs in and any
  account's records are indexed. The limit today is that the app can't
  publish, and Unit 3 removes it.
- An operator has no way to keep a native post out of the feed. A row
  deleted by hand comes back at the next boot's backfill.

It also found that the Phase 3 plan says `release-plan.md` tracks the
default labeler subscriptions as a Beta criterion, and the release plan
doesn't list it. Neither plan was changed.

Done on 2026-11-28, in the pull request that follows #72: every area doc
was checked against the code again, claim by claim, and corrected. A new
area doc, [`infrastructure.md`](../architecture/infrastructure.md), maps
what runs where, the deploys, secrets, CI, the local stacks and the
scripts. Twelve diagrams in D2 are embedded in the area docs and indexed
in the architecture README. What the check found in the code, and didn't
fix, is follow-up 8.

Done after that, in a pull request of its own at the top of the stack: the
rest of the docs tree was checked against the code. Four decisions went
from Accepted to Accepted (partial), and Status lines gained links to the
records that revise them. What is and isn't built stays in the area docs'
Implementation status, which gained the rows it lacked. The open problems
lost what later decisions and code had overtaken, the Phase 3 plan records
Unit 3's unsettled scope and lists the work no unit holds, and the release
plan carries Decision 0013's launch criteria. Decision 0018's body, still
Proposed, was brought in line with the code so that it can be accepted as
it stands.

Left:

- Decision 0018 is still Proposed, and the code follows all four of its
  items: one MP4 per video on R2 as the webseed, no seeder in
  `backend/src`, no seeder image. Accepting it is the project owner's
  call, asked on 2026-11-28. On acceptance its status becomes plain
  Accepted, and these follow: the index row, the Status lines of
  Decisions 0008 and 0009, and the "(proposed)" markers in
  `p2p-torrent.md` and the architecture README.
- Three conflicts between docs that only a decision settles. Decision
  0013 keeps sign-up invite-only until eight launch criteria hold, and
  the release plan has no invite-only phase (`release-plan.md`, Beta
  launch criteria). `view-counting.md` leans to clients reporting what
  was watched, and `feed-ranking.md` to none of it leaving the device.
  Decisions 0011 and 0012 put the payout Lexicon in Phase 3, and the
  open problem and the area doc put it in Phase 4.
- No plan exists for Phase 4, though area docs track rows to it.
- Decision 0026 is Proposed and waits on follow-up 6.
- The architecture README's remaining follow-up, proposing the
  open-problem kind upstream, isn't started.

### 2. Unit 3's groundwork, paused (seven choices to make, large)

Paused on 2026-11-28 for follow-up 1. Nothing is built and no choice is
made.

The plan's Unit 3 covers the record and its blobs. Four things it
doesn't mention are missing from the code:

- Choosing a video. The Record tab is a placeholder, and
  `tortok/package.json` has no picker, camera or encoder package.
- Getting the file to the content origin. The backend only reads. The
  test clips reached R2 through a script that holds the bucket's
  credentials.
- Encoding. Phone videos are often HEVC, 4K and high-bitrate. Playback
  wants one H.264 MP4 laid out for fast start.
- Making the torrent on the phone, which is where piece size comes in.

The choices put on 2026-11-28, each with the recommendation given. None
is answered:

1. Scope: pick a video from the library, with no camera in the app.
2. Encoding happens on the phone. The other option is a transcoding
   worker, which costs compute and a longer wait to publish.
3. Upload: the app asks the backend for a one-time upload address into
   R2, and the backend checks an atproto service token against a team
   allowlist. This is a new public endpoint.
4. Content key: `/v/<infohash>/video.mp4`, with the bytes checked
   against the torrent before the file is served.
5. Piece size: one fixed size for every video. 128 KB was proposed, to
   be confirmed on the phones with one clip at 16, 64, 128 and 256 KB.
6. Limits: 10 minutes, 720p, about 2.5 Mbit/s, H.264 with AAC.
7. A feed rule that keeps a native post visible. About 2.2 bridged posts
   a minute reached the feed on 2026-11-27, and its first page is 10
   items.

Choices 4 and 5 are the two that
[`cross-deployment-transport.md`](../architecture/open-problems/cross-deployment-transport.md)
holds open. Also asked and not answered: whether four test posts may be
published from the dev account to production for the piece-size test.

Encoder research, read from the packages' source and docs on
2026-11-28. Nothing was built:

- `expo-image-picker` returns a video's address, size, dimensions and
  duration. It doesn't re-encode on Android, and on iOS only to fixed
  presets with no bitrate setting.
- `react-native-compressor` 2.x fits best: H.264 on both platforms, a
  target bitrate and a longest edge, MIT. It needs
  `compressionMethod: 'manual'`, because `'auto'` ignores the bitrate.
- `@bsky.app/video-compressor` is the fallback. It holds the bitrate
  more strictly and converts HDR, but its Android output isn't laid out
  for fast start.
- FFmpeg builds are out: `ffmpeg-kit` is retired, and the forks are
  single-maintainer binaries.
- The app has to check four things the recommended package doesn't
  promise. Fast start on Android, where a failed rewrite is silent. The
  audio codec, since Android copies the source's. The real bitrate,
  which is a target. Length, where the 10-minute rule has to come from
  the picker's duration.
- Not confirmed: that either package builds on Expo 54 and React Native
  0.81, how fast encoding is on a slow phone, and what the recommended
  package does with HDR. A short build spike on the phones would settle
  these.

Read from the code that day: WebTorrent opens at most four connections
to a webseed (`maxWebConns`), and the record allows 600,000 ms and 1 MB
each for the thumbnail and torrent blobs. From the spike: a Moto G22
passes about 4 Mbit/s through the bridge, and no torrent with pieces
over 16 KB has played on a phone. `bsky.social`'s own blob limit is
still to confirm, as the plan says.

The TestMu plan is billed monthly from 2026-11-27, and the piece-size
test wants those phones.

### 3. The poller: one failure still fails a whole batch (a design, medium)

The poller takes the 25 longest-due posts, and a batch that throws stays
due. One that fails every time is retried for ever, and no post behind it
is checked again. `/health` says `stalled` after four failures and the
feed drops the unchecked posts within two days, but unlike the stream's
case nothing ages the cause out (`backend.md`, Deferred).

The one cause found is fixed in PR #60: Bluesky's AppView answers 414 to
a request URL past about 8,000 characters, and 25 posts with
512-character record keys make one of 14,780. The requests are now sized
to fit. No such post was in production.

What is left is the shape, not a known trigger:

- A failed `getProfiles`, or one author's row the database refuses, fails
  the whole batch.
- No post has a retry time of its own, so whatever fails stays at the
  head of the queue.

Tried on 2026-11-24 and dropped: checking a failing batch in halves and
deleting the post that fails alone. Review ran it, and it deletes good
posts:

- With `getProfiles` failing and `getPosts` working, the posts of authors
  due a re-read fail alone, and go.
- Against an AppView failing 30% of its requests it deleted seven good
  posts in twelve simulated hours, with `/health` saying ok.
- A deleted post doesn't come back. Decision 0025 turned down deleting
  unread posts for the same reason.

The direction that review pointed to, not built:

- A retry time per post, in its own column, that orders the queue and
  doubles with each failure. `bridge_next_check_at` stays as it is, so
  the feed's rule (Decision 0025) still holds, and a post is only ever
  deleted by age.
- `refreshAuthors` taking a failure per author: those authors stay
  unread and their posts unchecked this round, and everyone else is
  checked.

It changes the queue's order and adds a column, so it wants a plan entry
before code. Two smaller things of the same kind: native ingest's
backfill stops at a record whose insert fails, so that account's
backfill stops there at every boot; and a subscription with no saved
cursor doesn't retry a failed event, because it reconnects at the live
end.

One more for the same design, found on 2026-11-27: the bridge qualifies
posts whose video Bluesky doesn't serve, because the AppView returns
them like any other. One account had 134 qualified posts and none of
that day's sampled ones played (`backend.md`, Deferred). The poller
already visits every post, so fetching the playlist there, or before a
post qualifies, is where a check would go. It is a request to
`video.bsky.app` per post, so it wants the same plan entry.

### 4. The database grows with the bridge (resized; a design left)

`backend.md` (Constraints) has the facts. In short:

- `tortok-db` was resized on 2026-11-24, from 256 MB and a 1 GB volume to
  512 MB and 3 GB. The database (302 MB) now fits in memory, and the
  volume is 15% full. Before, Fly's health check for it failed on I/O
  wait a few times an hour, and the volume was filling at about 20 MB a
  day towards the 90% at which Fly Postgres turns read-only.
- That buys months. `posts` levels off 30 days after switch-on
  (2026-12-13); `bridge_authors` and `labels` never do.
- The cause of most of the writing: every check rewrites the whole
  `posts` row and an entry in each of its indexes, because
  `bridge_next_check_at` is indexed. 2.8 million such updates in eight
  days.

What to look at: `fly ssh console -a tortok-db -C "df -m /data"` now and
then (415 MB used on 2026-11-24), and `fly checks list -a tortok-db`.

Left to build: a narrow table for the poller's queue, so a check stops
rewriting the `posts` row; and pruning `bridge_authors` rows with no
posts and `labels` for subjects no longer held. It belongs with
follow-up 3's retry time per post: both change the poller's queue.

### 5. Watch the bridge in production (ongoing, small)

What happened, in order. `backend.md` (atproto ingest) and the CHANGELOG
hold what lasts of it.

The silent connection, 2026-11-19 and 20:

- Jetstream closed the bridge's socket at 16:10 UTC on the 19th. The
  client reconnected, got its 5-second rewind, and then nothing: the
  connection stayed open and silent for 26 hours. Native ingest, on its
  own socket, was fine.
- The first restart replayed the gap faster than the bridge could take
  it. The client reconnected every two seconds and lost 25 to 45 percent
  of the events it replayed, so the bridge was switched off on the
  machine for an hour (`fly machine update --env BRIDGE_ENABLED=false`).
- With PR #57 deployed, the cursor was put back to the stall point and
  the gap replayed again: 29 hours of posts in 2 hours 7 minutes, with
  no queue overflow. The hours that had been missing now hold what the
  same hours held on the three days before (17:00 on the 19th: 1,784,
  against 1,562, 1,847 and 1,735; the first replay had left 1,026).
- The replay left 35,000 posts waiting for their first check, and the
  feed ran hours behind until the poller had worked through them, two
  hours after the replay ended.

The post that couldn't be stored, 2026-11-22 to 24:

- At 12:18 UTC on the 22nd a Bluesky post with a NUL in its text made
  Postgres refuse the insert. The bridge tried that one event 83,615
  times, a connection every second and a half, and indexed nothing.
- At 00:30 UTC on the 24th Jetstream no longer held the event, and the
  bridge went on by itself. It replayed the 36 hours in 47 minutes. The
  12 minutes that had aged out with the event (12:18 to 12:30 on the
  22nd) are lost.
- The smoke check failed all 139 runs in that stretch with `bridge is
  stalled`. Nothing acted on it: the alert was an email to the repository
  owner, and no session was running. Since 2026-11-24 a failing check
  opens one issue labelled `smoke-failure`, and that starts a Claude Code
  scheduled task ("tortok production watch", in the owner's claude.ai
  account) which looks into it and comments on the issue. The same task
  runs daily at 07:00 UTC. It has no access to Fly.
- PR #58 fixed it on the 24th.

What to look at, and what isn't covered yet:

- **Old logs.** `fly logs` shows only the last 100 lines. Fly's Grafana
  (`fly-metrics.net`, Explore, the VictoriaLogs source) keeps days of
  them, searchable; that is where the NUL was found.
- A `skipped` line in the log names an event the stream gave up on after
  three failures. More than 20 in an hour and the stream stops and says
  `stalled`: then the fault is in the service.
- `/health` reports `ingest` and `bridge`, and the smoke check fails when
  either is `stalled`. It passes `bridge: off`: nothing compares the
  machine's `BRIDGE_ENABLED` with `fly.toml`. A deploy resets it from
  `fly.toml`.
- Jetstream holds about 36 hours of events (36.3 measured on 2026-11-20;
  the second stall outlasted it by 12 minutes). A stall left longer
  loses posts for good.
- A `Query read timeout` or `connection timeout` in the log. One query
  timed out during the first replay and four connection attempts in the
  35 hours after it; each cost the stream about 2 s. They go with the
  database's I/O pressure (follow-up 4).
- On 2026-11-24 the bridge held 224,740 posts, 41,000 of them served,
  and about 26,000 from each day.
- Off switch: `BRIDGE_ENABLED = "false"` in `backend/fly.toml`, then
  deploy.

Drop this item once the bridge has run cleanly for a while.

### 6. A "Create a Bluesky account" button (a spike step, then a decision)

[Decision 0026](../architecture/decisions/0026-the-sign-in-screen-offers-to-create-a-bluesky-account.md)
is Proposed: the login screen opens Bluesky's sign-up inside the OAuth
flow (`prompt=create`) and the person comes back signed in. Its
[spike](../architecture/decisions/spikes/creating-a-bluesky-account-inside-the-sign-in-flow.md)
is Open with one step left, Q3b: a real sign-up on `bsky.social`, which a
person has to type.

```sh
SPIKE_OPEN=1 node scripts/oauth-signup-spike.mjs loopback
# Opens Bluesky's sign-up in the browser. Finish it there.
# Expect: "signed in: did=… handle=….bsky.social"
```

Then: record the result in the spike, resolve it, accept or rewrite
Decision 0026, and add the build to the Phase 3 plan. When it is built
(before Beta or after Unit 3) is not decided.

### 7. Small things waiting on the project owner

Each was raised and has no answer yet:

- Protecting `main`, which is a repository setting.
- Allowing `appview.tortok.app` in the cloud environment the production
  watch runs in, so the watch can read `/health`.
- Asking TestMu support to switch on "Advance App Profiling". Their docs
  say it is enabled per account.
- Accepting Decision 0018 (follow-up 1), and the test posts (follow-up 2).

### 8. What the docs check found in the code (none fixed, each small)

Found on 2026-11-28 while checking the area docs against the code. Each
is written down in the area doc named, under Constraints or Implementation
status. None is fixed, and each wants a decision or a small pull request:

- **tortok runs no TURN relay**
  ([Decision 0027](../architecture/decisions/0027-tortok-runs-no-turn-relay.md),
  2026-11-28). The coturn image, the Fly app, the credentials route and
  the smoke check's test of it are removed. Left: the app is to name its
  own STUN servers, Cloudflare's among them (item 3, a few lines and a
  test); and after the removal is deployed, `TURN_SECRET` can come off
  `tortok-api` with the two other leftover secrets (`p2p-torrent.md`,
  Trackers and TURN; `infrastructure.md`, Deferred).
- **The smoke check tests no native post in production.** It takes its
  items from the 50 newest, and all 50 are bridged, so the `.torrent`,
  webseed and piece checks run on nothing and pass (`backend.md`,
  Deferred). Unit 3 will publish native posts into the same flood.
- **The seeding gate is lost after a trip to the background.** A phone on
  mobile data or low battery then holds a torrent for every video
  watched. The byte budget also counts 2 MiB a second, so a phone holds
  three test clips, not five. Read from the code, not reproduced; no test
  covers `seedPolicy.ts` (`p2p-torrent.md`, Client seeding policy).
- **A native record dated in the future sits at the top of the feed**,
  and any atproto client can write one today (`backend.md`, Constraints;
  `moderation.md`).
- **The app doesn't check a `.torrent` against the record's `infoHash`**,
  which Decision 0020 item 2 asks for (`p2p-torrent.md`, Implementation
  status).
- **Blobs can't be loaded as images from another web origin**, because
  `helmet`'s default `Cross-Origin-Resource-Policy: same-origin` is on
  them. It matters when the web build is hosted (`backend.md`,
  Constraints).
- **On web the torrent engine starts all the same**, through prefetch and
  the seeding policy, and what it adds is never removed. Web sign-in also
  looks unable to finish. Neither was watched in a browser (`client.md`,
  Web; `auth-signup.md`, Deferred).
- **Leftovers in production:** the secrets `JWT_SECRET` and
  `INSTANCE_NAME` on `tortok-api`, which nothing reads, and a Postgres
  image update Fly offers (`infrastructure.md`, Deferred).

## Critical context

- **Rented phones** (TestMu AI, once LambdaTest). The account holds one
  build, `tortok-perf-warm2.apk`, and its API keys are in the repo's
  `.env`. No doc says how a session is driven. Start one at
  `applive.lambdatest.com/app`. A swipe needs stepped pointer and mouse
  events on the stream's `video` element. In Device Logs, pick the app
  and type the text filter before the lines arrive, because the filter
  shows only later lines. End with "End Session", then "Save & End
  Session". The phones send the app's HTTP through the rental's proxy,
  loopback included.
- **Local leftovers.** `tortok/android/build/perf-tmp` (43 MB) is the
  perf build's Metro cache. About twenty local branches belong to
  rebase-merged pull requests, which git lists as unmerged; they weren't
  checked one by one.
- **Local iOS Detox doesn't build on this Mac**: the Pods are out of step with
  the lockfile (`RNReanimated`/`RNWorklets` sources missing). It needs
  `npx expo prebuild` in `tortok/`, not yet run. CI's Detox is the
  authoritative run meanwhile. `npm ci` was run in the repo root and
  `tortok/`, and `tortok/ios/.xcode.env.local` now points at
  `/opt/homebrew/bin/node`.
- **The e2e build installed on the iPhone 17 Pro simulator is stale.** It
  was built 2026-11-13 01:24, a minute before that `npm ci` re-applied the
  `bittorrent-tracker` patch, so it crashes (`Cannot read property
  'protocol' of undefined`) when it first adds a torrent with a `ws://`
  tracker, which is the local backend's default. Start the backend with
  `TRACKER_URLS=wss://tortok-tracker.fly.dev` to use that build, or rebuild.
- **Backend tests that touch the DB must import `../db` dynamically, after
  `createTestDb()`**. A static import once truncated the dev DB; the Jest
  guard in `db/index.ts` now fails such a test instead.
- **Submit handlers read the event's text**, not component state
  (`e.nativeEvent.text`): Detox's `replaceText` + `tapReturnKey` beats the
  re-render. `tortok/e2e/helpers.ts` `fill` says so.

## References

- [`phase-3-atproto.md`](../plans/phase-3-atproto.md) — Unit 2.5 (the open note under step 22) and Unit 3
- [`backend.md`](../architecture/backend.md) — the bridge as built, its tests, the public domain and the smoke check
- [`infrastructure.md`](../architecture/infrastructure.md) — what runs where, and how to watch production
- [`federation.md`](../architecture/federation.md), [`auth-signup.md`](../architecture/auth-signup.md) — written in full this session
- [Decision 0023](../architecture/decisions/0023-bridged-bluesky-posts-what-the-v1-bridge-indexes.md), [Decision 0010](../architecture/decisions/0010-bluesky-video-bridge.md)
- [The playback spike](../architecture/decisions/spikes/does-the-feed-start-quickly-and-play-smoothly-on-real-android-phones.md) and [`client.md`](../architecture/client.md) (Testing) — the phone measurements and the build that makes them
- [`cross-deployment-transport.md`](../architecture/open-problems/cross-deployment-transport.md) — piece size and the content key layout, open until Unit 3

## Migration note

- Follow-up 1 → the area docs hold what was written. The two findings
  for Unit 3 are in `moderation.md` (Deferred) and belong in Unit 3's
  scope when it is confirmed.
- Follow-up 2 → the choices become a decision record, which also closes
  the two items `cross-deployment-transport.md` holds open. The encoder
  question becomes a spike. The plan's Unit 3 gains the four missing
  pieces once its scope is confirmed.
- Follow-up 3 → `backend.md` has it under Deferred, with why deleting
  was dropped; the design wants a plan entry in the Phase 3 plan.
- Follow-up 4 → `backend.md` (Constraints and Deferred) has the facts
  and the resize. The design part wants a plan entry, or a decision if
  the queue moves to its own table.
- Follow-up 5 → both incidents and their fixes are in `backend.md` and
  the CHANGELOG; the counts are a snapshot and go with the handoff.
- Follow-up 6 → the spike record and Decision 0026 hold it; once the
  decision is accepted, the Phase 3 plan gets the build as a unit.
- Follow-up 7 → nothing to migrate; each item goes when it is answered.
- Follow-up 8 → each finding is already in its area doc. An item goes
  from this list when it is fixed or given a plan entry.
- Critical context: the two iOS notes go when prebuild is run; the test
  notes are already in code comments; the rented-phone notes go to
  `client.md` (Testing) at the next phone run.
- Then `git rm docs/handoffs/bluesky-bridge-handoff.md`, once the bridge
  has run cleanly for a few days, the sign-up step is done or
  rescheduled, and follow-up 2 has its homes.
