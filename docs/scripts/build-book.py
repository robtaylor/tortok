# /// script
# requires-python = ">=3.11"
# dependencies = []
# ///
"""Build the docs as a browsable site with mdBook.

    uv run docs/scripts/build-book.py [--ref <branch or commit>]
    uv run docs/scripts/build-book.py --check

The site is docs/ and the root markdown files, laid out as they are in the
repo so the links between them hold. Nothing it makes is committed: the source
mdBook reads is assembled in .book/src and the site is written to .book/html
(book.toml names both).

The repo's markdown is written to be read on GitHub, and mdBook needs two
things it doesn't have:

  - a SUMMARY.md naming every page, which is also the site's sidebar. It is
    generated from docs/nav.toml, which gives the sidebar's parts in reading
    order. A directory named there brings every page in it, so a new decision
    or plan needs no entry anywhere.
  - somewhere for a link out of the site to go. A link to a directory is
    pointed at that directory's README.md when the site has it. Any other
    link to something the site doesn't hold (code, LICENSE) is pointed at
    GitHub, at --ref.

The diagrams' SVGs aren't committed either. docs/scripts/render-diagrams.sh
renders them beside their sources before the site is assembled, so a build
needs d2 as well as mdbook, and a diagram that doesn't compile fails it.

docs/nav.toml must place every page of the site exactly once. --check tests
only that, and needs neither tool; CI runs it on every pull request. A build
tests it too, before mdBook runs. After mdBook, every page must have been
rendered and every relative link in the site must lead to a file, or the
build fails.
"""

from __future__ import annotations

import argparse
import re
import shutil
import subprocess
import sys
import tomllib
from collections import Counter
from dataclasses import dataclass
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import quote

# The linter's reading of a markdown link, and its list of the docs kept at the
# repo's root, so that the site and the lint can't disagree about either.
from doctool import ROOT_DOCS, TEMPLATE_NAMES, apply_edits, local_links, local_target, split_target

REPO = Path(__file__).resolve().parents[2]
DOCS = REPO / "docs"
NAV = DOCS / "nav.toml"


class NavError(Exception):
    """docs/nav.toml and the pages of the site don't agree. `problems` says how, one line each."""

    def __init__(self, problems: list[str]) -> None:
        super().__init__("\n".join(problems))
        self.problems = problems


@dataclass(frozen=True)
class Nav:
    """docs/nav.toml, every path repo-relative: the front page, each part's
    heading with the pages and directories under it, and the sidebar's own
    name for whichever pages and directories have one."""

    front: Path
    parts: list[tuple[str, list[Path]]]
    titles: dict[Path, str]


def read_nav() -> Nav:
    try:
        data = tomllib.loads(NAV.read_text())
        return Nav(
            front=Path(data["front"]),
            parts=[(part["title"], [Path(entry) for entry in part["entries"]]) for part in data["part"]],
            titles={Path(path): title for path, title in data.get("titles", {}).items()},
        )
    except (tomllib.TOMLDecodeError, KeyError, TypeError) as error:
        raise NavError([f"{NAV.relative_to(REPO)} can't be read: {error!r}"]) from error


def staged_files() -> list[Path]:
    """Repo-relative paths of everything the site is built from, sorted: the
    root docs, then docs/ without its scripts, its scaffolding templates and
    nav.toml. nav.toml doesn't decide what is in the site, only its order."""

    def in_site(path: Path) -> bool:
        rel = path.relative_to(DOCS)
        hidden = any(part.startswith(".") for part in rel.parts)
        scaffolding = rel.parts[0] == "scripts" or path.name in TEMPLATE_NAMES or path == NAV
        return path.is_file() and not hidden and not scaffolding

    root = sorted(Path(name) for name in ROOT_DOCS if (REPO / name).is_file())
    return root + sorted(p.relative_to(REPO) for p in DOCS.rglob("*") if in_site(p))


