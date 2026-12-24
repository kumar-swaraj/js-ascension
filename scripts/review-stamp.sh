#!/bin/sh
# Records that a reviewer passed exactly what is staged now. The pre-commit hook requires it.
#   git add ... && scripts/review-stamp.sh <garrus|aloy> <PASS|"PASS WITH FIXES">
set -eu
case "${1:-}" in garrus|aloy) ;; *) echo "reviewer must be garrus or aloy" >&2; exit 1;; esac
case "${2:-}" in PASS|"PASS WITH FIXES") ;; *) echo "only PASS or 'PASS WITH FIXES' can be recorded" >&2; exit 1;; esac
printf '%s %s %s\n' "$(git write-tree)" "$1" "$2" >> "$(git rev-parse --git-dir)/review-stamps"
