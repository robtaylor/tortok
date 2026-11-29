# /// script
# requires-python = ">=3.11"
# dependencies = []
# ///
"""Build the docs as a browsable site with mdBook.

    uv run docs/scripts/build-book.py [--ref <branch or commit>]

The site is docs/ and the root markdown files, laid out as they are in the
repo so the links between them hold. Nothing it makes is committed: the source
mdBook reads is assembled in .book/src and the site is written to .book/html
(book.toml names both).

The repo's markdown is written to be read on GitHub, and mdBook needs two
things it doesn't have:

  - a SUMMARY.md naming every page. It is generated from the directory tree,
    so a new doc needs no entry anywhere.
  - somewhere for a link out of the site to go. A link to a directory is
    pointed at that directory's README.md when the site has it. Any other
    link to something the site doesn't hold (code, LICENSE) is pointed at
    GitHub, at --ref.

The diagrams' SVGs aren't committed either. docs/scripts/render-diagrams.sh
renders them beside their sources before the site is assembled, so a build
needs d2 as well as mdbook, and a diagram that doesn't compile fails it.

After the build every page must have been rendered and every relative link in
the site must lead to a file, or the build fails.
"""

from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
import tomllib
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import quote

# The linter's reading of a markdown link, so that the site and the lint can't
# disagree about what one is.
from doctool import TEMPLATE_NAMES, apply_edits, local_links, local_target, split_target

REPO = Path(__file__).resolve().parents[2]
DOCS = REPO / "docs"
# The root files the docs link to. README.md is the site's front page.
ROOT_PAGES = [Path("README.md"), Path("CLAUDE.md"), Path("CHANGELOG.md")]


def staged_files() -> list[Path]:
    """Repo-relative paths of everything the site is built from, sorted: the
    root pages, then docs/ without its scripts and scaffolding templates."""

    def in_site(path: Path) -> bool:
        rel = path.relative_to(DOCS)
        hidden = any(part.startswith(".") for part in rel.parts)
        return path.is_file() and not hidden and rel.parts[0] != "scripts" and path.name not in TEMPLATE_NAMES

    files = ROOT_PAGES + sorted(p.relative_to(REPO) for p in DOCS.rglob("*") if in_site(p))
    missing = [str(f) for f in files if not (REPO / f).is_file()]
    assert not missing, f"not in the repo: {missing}"
    return files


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


def title_of(path: Path) -> str:
    """A page's first heading, as its name in the sidebar."""
    for line in (REPO / path).read_text().splitlines():
        if line.startswith("# "):
            return line[2:].strip().replace("[", "\\[").replace("]", "\\]")
    return path.stem


def summary(pages: list[Path]) -> str:
    """SUMMARY.md: the directory tree as mdBook's nested list. A directory's
    README.md is the entry its pages sit under; a directory without one gets
    an entry that isn't a page. `pages` is sorted."""
    docs = Path("docs")
    known = set(pages)

    def item(depth: int, page: Path) -> str:
        return f"{'  ' * depth}- [{title_of(page)}]({page.as_posix()})"

    front, *root_pages = ROOT_PAGES
    lines = ["# Summary", "", f"[{title_of(front)}]({front})", ""]
    # Sorted, a directory comes after its parent, whose own pages are already listed.
    for directory in sorted({d for page in pages for d in page.parents} - {docs, Path(".")}):
        depth = len(directory.parts) - 2
        readme = directory / "README.md"
        if readme in known:
            lines.append(item(depth, readme))
        else:
            lines.append(f"{'  ' * depth}- [{directory.name.replace('-', ' ').capitalize()}]()")
        lines += [item(depth + 1, page) for page in pages if page.parent == directory and page != readme]
    # docs/ has no entry of its own: its loose pages follow its directories,
    # and the other root pages follow those.
    lines += [item(0, page) for page in pages if page.parent == docs]
    lines += [item(0, page) for page in root_pages]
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


def main() -> int:
    parser = argparse.ArgumentParser(description="Build the docs as a browsable site with mdBook.")
    parser.add_argument(
        "--ref",
        default="HEAD",
        help="the branch or commit that links to files outside the site point at (default: the default branch)",
    )
    args = parser.parse_args()

    if not shutil.which("mdbook"):
        print(
            "build-book: mdbook isn't installed (https://rust-lang.github.io/mdBook/guide/installation.html)",
            file=sys.stderr,
        )
        return 1

    # Rendered beside their sources, the diagrams are in the tree the site is
    # staged from. The script says so itself when d2 is missing or a diagram
    # doesn't compile.
    if subprocess.run(["bash", str(DOCS / "scripts" / "render-diagrams.sh")], check=False).returncode:
        return 1

    config = tomllib.loads((REPO / "book.toml").read_text())
    src = REPO / config["book"]["src"]
    site = REPO / config["build"]["build-dir"]
    repo_url = config["output"]["html"]["git-repository-url"].rstrip("/")

    files = staged_files()
    staged = set(files)
    pages = [f for f in files if f.suffix == ".md"]
    # Both are this script's own output, and book.toml keeps them under .book/.
    for directory in (src, site):
        assert directory.parent == REPO / ".book", f"{directory} isn't under .book/"
        shutil.rmtree(directory, ignore_errors=True)
    for rel in files:
        dest = src / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        if rel.suffix == ".md":
            dest.write_text(rewrite_links((REPO / rel).read_text(), rel, staged, repo_url, args.ref))
        else:
            shutil.copyfile(REPO / rel, dest)
    (src / "SUMMARY.md").write_text(summary(pages))

    subprocess.run(["mdbook", "build", str(REPO)], check=True)

    # mdBook renders only what SUMMARY.md names, and says nothing of the rest.
    problems = [f"not rendered: {page}" for page in pages if not (site / page.with_suffix(".html")).is_file()]
    problems += [f"dead link in {link}" for link in dead_links(site)]
    if problems:
        print(f"build-book: {len(problems)} problem(s) with the site:", file=sys.stderr)
        print("\n".join(f"  {line}" for line in problems), file=sys.stderr)
        return 1
    print(f"build-book: {len(pages)} pages in {site.relative_to(REPO)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