def rewrite_links(text: str, source: Path, staged: set[Path], repo_url: str, ref: str) -> str:
    """Give each of a page's links that leaves the site somewhere to go.
    `source` is the page's repo-relative path."""
    edits = []
    for span, target in local_links(text, REPO / source.parent):
        if not target.is_relative_to(REPO) or not target.exists():
            continue
        rel = target.relative_to(REPO)
        if rel in staged:
            continue
        path, rest = split_target(span.text)
        if rel / "README.md" in staged:
            new = f"{path.rstrip('/')}/README.md{rest}"
        else:
            kind = "tree" if target.is_dir() else "blob"
            new = f"{repo_url}/{kind}/{quote(ref)}/{rel.as_posix()}{rest}"
        edits.append((span.start, span.end, new))
    return apply_edits(text, edits)


# A line that is nothing but a link to a GitHub attachment is how the README
# embeds its clip: GitHub turns such a line into a player, and plays nothing
# from a <video> tag written by hand. mdBook would print the address, so the
# site gets the player written out.
ATTACHED_CLIP = re.compile(r"^(https://github\.com/user-attachments/assets/[0-9a-f-]+)[ \t]*$", re.MULTILINE)


def embed_clips(text: str) -> str:
    return ATTACHED_CLIP.sub(r'<video src="\1" controls muted playsinline style="max-height: 640px"></video>', text)


def title_of(path: Path) -> str:
    """A page's first heading."""
    for line in (REPO / path).read_text().splitlines():
        if line.startswith("# "):
            return line[2:].strip()
    return path.stem


# "Decision 0011: ", "Spike — ", "Open problem: " and the like, at the start of a title.
KIND = re.compile(r"^(?:Decision\s+(\d{4})|Spike|Open problem|Plan|Handoff)\s*[:—–-]\s+")
# Where a title's first clause ends: a spaced dash, a semicolon or an opening bracket.
CLAUSE_END = re.compile(r"\s[—–]\s|;\s|\s\(")


def short_title(title: str) -> str:
    """A title as the sidebar shows it under its directory's heading: without
    the kind of doc, which the heading already names, and only as far as its
    first dash, semicolon or bracket. A decision keeps its number. This is a
    guess at a shorter name, and a title in nav.toml overrules it."""
    rest = KIND.sub(r"\1 ", title).lstrip()
    return CLAUSE_END.split(rest, maxsplit=1)[0].strip() or rest


def sidebar(nav: Nav, pages: list[Path]) -> str:
    """SUMMARY.md, which mdBook reads as the sidebar: nav.toml's parts in
    order. `pages` is sorted. Raises NavError unless nav.toml places every
    page exactly once and every title it gives is used."""
    dirs = {parent for page in pages for parent in page.parents} - {Path(".")}
    placed: Counter[Path] = Counter()
    named: set[Path] = set()

    def link(path: Path, own: str) -> str:
        """A link to a page, under nav.toml's title for it or else `own`. For a
        directory it leads nowhere: a heading that folds what is under it."""
        named.add(path)
        if path in pages:
            placed[path] += 1
        name = nav.titles.get(path, own).replace("[", "\\[").replace("]", "\\]")
        return f"[{name}]({path.as_posix() if path in pages else ''})"

    def directory(depth: int, path: Path) -> list[str]:
        """A directory's lines: its README.md, or a heading when it has none,
        then its other pages under their short titles, then its subdirectories."""
        indent = "  " * depth
        readme = path / "README.md"
        if readme in pages:
            lines = [f"{indent}- {link(readme, title_of(readme))}"]
        else:
            lines = [f"{indent}- {link(path, path.name.replace('-', ' ').capitalize())}"]
        lines += [
            f"{indent}  - {link(page, short_title(title_of(page)))}"
            for page in pages
            if page.parent == path and page != readme
        ]
        for sub in sorted(d for d in dirs if d.parent == path):
            lines += directory(depth + 1, sub)
        return lines

    where = NAV.relative_to(REPO)
    problems = []
    lines = ["# Summary", ""]
    if nav.front in pages:
        lines.append(link(nav.front, title_of(nav.front)))
    else:
        problems.append(f"{where} has {nav.front} as the front page, which isn't a page of the site")
    for part, entries in nav.parts:
        lines += ["", f"# {part}", ""]
        for entry in entries:
            if entry in pages:
                lines.append(f"- {link(entry, title_of(entry))}")
            elif entry in dirs:
                lines += directory(0, entry)
            else:
                problems.append(f"{where} names {entry}, which is neither a page of the site nor a directory of them")

    problems += [
        f"{page} isn't in {where}: add it where a new reader should meet it" for page in pages if not placed[page]
    ]
    problems += [f"{page} is in {where} {count} times" for page, count in placed.items() if count > 1]
    problems += [
        f"{where} gives a title to {path}, which has no line in the sidebar"
        for path in sorted(nav.titles.keys() - named)
    ]
    if problems:
        raise NavError(problems)
    return "\n".join(lines) + "\n"


