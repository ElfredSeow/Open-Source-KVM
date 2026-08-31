#!/usr/bin/env bash
#
# Render release notes for the range <previous tag>..HEAD, grouped by
# conventional-commit type. Usage: release-notes.sh <previous_tag> <new_tag>
#
# With no previous tag (the first release), "HEAD" is every commit this
# repository has ever had -- including, on a fork, whatever history it was
# imported with. GitHub caps a release body at 125,000 characters; that
# unbounded range is what tripped it (367 commits, 168 of them pre-dating
# conventional-commit formatting and landing in "Other changes"). Two
# independent guards below, so this cannot recur even if the range grows
# some other way in the future: "Other changes" is capped on its own, and
# the finished body is capped as a whole before it is ever written out.
set -euo pipefail

previous_tag="${1:-}"
new_tag="${2:-}"
range="HEAD"
[ -n "$previous_tag" ] && range="${previous_tag}..HEAD"

# Hard ceiling for the whole notes body. Comfortably under GitHub's
# 125,000-character limit, with room for the fixed sections below it.
readonly MAX_BODY_BYTES=100000
# How many "Other changes" entries to list before summarizing the rest.
readonly MAX_OTHER_ENTRIES=30

section() {
    local title="$1" pattern="$2"
    local body
    body="$(git log --no-merges --format='%s|%h' "$range" \
            | grep -E "$pattern" \
            | sed -E 's/^[a-zA-Z]+(\([^)]*\))?!?: *//' \
            | awk -F'|' '{printf "- %s (%s)\n", $1, $2}' || true)"
    if [ -n "$body" ]; then
        printf '### %s\n\n%s\n\n' "$title" "$body"
    fi
}

{
printf '## %s\n\n' "$new_tag"

section 'Breaking changes' '^[a-zA-Z]+(\([^)]*\))?!:'
section 'Features'         '^feat(\([^)]*\))?:'
section 'Fixes'            '^fix(\([^)]*\))?:'
section 'Security'         '^sec(urity)?(\([^)]*\))?:'
section 'Performance'      '^perf(\([^)]*\))?:'
section 'Documentation'    '^docs(\([^)]*\))?:'
section 'Build and CI'     '^(build|ci|deps|deps-dev)(\([^)]*\))?:'

other_count="$(git log --no-merges --format='%s' "$range" \
               | grep -vcE '^([a-zA-Z]+(\([^)]*\))?!?:)' || true)"
if [ "${other_count:-0}" -gt 0 ]; then
    other="$(git log --no-merges --format='%s|%h' "$range" \
             | grep -vE '^([a-zA-Z]+(\([^)]*\))?!?:)' \
             | head -n "$MAX_OTHER_ENTRIES" \
             | awk -F'|' '{printf "- %s (%s)\n", $1, $2}' || true)"
    printf '### Other changes\n\n%s\n' "$other"
    if [ "$other_count" -gt "$MAX_OTHER_ENTRIES" ]; then
        # Past this point it is inherited project history rather than
        # anything specific to this release; naming a compare link (when
        # there is a previous tag to compare against) is more useful than
        # padding the body with commits nobody is looking for here.
        remaining=$((other_count - MAX_OTHER_ENTRIES))
        printf '\n_...and %d earlier commit(s), predating this project'"'"'s use of conventional commits._\n' "$remaining"
    fi
    printf '\n'
fi

printf '### Using this release\n\n'
printf 'No download is required to use the console: open the browser app at\n'
printf 'https://elfredseow.github.io/Open-Source-KVM/ and connect it to a host\n'
printf 'running `barriers --ws-listen`. The attached archives contain the native\n'
printf 'host binaries for machines you want to share into.\n\n'

if [ -n "$previous_tag" ]; then
    printf '**Full changelog**: https://github.com/%s/compare/%s...%s\n' \
        "${GITHUB_REPOSITORY:-ElfredSeow/Open-Source-KVM}" "$previous_tag" "$new_tag"
fi
} | {
    # Defense in depth: even if some future change to the sections above
    # grows unexpectedly large, the release must still be publishable.
    body="$(cat)"
    if [ "${#body}" -gt "$MAX_BODY_BYTES" ]; then
        printf '%s\n\n_...release notes truncated; the body exceeded GitHub'"'"'s size limit._\n' \
            "${body:0:$MAX_BODY_BYTES}"
    else
        printf '%s' "$body"
    fi
}
