#!/usr/bin/env bash
#
# Decide the version of the next release from the commits since the last tag.
#
# Conventional-commit rules:
#   * a "!" after the type, or a "BREAKING CHANGE:" trailer -> major
#   * feat:                                                 -> minor
#   * anything else                                         -> patch
#
# Writes version / tag / bump / previous_tag / releasable to $GITHUB_OUTPUT when
# running under Actions, and always prints them so the script is debuggable by
# hand.
set -euo pipefail

repo_root="$(git rev-parse --show-toplevel)"
cd "$repo_root"

# Highest existing v-tag, by version order rather than commit date.
previous_tag="$(git tag --list 'v[0-9]*' --sort=-v:refname | head -n1 || true)"

if [ -n "$previous_tag" ]; then
    base="${previous_tag#v}"
    range="${previous_tag}..HEAD"
else
    # No tags yet: seed from Build.properties so the first automated release
    # continues the project's existing numbering instead of restarting at 0.
    major="$(grep -oP 'BARRIER_VERSION_MAJOR\s*=\s*\K[0-9]+' Build.properties)"
    minor="$(grep -oP 'BARRIER_VERSION_MINOR\s*=\s*\K[0-9]+' Build.properties)"
    patch="$(grep -oP 'BARRIER_VERSION_PATCH\s*=\s*\K[0-9]+' Build.properties)"
    base="${major}.${minor}.${patch}"
    range="HEAD"
fi

IFS=. read -r major minor patch <<<"$base"
major="${major:-0}"; minor="${minor:-0}"; patch="${patch:-0}"

subjects="$(git log --format='%s%n%b' "$range" 2>/dev/null || true)"
count="$(git log --oneline "$range" 2>/dev/null | wc -l | tr -d ' ')"

if [ "$count" -eq 0 ]; then
    releasable=false
    bump=none
    version="$base"
else
    releasable=true
    if grep -qE '^[a-zA-Z]+(\([^)]*\))?!:' <<<"$subjects" || grep -q 'BREAKING CHANGE' <<<"$subjects"; then
        bump=major
        major=$((major + 1)); minor=0; patch=0
    elif grep -qE '^feat(\([^)]*\))?:' <<<"$subjects"; then
        bump=minor
        minor=$((minor + 1)); patch=0
    else
        bump=patch
        patch=$((patch + 1))
    fi
    version="${major}.${minor}.${patch}"
fi

tag="v${version}"

# A tag can already exist if a release run was retried; make that non-fatal by
# surfacing it rather than colliding on push.
if git rev-parse -q --verify "refs/tags/${tag}" >/dev/null 2>&1; then
    releasable=false
fi

emit() {
    printf '%s=%s\n' "$1" "$2"
    if [ -n "${GITHUB_OUTPUT:-}" ]; then
        printf '%s=%s\n' "$1" "$2" >> "$GITHUB_OUTPUT"
    fi
}

emit version "$version"
emit tag "$tag"
emit bump "$bump"
emit previous_tag "$previous_tag"
emit releasable "$releasable"
emit commit_count "$count"