class Links(HTMLParser):
    """Collects the href and src values of one HTML page."""

    def __init__(self) -> None:
        super().__init__()
        self.found: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self.found += [value for name, value in attrs if name in ("href", "src") and value]


def dead_links(site: Path) -> list[str]:
    """Relative links in the built site that lead to no file."""
    dead = []
    for page in sorted(site.rglob("*.html")):
        parser = Links()
        parser.feed(page.read_text())
        for link in parser.found:
            target = local_target(link, page.parent)
            if target is None:
                continue
            if target.is_dir():
                target /= "index.html"
            if not target.is_file():
                dead.append(f"{page.relative_to(site)}: {link}")
    return dead


def fail(what: str, problems: list[str]) -> int:
    print(f"build-book: {len(problems)} problem(s) with {what}:", file=sys.stderr)
    print("\n".join(f"  {line}" for line in problems), file=sys.stderr)
    return 1


def main() -> int:
    parser = argparse.ArgumentParser(description="Build the docs as a browsable site with mdBook.")
    parser.add_argument(
        "--ref",
        default="HEAD",
        help="the branch or commit that links to files outside the site point at (default: the default branch)",
    )
    parser.add_argument(
        "--check",
        action="store_true",
        help="only check that docs/nav.toml places every page of the site once; this needs neither mdbook nor d2",
    )
    args = parser.parse_args()

    if not args.check:
        if not shutil.which("mdbook"):
            print(
                "build-book: mdbook isn't installed (https://rust-lang.github.io/mdBook/guide/installation.html)",
                file=sys.stderr,
            )
            return 1
        # Rendered beside their sources, the diagrams are in the tree the site
        # is staged from, so this comes before the files are listed. The script
        # says so itself when d2 is missing or a diagram doesn't compile.
        if subprocess.run(["bash", str(DOCS / "scripts" / "render-diagrams.sh")], check=False).returncode:
            return 1

    try:
        nav = read_nav()
        files = staged_files()
        pages = [f for f in files if f.suffix == ".md"]
        summary = sidebar(nav, pages)
    except NavError as error:
        return fail("the sidebar", error.problems)
    if args.check:
        print(f"build-book: {NAV.relative_to(REPO)} places all {len(pages)} pages")
        return 0

    config = tomllib.loads((REPO / "book.toml").read_text())
    src = REPO / config["book"]["src"]
    site = REPO / config["build"]["build-dir"]
    repo_url = config["output"]["html"]["git-repository-url"].rstrip("/")

    staged = set(files)
    # Both are this script's own output, and book.toml keeps them under .book/.
    for directory in (src, site):
        assert directory.parent == REPO / ".book", f"{directory} isn't under .book/"
        shutil.rmtree(directory, ignore_errors=True)
    for rel in files:
        dest = src / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        if rel.suffix == ".md":
            dest.write_text(embed_clips(rewrite_links((REPO / rel).read_text(), rel, staged, repo_url, args.ref)))
        else:
            shutil.copyfile(REPO / rel, dest)
    (src / "SUMMARY.md").write_text(summary)

    subprocess.run(["mdbook", "build", str(REPO)], check=True)

    # mdBook renders only what SUMMARY.md names, and says nothing of the rest.
    problems = [f"not rendered: {page}" for page in pages if not (site / page.with_suffix(".html")).is_file()]
    problems += [f"dead link in {link}" for link in dead_links(site)]
    if problems:
        return fail("the site", problems)
    print(f"build-book: {len(pages)} pages in {site.relative_to(REPO)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
