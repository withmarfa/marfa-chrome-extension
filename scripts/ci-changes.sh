#!/usr/bin/env bash
# Whether a pull request's changes can affect the checks.
#
#   scripts/ci-changes.sh     # in CI: writes code=true|false to GITHUB_OUTPUT
#   scripts/ci-changes.sh -   # prints the answer for NUL-separated paths on stdin
#
# Every uncertain case answers true.
set -euo pipefail

affects() {
  case "$1" in
    # Named one by one, not `*.md`: a Markdown file the extension builds from must still run the checks.
    AGENTS.md | CLAUDE.md | README.md | LICENSE) return 1 ;;
    .agents/* | .claude/* | .codex/* | docs/*) return 1 ;;
    .github/ISSUE_TEMPLATE/* | .github/PULL_REQUEST_TEMPLATE.md) return 1 ;;
    *) return 0 ;;
  esac
}

answer() {
  local path seen=false
  while IFS= read -r -d '' path; do
    seen=true
    if affects "${path}"; then
      echo true
      return
    fi
  done
  # An empty diff looks the same as one that was not read.
  if [[ "${seen}" == true ]]; then echo false; else echo true; fi
}

if [[ "${1:-}" == - ]]; then
  answer
  exit
fi

code=true
if [[ "${GITHUB_EVENT_NAME:-}" == pull_request ]]; then
  list="$(mktemp)"
  trap 'rm -f "${list}"' EXIT
  if [[ "${BASE:-}" =~ ^[0-9a-f]{40}$ && "${HEAD:-}" =~ ^[0-9a-f]{40}$ ]] &&
    git diff --name-only --no-renames -z "${BASE}...${HEAD}" -- >"${list}"; then
    code="$(answer <"${list}")"
  else
    echo "Could not classify the change; running the checks."
  fi
else
  echo "Event '${GITHUB_EVENT_NAME:-}' is not classified; running the checks."
fi
echo "code=${code}"
echo "code=${code}" >>"${GITHUB_OUTPUT:-/dev/null}"
