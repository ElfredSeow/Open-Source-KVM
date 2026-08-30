#!/usr/bin/env bash
#
# Render release notes for the range <previous tag>..HEAD, grouped by
# conventional-commit type. Usage: release-notes.sh <previous_tag> <new_tag>
set -euo pipefail

previous_tag="${1:-}"
new_tag="${2:-}"
range="HEAD"
[ -n "$previous_tag" ] && range="${previous_tag}..HEAD"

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

printf '## %s\n\n' "$new_tag"

section 'Breaking changes' '^[a-zA-Z]+(\([^)]*\))?!:'
section 'Features'         '^feat(\([^)]*\))?:'
section 'Fixes'            '^fix(\([^)]*\))?:'
section 'Security'         '^sec(urity)?(\([^)]*\))?:'
section 'Performance'      '^perf(\([^)]*\))?:'
section 'Documentation'    '^docs(\([^)]*\))?:'
section 'Build and CI'     '^(build|ci|deps|deps-dev)(\([^)]*\))?:'

other="$(git log --no-merges --format='%s|%h' "$range" \
         | grep -vE '^([a-zA-Z]+(\([^)]*\))?!?:)' \
         | awk -F'|' '{printf "- %s (%s)\n", $1, $2}' || true)"
if [ -n "$other" ]; then
    printf '### Other changes\n\n%s\n\n' "$other"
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
