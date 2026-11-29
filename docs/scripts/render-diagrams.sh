#!/usr/bin/env bash
# Render the architecture diagrams: every docs/architecture/diagrams/<name>.d2
# becomes <name>.svg beside it. Files whose name starts with "_" are shared
# pieces that the diagrams import, and are not rendered on their own.
#
#   bash docs/scripts/render-diagrams.sh
#
# The SVGs are not committed (.gitignore names them). The docs site's build
# runs this (docs/scripts/build-book.py), which is where the diagrams are
# meant to be seen. Run it by hand to see one in an editor's preview.
#
# Rendering needs d2 (https://d2lang.com; `brew install d2`). The site is built
# with the release .github/workflows/docs-site.yml names.

set -euo pipefail
shopt -s nullglob

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../architecture/diagrams" && pwd)"

# ELK's default gaps leave a diagram mostly white space; these keep it compact
# enough to read at the width a page shows it. d2's in-file config can't set
# them.
FLAGS=(--elk-nodeNodeBetweenLayers=40 --elk-edgeNodeBetweenLayers=20
       "--elk-padding=[top=44,left=20,bottom=20,right=20]")

[[ $# -eq 0 ]] || { echo "render-diagrams: takes no arguments" >&2; exit 1; }

sources=("$DIR"/[!_]*.d2)
[[ ${#sources[@]} -gt 0 ]] || { echo "render-diagrams: no diagrams in $DIR" >&2; exit 1; }
command -v d2 >/dev/null || { echo "render-diagrams: d2 is not installed (https://d2lang.com; brew install d2)" >&2; exit 1; }

# An .svg whose .d2 was renamed or deleted would go on satisfying a link to it
# on this machine and no other.
for svg in "$DIR"/*.svg; do
  [[ -f "${svg%.svg}.d2" ]] || { echo "render-diagrams: $svg has no .d2 source; delete it" >&2; exit 1; }
done

for src in "${sources[@]}"; do
  d2 "${FLAGS[@]}" "$src" "${src%.d2}.svg"
done
