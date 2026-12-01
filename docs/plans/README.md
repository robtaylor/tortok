# Plans

A plan says what is to be built next, and in what order. It is edited as the work lands, and moves to [`archive/`](archive/) once it is finished.

A plan doesn't say why a thing is built the way it is, or what the code does today. Those are in the [decision records](../architecture/decisions/README.md) and the [architecture pages](../architecture/README.md).

## Active

- [Phase 3: atproto integration](phase-3-atproto.md) is the plan for the current development phase. Its units up to 2.5 are done. Unit 3, publishing from the app, is next, and its scope isn't settled yet.
- [Release plan](release-plan.md) covers the launch: the three release stages, and what must be true before the first one opens.
- [Environments: staging and production](environments-staging-production-and-their-checks.md) covers how the backend is deployed and checked, and what a staging environment still needs.

## Finished

- [Phase 2: cross-platform P2P](archive/phase-2.md), closed on 2026-04-29.
- [Phase 0 punch list](archive/phase-0-punch-list.md), archived on 2026-11-04.

## Starting a plan

```sh
uv run docs/scripts/doctool.py new plan "<title>"
```

When a plan is finished, set its Status and move it with `uv run docs/scripts/doctool.py archive <file.md>`, which repoints every link to it.
