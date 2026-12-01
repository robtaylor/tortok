# <Area name>

One to three sentences in plain words: what this part of tortok is and what it's for. Explain a specialist term in a few words the first time it appears.

*This page gives the design: the parts, what each promises, and what the code can't tell you. For how a part works, read the source each section names. The reasons are in the [decisions](#decisions-behind-this) at the end, what isn't built yet is under [Implementation status](#implementation-status), and terms such as PDS and AppView are in the [glossary](../glossary.md).*

<!--
Rules for this doc:
- Design, not mechanics. A sentence stays if it would survive a refactor that keeps the design, or if it says something no file does. Steps, constants, field lists and settings are in the code: name the file, don't restate it.
- No incident history or dated observations: the reason for odd code goes in a comment beside that code.
- Every present-tense sentence is a claim about the code. Check it before writing it.
- No rationale ("we chose X because Y"): link to the decision instead.
- No dead history ("previously this used Z"): that's git log and decisions/archive/.
- Keep each section self-contained. Restate the subject rather than "as above".
- Overview first: "In short" gives the picture and the sections give the detail. See docs/prose-style.md.
- A new page goes in the table in docs/architecture/README.md and in docs/nav.toml, the site's sidebar.
-->

## In short

- **<A fact a newcomer needs before the detail>.** One or two plain sentences, with a link to the section that has the detail ([Component or concept](#component-or-concept)).
- **<Another>.** Four to eight of these. They are claims about the code too, so they move when it does.

## <Component or concept>

Lead with the main point: what this part is responsible for and what it promises the others. Name the source to read for how it does it (`src/<path>`). A decision link wherever a reader will ask "why?".

## <Component or concept>

(...)

## Constraints

What a contributor would get wrong without being told, and no file says: limits that span parts, and things set by hand outside the repo.

## Implementation status

**Implemented:** one or two lines saying what is built, and the directories it is in.

**Deferred:**

| Part | Gap | Tracking |
|---|---|---|
| <part> | <what's missing, specifically> | `docs/plans/<plan>.md`, issue #N |

## Decisions behind this

- [Decision NNNN — <title>](decisions/NNNN-<name>.md)
