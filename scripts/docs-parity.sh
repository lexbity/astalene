#!/usr/bin/env bash
# S10 / NFR-12: docs/behavior parity for the v0.4 command surface and finding
# codes. Pure grep gate — no system deps, safe on a clean CI clone. Run from
# scripts/gates.sh and the CI lint-test lane.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
bad=0
ok() { echo "docs-parity: ok   $1"; }
no() { echo "docs-parity: FAIL $1" >&2; bad=1; }
docs() { grep -q "$1" README.md PROCESS.md; }

# §7.1 CLI surface — every mutating/analysis verb must be discoverable.
VERBS="new board migrate lint check stills draft master probe sheet gates plan cues edit critic compile style assemble status doctor"
for v in $VERBS; do
  if docs "$v"; then :; else no "verb '$v' appears in neither README.md nor PROCESS.md"; fi
done
[ "$bad" = 0 ] && ok "all 21 CLI verbs documented"

# Finding-code namespaces introduced across FR-1..FR-15.
NS="probe board motion check cues critic style sync status plan scene compile assemble edit pack pick lock ledger verdict"
for n in $NS; do
  if docs "$n\\."; then :; else no "finding namespace '$n.*' undocumented"; fi
done
[ "$bad" = 0 ] && ok "all finding-code namespaces documented"

# Explicit absences from the spec must be stated, not padded (Appendix B).
for term in "No dashboards" "No engine-side" "No multi-host" "No color-management"; do
  if grep -qi "$term" README.md PROCESS.md; then :; else no "explicit absence '$term' not documented"; fi
done
[ "$bad" = 0 ] && ok "explicit absences stated"

# Engine must not drive filmcraft MCP or gain new runtime dependencies.
if grep -rn "child_process" engine/filmcraft-assemble.mjs >/dev/null 2>&1; then
  no "engine/filmcraft-assemble.mjs executes external processes (MCP boundary violation)"
fi
if git diff --quiet HEAD -- package.json 2>/dev/null && grep -q '"xlsx": "0.18.5"' package.json; then
  ok "xlsx pin unchanged (v0.6 follow-on)"
fi
exit "$bad"
