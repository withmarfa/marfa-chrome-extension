#!/usr/bin/env bash
set -euo pipefail

classifier="$(cd "$(dirname "$0")" && pwd)/ci-changes.sh"
failed=0

expect() {
  local want="$1" name="$2"
  shift 2
  local got
  got="$(printf '%s\0' "$@" | "${classifier}" -)"
  if [[ "${got}" == "${want}" ]]; then
    echo "ok: ${name}"
  else
    echo "FAIL: ${name}: expected ${want}, got ${got}"
    failed=1
  fi
}

expect false "instructions alone" AGENTS.md CLAUDE.md
expect false "the readme and license" README.md LICENSE
expect false "agent folders" .claude/settings.json .agents/skills/x/SKILL.md
expect false "the pull request template" .github/PULL_REQUEST_TEMPLATE.md
expect true "source" entrypoints/background.ts
expect true "source beside docs" README.md utils/auth/tokens.ts
expect true "a workflow" .github/workflows/ci.yml
expect true "the classifier itself" scripts/ci-changes.sh
expect true "a nested readme" e2e/README.md
expect true "the lockfile" pnpm-lock.yaml

got="$(printf '' | "${classifier}" -)"
if [[ "${got}" == true ]]; then echo "ok: an empty diff runs the checks"; else echo "FAIL: an empty diff: got ${got}"; failed=1; fi

exit "${failed}"
