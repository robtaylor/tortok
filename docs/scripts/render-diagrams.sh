#!/usr/bin/env bash
# Render the architecture diagrams: every docs/architecture/diagrams/<name>.d2
# becomes <name>.svg beside it. Files whose name starts with "_" are shared
# pieces that the diagrams import, and are not rendered on their own.
#
#   bash docs/scripts/render-diagrams.sh           # render them all
#   bash docs/scripts/render-diagrams.sh --check   # fail if an .svg is missing,
#                                                  # stale, or has no .d2
#
# Each .svg ends with a stamp: a hash of what it was rendered from (its .d2,
# the shared files and the flags below). --check compares stamps, so it needs
# no d2 and doesn't depend on which d2 version rendered the file. CI runs it.
#
# Rendering needs d2 (https://d2lang.com; `brew install d2`). The diagrams were
# written against d2 0.9.0. The SVGs are committed, so reading the docs needs
# nothing. Idempotent: an unchanged diagram renders to the same bytes with the
# same d2 version.

set -euo pipefail
shopt -s nullglob

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DIR="$REPO_ROOT/docs/architecture/diagrams"

# --omit-version keeps the d2 version out of the file, so an upgrade that
# doesn't change the drawing doesn't change the bytes. ELK's default gaps
# leave a diagram mostly white space; the rest keep it compact enough to read
# at the width a page shows it. d2's in-file config can't set them.
FLAGS=(--omit-version --elk-nodeNodeBetweenLayers=40 --elk-edgeNodeBetweenLayers=20
       "--elk-padding=[top=44,left=20,bottom=20,right=20]")

sources=("$DIR"/[!_]*.d2)
[[ ${#sources[@]} -gt 0 ]] || { echo "render-diagrams: no diagrams in $DIR" >&2; exit 1; }

# A hash of everything the rendered form of diagram $1 depends on.
stamp() {
  { cat "$1" "$DIR"/_*.d2; printf '%s\n' "${FLAGS[@]}"; } | git hash-object --stdin
}

case "${1:-}" in
  "")
    command -v d2 >/dev/null || { echo "render-diagrams: d2 is not installed (brew install d2)" >&2; exit 1; }
    for src in "${sources[@]}"; do
      out="${src%.d2}.svg"
      d2 "${FLAGS[@]}" "$src" "$out"
      printf '<!-- source %s -->\n' "$(stamp "$src")" >> "$out"
    done
    ;;
  --check)
    status=0
    for src in "${sources[@]}"; do
      if ! grep -qF "<!-- source $(stamp "$src") -->" "${src%.d2}.svg" 2>/dev/null; then
        echo "render-diagrams: ${src#"$REPO_ROOT"/} isn't rendered, or changed since it was; run bash docs/scripts/render-diagrams.sh" >&2
        status=1
      fi
    done
    for svg in "$DIR"/*.svg; do
      if [[ ! -f "${svg%.svg}.d2" ]]; then
        echo "render-diagrams: ${svg#"$REPO_ROOT"/} has no .d2 source" >&2
        status=1
      fi
    done
    exit "$status"
    ;;
  *)
    echo "render-diagrams: unknown argument: $1 (takes nothing, or --check)" >&2
    exit 1
    ;;
esac
