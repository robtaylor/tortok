#!/usr/bin/env bash
# Publish or remove one pull request's docs preview on the gh-pages branch,
# which GitHub Pages serves. .github/workflows/docs-preview.yml runs this, and
# docs/scripts/publish-preview.test.mjs tests it.
#
#   bash docs/scripts/publish-preview.sh deploy <pr-number> <site-dir>
#   bash docs/scripts/publish-preview.sh remove <pr-number>
#
# A preview is the directory pr-preview/pr-<number>/ on the branch. The branch
# is kept as a single commit with no history: every publish replaces it, so a
# clone of the repo carries the open previews and nothing older.
#
# Two pull requests can publish at the same moment. Each attempt builds its
# commit on the branch as it has just fetched it, and pushes with a lease on
# that commit. A push that lost the race is refused, and the attempt is made
# again on the newer branch.
#
# The commit is built in a temporary index, so the checkout this runs in is
# left as it was.
#
# Environment:
#   PREVIEW_REMOTE  the remote to publish to (default: origin)
#   PREVIEW_CLOSED  numbers of closed pull requests, separated by spaces. Any
#                   preview one of them still has goes in the same push, which
#                   is how a preview whose own removal failed gets swept up.

set -euo pipefail

usage() {
  echo "usage: publish-preview.sh deploy <pr-number> <site-dir> | remove <pr-number>" >&2
  exit 2
}

mode="${1:-}"
pr="${2:-}"
site="${3:-}"
closed="${PREVIEW_CLOSED:-}"
[[ "$pr" =~ ^[0-9]+$ && "$closed" =~ ^[0-9[:space:]]*$ ]] || usage
case "$mode" in
  deploy)
    [[ -f "$site/index.html" ]] || { echo "publish-preview: no index.html in '$site'" >&2; exit 1; }
    site="$(cd "$site" && pwd)"
    ;;
  remove) [[ $# -eq 2 ]] || usage ;;
  *) usage ;;
esac

REMOTE="${PREVIEW_REMOTE:-origin}"
BRANCH=gh-pages
# Each round of a race has one winner, so this is also how many publishes can
# collide and all still land.
ATTEMPTS=10

# The paths given to git below are the branch's, from its root.
cd "$(git rev-parse --show-toplevel)"
git_dir="$(git rev-parse --absolute-git-dir)"
tmp="$(mktemp -d)"
# The branch is fetched to a ref of this run's own, not FETCH_HEAD, which
# every fetch in the checkout writes.
fetched="refs/publish-preview/$$"
trap 'git update-ref -d "$fetched"; rm -rf "$tmp"' EXIT

if [[ "$mode" == deploy ]]; then
  # The site as a tree object. --force: nothing the build wrote is left out
  # because some ignore file happens to match it.
  site_tree="$(
    cd "$site"
    GIT_INDEX_FILE="$tmp/site-index" git --git-dir="$git_dir" --work-tree=. add --all --force .
    GIT_INDEX_FILE="$tmp/site-index" git --git-dir="$git_dir" write-tree
  )"
fi

export GIT_INDEX_FILE="$tmp/index"
for ((attempt = 1; attempt <= ATTEMPTS; attempt++)); do
  # ls-remote says whether the branch exists, where a failed fetch could mean
  # either. Assigned on its own line so that a remote that can't be reached
  # stops the script instead of reading as "no branch".
  heads="$(git ls-remote --heads "$REMOTE" "refs/heads/$BRANCH")"
  if [[ -n "$heads" ]]; then
    git fetch --quiet --no-write-fetch-head "$REMOTE" "+refs/heads/$BRANCH:$fetched"
    base="$(git rev-parse "$fetched")"
    git read-tree "$base"
  elif [[ "$mode" == remove ]]; then
    echo "publish-preview: no $BRANCH branch, so nothing to remove"
    exit 0
  else
    base=""
    git read-tree --empty
  fi

  for number in $pr $closed; do
    git rm -r -f --cached --quiet --ignore-unmatch -- "pr-preview/pr-$number"
  done
  if [[ "$mode" == deploy ]]; then
    git read-tree --prefix="pr-preview/pr-$pr/" "$site_tree"
  fi
  # Without this file GitHub Pages runs the branch through Jekyll.
  git update-index --add --cacheinfo "100644,$(git hash-object -w --stdin </dev/null),.nojekyll"

  tree="$(git write-tree)"
  if [[ -n "$base" && "$tree" == "$(git rev-parse "$base^{tree}")" ]]; then
    echo "publish-preview: $BRANCH already matches; nothing to push"
    exit 0
  fi

  commit="$(git commit-tree "$tree" -m "Docs previews ($mode pr-$pr)")"
  # An empty lease value means the branch must not exist yet.
  if git push --quiet "$REMOTE" "$commit:refs/heads/$BRANCH" \
    --force-with-lease="refs/heads/$BRANCH:$base"; then
    echo "publish-preview: $mode pr-preview/pr-$pr, $BRANCH is now $commit"
    exit 0
  fi
  echo "publish-preview: $BRANCH moved during attempt $attempt of $ATTEMPTS" >&2
  # Not a fixed wait: the runs that lost together would collide again together.
  sleep "$((RANDOM % 4))"
done

echo "publish-preview: gave up after $ATTEMPTS attempts" >&2
exit 1
