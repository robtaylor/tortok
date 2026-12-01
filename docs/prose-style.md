# Prose style

House style for this project's prose: the architecture pages, decision records, plans, guides and pull request descriptions. It has one aim, that a reader who wasn't there when the work was done can follow it. How the docs are *structured* (the split into reference, decision and spike, and the three kinds of claim) is in `docs/architecture/decisions/README.md`. This page is about the writing.

Write for an engineer of any level of experience who hasn't seen the conversation, ticket or session the writing came from, and who may know neither the AT Protocol nor BitTorrent.

## Open with the subject and its purpose

Start every page, and every pull request description, by saying what it's about and why it exists, in one to three sentences. Name the system, feature or problem plainly. A reader should know from the opening whether to keep reading.

- When the background lives somewhere else, link to it. Don't restate it.
- The body supports what the opening set up. What doesn't belong to it goes on another page.

A pull request that opens "Renamed `fetchFeed` and added a retry" leaves the reader guessing. Open with the subject: "The feed shows an error when the AppView takes over five seconds to answer. This retries once before giving up."

## Overview first, detail after

A reader should be able to stop after the first screen and still have the picture, then go deeper only where they need to.

- An architecture page opens with its intro, then `## In short`: four to eight bullets, each a plain sentence or two, each linking to the section that has the detail. Its main diagram follows.
- The project's name is TorTok. Lowercase `tortok` is for identifiers only: paths, domains, package and app names, Lexicon names.
- An architecture page gives the design and leaves the mechanics to the code. A sentence stays if it would survive a refactor that keeps the design, or if it says something no file does.
- A section leads with its main point, and so does a paragraph.
- Keep a paragraph to one idea, two to five sentences. A bullet that has grown into a paragraph becomes a sub-section.
- Parallel items go in a list or a table: settings, status codes, thresholds.

## Say where things stand

A document describes how things are. Leave out the path that led there: the order of events in a session, the questions asked on the way, what was tried and dropped, what was corrected.

Keep history only where the reader needs it, such as why an obvious alternative isn't used, or why a mechanism that looks odd exists. Then keep it to a sentence or two, beside the thing it explains.

When you change a page, edit it so that it reads as one piece. Put the new content where it belongs, rewrite what sits next to it to fit, and remove what the change makes redundant. Don't append an "Update:" section, and don't write "now also", "as discussed" or "per review feedback".

## Plain words

Describe what happens in words an engineer from another field would know. When a specialist term can't be avoided, explain it in a few words where the page first uses it. The [glossary](glossary.md) has the longer explanation.

Avoid shorthand that only some engineers use, and terms turned into odd verbs:

| Instead of | Write |
|---|---|
| "load-bearing" | "required", or say what depends on it |
| "this is a no-op when the list is empty" | "this does nothing when the list is empty" |
| "a footgun" | "easy to misuse" |
| "blast radius" | "what is affected" |
| "refcounted" | "counts who holds it" |
| "TTL" | "how long it is kept" |

A light tone is welcome. An expression most people know, like "rabbit hole" or "moving parts", is fine. If a phrase would send a reader off to look it up, rephrase it.

## Voice

Be direct and have opinions. State the point first, then support it. Use specific names and numbers, not vague claims (`BATCH_SIZE = 1024`, not "a fixed batch size"). Trust the reader to see what matters without labels like "significant" or "important".

Write to be understood by a non-native speaker and by a model reading a single retrieved section. Keep each section self-contained and restate its subject rather than leaning on "as described above".

## Respect the work

The people who read and write this code care that their work means something. Let that show in how you write about it.

- **Say why a change matters beyond the diff.** "Adds a retry to the feed request" is the change. "So a slow AppView no longer shows a viewer an error" is why it matters.
- **Be respectful about existing code.** Code that looks wrong today was usually a reasonable answer to the constraints of its time. Say what needs to change and why, without disparaging the earlier work or whoever wrote it.
- **Acknowledge good work specifically, and rarely.** When a change or an earlier design gets something right, say what and why in one sentence. Generic praise reads as filler, and frequent praise loses its meaning.

## Claims track the code

A present-tense sentence in a reference doc is a verifiable claim about the code. Check it before writing it, and keep it current when the code moves. Rationale is past-tense and lives in decision records, which don't get rewritten when the code changes. That split is the point of the layout.

## Sentences

- Use contractions: "it's", "don't", "won't".
- Vary sentence and paragraph length. Don't write uniform blocks.
- **Avoid mid-sentence interjections.** Don't bracket a qualifier inside a sentence with paired dashes or parentheses. Promote it to its own sentence or move it to the end. Write "Only X-capable partitions run the X-aware kernel. After reset, under 5% are X-capable." Not "partitions — typically under 5% after reset — run the kernel".
- A single dash introducing an appositive or definition is fine: "a hierarchical binary tree — the boomerang". Keep it at the end of a clause, not the middle of one.

## Lists

Bold-term definition lists suit a genuine enumeration where the reader should weigh each item:

> - **Parser** reads structural Verilog into a flat netlist.
> - **Mapper** rewrites logic to one uniform node type.

Use them when the terms are the subject. Don't use them to avoid writing a paragraph, and don't pad a two-item list into bullets.

## Banned words and tics

These are the most flagged AI-writing markers. Don't use them:

delve, dive into, navigate (figurative), underscore, bolster, foster, harness (figurative), leverage, unpack (figurative), shed light on, pave the way, pivotal, groundbreaking, cutting-edge, transformative, game-changing, seamless, intricate, multifaceted, holistic, testament, landscape (figurative), realm.

And these structures, which mimic insight without providing it:

- "It's not just X — it's Y" / "Not only X, but Y"
- "This isn't about X. It's about Y."
- "It's important / worth noting that…", "At its core…", "When it comes to…"
- Opening with a sweeping statement about the field, or closing with an inspirational wrap-up. Start and end on substance.

## Before committing a doc

1. Read the opening alone. Does it say what the page is about and why it exists?
2. Read it aloud. Does a sentence sound like a press release or a marketing page? Rewrite it.
3. Are you saying the same thing twice in different words? Say it once.
4. Would a reader have to look a word up? Explain it or replace it.
5. Is every present-tense claim true of the code as it stands today?
6. Does `uv run docs/scripts/doctool.py lint` pass?

The sections on openings, where things stand, plain words and respect follow [Writing prose for other readers](https://github.com/ashandrien/ClaudeDocumentationSkill/blob/main/prose.md), from the ClaudeDocumentationSkill guide.
