#!/usr/bin/env bash
# Reports a workflow's result on main to the issue "Main build failed".
#
#   scripts/report-main.sh <workflow name> <other workflow file> <job result>...
#
# A failed or cancelled job opens the issue, or comments on it while it is open. A pass closes it, unless the
# other workflow's last run on main failed, since both report to the one issue. Needs GH_TOKEN, GH_REPO,
# RUN_URL and SHA.
set -euo pipefail

name="$1" other="$2"
shift 2
results="$*"
title="Main build failed"

open="$(gh issue list --state open --search "\"${title}\" in:title" --json number,title \
  --jq "map(select(.title == \"${title}\")) | first | .number // empty")"

case " ${results} " in
  *" failure "* | *" cancelled "*)
    message="${name} ended as ${results// /, } at ${SHA}: ${RUN_URL}"
    if [[ -n "${open}" ]]; then
      gh issue comment "${open}" --body "${message}"
    else
      gh issue create --title "${title}" --label needs-triage --body "${message}

Fix main forward. The next run that passes closes this issue."
    fi
    exit
    ;;
esac

[[ -n "${open}" ]] || exit 0
# --branch main also matches pull request runs from a fork's own main.
last="$(gh run list --workflow "${other}" --branch main --limit 20 --json conclusion,event \
  --jq 'map(select(.event != "pull_request")) | .[0].conclusion // ""')"
case "${last}" in
  failure | cancelled | timed_out | startup_failure) exit 0 ;;
esac
gh issue close "${open}" --comment "${name} passed at ${SHA}: ${RUN_URL}"
