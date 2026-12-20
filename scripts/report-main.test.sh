#!/usr/bin/env bash
set -euo pipefail

reporter="$(cd "$(dirname "$0")" && pwd)/report-main.sh"
fake="$(mktemp -d)"
trap 'rm -rf "${fake}"' EXIT
cat >"${fake}/gh" <<'GH'
#!/usr/bin/env bash
echo "$1 $2 $3" >>"${FAKE_LOG}"
case "$1 $2" in
  "issue list") echo "${FAKE_OPEN}" ;;
  "run list")
    while [[ $# -gt 0 && "$1" != --jq ]]; do shift; done
    jq -r "$2" <<<"${FAKE_RUNS}"
    ;;
esac
GH
chmod +x "${fake}/gh"
failed=0

# Runs the reporter with an open issue (or none) and the other workflow's recent runs on main as `gh run list`
# returns them, newest first, and prints what it wrote to GitHub: every gh call but the two reads.
writes() {
  local open="$1" runs="$2"
  shift 2
  : >"${fake}/log"
  PATH="${fake}:${PATH}" FAKE_LOG="${fake}/log" FAKE_OPEN="${open}" FAKE_RUNS="${runs}" \
    RUN_URL=https://example.invalid/run SHA=abc123 "${reporter}" "$@" >/dev/null
  grep -Ev '^(issue list|run list) ' "${fake}/log" || true
}

expect() {
  local name="$1" want="$2" got="$3"
  if [[ "${got}" == "${want}" ]]; then
    echo "ok: ${name}"
  else
    echo "FAIL: ${name}: expected '${want}', got '${got}'"
    failed=1
  fi
}

pass='[{"conclusion":"success","event":"push"}]'
fail='[{"conclusion":"failure","event":"push"}]'

expect "a failure opens the issue" "issue create --title" "$(writes '' '[]' CI codeql.yml success failure)"
expect "a failure comments on the open issue" "issue comment 7" "$(writes 7 '[]' CI codeql.yml failure)"
expect "a cancelled run is a failure on main" "issue create --title" "$(writes '' '[]' CodeQL ci.yml cancelled)"
expect "a pass closes the issue when the other workflow passed" "issue close 7" \
  "$(writes 7 "${pass}" CI codeql.yml success skipped)"
expect "a pass leaves the issue open while the other workflow is red" "" \
  "$(writes 7 "${fail}" CI codeql.yml success)"
expect "a pass ignores a pull request run from a fork's main" "" \
  "$(writes 7 '[{"conclusion":"success","event":"pull_request"},{"conclusion":"failure","event":"push"}]' \
    CI codeql.yml success)"
expect "a pass closes the issue when the other workflow has no run on main" "issue close 7" \
  "$(writes 7 '[]' CI codeql.yml success)"
expect "a pass with no issue writes nothing" "" "$(writes '' "${pass}" CodeQL ci.yml success)"

exit "${failed}"
