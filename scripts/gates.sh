#!/usr/bin/env bash
# Structural grep gates for the S1 findings/ff substrate. eslint cannot express
# "only one sh() implementation" or "no spawnSync in the instruments"; these do.
# Pure text checks: no system dependencies, safe on a clean CI clone.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
bad=0
ok() { echo "gates.sh: ok   $1"; }
bad() { echo "gates.sh: FAIL $1" >&2; [ -n "${2:-}" ] && echo "$2" >&2; bad=1; }

# 1. instruments import ff.mjs/findings.mjs; none shells out on its own
hits=$(grep -n "spawnSync" engine/probe.mjs engine/qc-motion.mjs engine/review-video.mjs 2>/dev/null || true)
[ -z "$hits" ] && ok "no spawnSync in probe/qc-motion/review-video" || bad "instrument shells out directly" "$hits"

# 2. exactly ONE sh() implementation, in engine/ff.mjs
hits=$(grep -rl "function sh(" engine --include='*.mjs' 2>/dev/null || true)
[ "$hits" = "engine/ff.mjs" ] && ok "single sh() in engine/ff.mjs" || bad "sh() implementations drifted (expected engine/ff.mjs)" "$hits"

# 3. canonical compare in board-import, never JSON.stringify(prev...)
hits=$(grep -n "JSON.stringify(prev" engine/board-import.mjs 2>/dev/null || true)
[ -z "$hits" ] && ok "board-import uses canonicalJson for staleness" || bad "key-order-brittle staleness compare" "$hits"

# 4. historical human-output anchors survive the findings refactor
if grep -q "moov not before mdat" engine/probe.mjs && grep -q "slideshow risk" engine/qc-motion.mjs; then
  ok "historical text anchors (moov, slideshow risk) present"
else
  bad "historical text anchor lost"
fi

# --- S2: ledger v3 (durability, locking, verdicts) ---
hits=$(grep -n "appendFileSync" engine/gates-lib.mjs 2>/dev/null || true)
[ -z "$hits" ] && ok "no appendFileSync in gates-lib (fsync append)" || bad "ledger append lost durability" "$hits"

if grep -q "fsyncSync" engine/gates-lib.mjs; then
  ok "fsyncSync present in gates-lib"
else
  bad "fsyncSync missing from ledger append"
fi

n=$(grep -c "G.withLock(" engine/gates.mjs 2>/dev/null || true)
[ "${n:-0}" -ge 6 ] && ok "all 6 mutating subcommands hold withLock ($n)" || bad "expected >=6 withLock mutations, found ${n:-0}"

if grep -q "VERDICT_POLICY" engine/gates-lib.mjs && grep -q "verdict_required" engine/gates.mjs; then
  ok "verdict policy + request-time binding present"
else
  bad "verdict policy/binding missing"
fi

exit "$bad"
