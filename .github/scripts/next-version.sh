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

# A tag-triggered run releases the tag that was pushed rather than computing
# the next one: the decision was already made by whoever pushed it.
if [ -n "${FORCED_TAG:-}" ]; then
    forced_version="${FORCED_TAG#v}"
    forced_version="${forced_version%%-*}"   # strip any -rc.N suffix
fi

# Highest existing v-tag, by version order rather than commit date.
#
# Pre-release tags are excluded on purpose. Git's version sort places
# "v2.5.0-rc.1" *above* "v2.5.0" unless versionsort.suffix is configured, so
# counting them here would make the release after a release candidate bump
# from the candidate rather than from the last real release.
previous_tag="$(git tag --list 'v[0-9]*' --sort=-v:refname |
                grep -v -- '-' | head -n1 || true)"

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

# PRERELEASE=true turns the computed version into the next unused release
# candidate for it: v2.5.0 -> v2.5.0-rc.1, or -rc.2 if that already exists.
# The version itself keeps its plain form so the built binaries still report
# the release they are a candidate for.
if [ "${PRERELEASE:-false}" = "true" ]; then
    rc=1
    while git rev-parse -q --verify "refs/tags/v${version}-rc.${rc}" >/dev/null 2>&1; do
        rc=$((rc + 1))
    done
    tag="v${version}-rc.${rc}"
    # A candidate is worth cutting even when the base version has no new
    # commits behind it -- it is being cut from a branch, not from master.
    releasable=true
fi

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

if [ -n "${FORCED_TAG:-}" ]; then
    version="$forced_version"
    tag="$FORCED_TAG"
    releasable=true
    # The previous tag is whatever real release precedes this one, so the
    # notes cover the right range even for a candidate cut off a branch.
    previous_tag="$(git tag --list 'v[0-9]*' --sort=-v:refname |
                    grep -v -- '-' | grep -v -x "$FORCED_TAG" | head -n1 || true)"
fi

emit version "$version"
emit tag "$tag"
emit bump "$bump"
emit previous_tag "$previous_tag"
emit releasable "$releasable"
emit commit_count "$count"
