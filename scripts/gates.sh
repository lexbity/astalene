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

# --- S3: cue contract + IR v0.4 ---
hits=$(grep -n "audio_cues" engine/board-import.mjs 2>/dev/null | grep -vi "deprecat\|legacy" || true)
[ -z "$hits" ] && ok "board-import mentions audio_cues only on the deprecation path" || bad "board-import still writes/reads legacy audio_cues outside deprecation" "$hits"

hits=$(grep -n "spawnSync('python3'" engine/cues.mjs 2>/dev/null || true)
[ -z "$hits" ] && ok "cues.mjs uses ff.mjs py() (no direct python3 spawn)" || bad "cues.mjs bypasses ff.mjs py()" "$hits"

if grep -q "export function py(" engine/ff.mjs && test -f schemas/cues.schema.json && test -f config/genre-defaults.json && grep -q '"0.4"' schemas/timeline.schema.json; then
  ok "cue schema, genre defaults, py() helper and IR 0.4 enum present"
else
  bad "S3 schema/config/helper missing"
fi

# --- S4: critic protocol ---
if grep -q "critic-evidence" engine/gates.mjs; then
  ok "gates request consumes critic evidence"
else
  bad "critic-evidence missing from gates request path"
fi

hits=$(grep -n "performance.now" engine/critic.mjs 2>/dev/null || true)
[ -z "$hits" ] && ok "critic evidence is deterministic (no performance.now)" || bad "critic evidence uses wall clock" "$hits"

if grep -q "Fresh-critic protocol" skills/EVALS.md && grep -q "not cognition" README.md; then
  ok "fresh-critic doctrine + Q5 honest limitation documented"
else
  bad "critic doctrine/honest limitation missing"
fi

# --- S5: net record/replay + plan/execute split ---
hits=$(grep -n "route.fallback" engine/net.mjs 2>/dev/null || true)
[ -z "$hits" ] && ok "net.mjs has a single route handler (no fallback)" || bad "route.fallback would bypass replay" "$hits"

hits=$(grep -n "writeFileSync(path.join(dir, 'timeline.json')" engine/scene-build.mjs 2>/dev/null || true)
[ -z "$hits" ] && ok "scene-build is IR-clean (D3)" || bad "renderer still mutates the IR" "$hits"

if grep -q "AST_STEP_LOG" engine/plan-build.mjs && grep -q "netContext" engine/check.mjs && grep -q "netContext" engine/seek-render.mjs; then
  ok "step log + shared net implementation in check and seek-render"
else
  bad "plan/net wiring missing"
fi

# --- S6: hyperframes pin bump + the sha256 upgrade oracle must ship ---
pin=$(node -p "require('./package.json').dependencies.hyperframes")
installed=$(node -p "require('./node_modules/hyperframes/package.json').version" 2>/dev/null || true)
[ "$pin" = "0.10.28" ] && ok "hyperframes pin is 0.10.28" || bad "hyperframes pin drifted: $pin"
[ "$installed" = "$pin" ] && ok "installed hyperframes matches the pin ($installed)" || bad "installed hyperframes is $installed, pin is $pin (run npm ci)"
if test -f docs/upgrades/baselines-0.10.28.json && test -f docs/upgrades/UPGRADE-hyperframes.md && test -f engine/test/fixture-baseline.test.mjs; then
  ok "upgrade record, baselines and baseline test are in the tree"
else
  bad "S6 upgrade oracle is incomplete"
fi
if ! git check-ignore -q docs/upgrades/baselines-0.10.28.json; then
  ok "docs/upgrades ships on a clean clone (not gitignored)"
else
  bad "baseline file is gitignored - CI cannot read the oracle"
fi

# --- S7: style pack (canonical JSON, house-rules lint, one-way MD render) ---
hits=$(grep -n "require(" engine/style-lint.mjs 2>/dev/null || true)
[ -z "$hits" ] && ok "style-lint has no require() of project code" || bad "style-lint shells/loads project code" "$hits"

n=$(grep -c "style\\." engine/style-lint.mjs 2>/dev/null || true)
[ "${n:-0}" -ge 8 ] && ok "style-lint carries >= 8 style.* rule codes ($n)" || bad "style rule table missing, found ${n:-0}"

if test -f schemas/motion-language.schema.json && test -f schemas/brand.schema.json && test -f config/tone-cells.json && test -f config/house-rules.json && test -f engine/style-render.mjs && test -f examples/fixture-style/index.html && grep -q "case 'style'" bin/astalene.mjs && grep -q "style:   style" PROCESS.md; then
  ok "style schemas, tone cells, house rules, fixture, dispatcher + PROCESS entry present"
else
  bad "S7 style pack surface is incomplete"
fi

if grep -q "ASK ME" engine/init.mjs && grep -q "'MOTION.json'" engine/init.mjs && grep -q "'brand.json'" engine/init.mjs && ! git check-ignore -q config/house-rules.json; then
  ok "init scaffolds ASK ME style stubs that ship on a clean clone"
else
  bad "init style stubs or tracked config missing"
fi

# --- S8: board -> composition compiler + scene contract ---
hits=$(grep -rn "writeFileSync" engine/compile.mjs 2>/dev/null | grep -v atomicWrite || true)
[ -z "$hits" ] && ok "compile.mjs uses atomicWrite for every write" || bad "non-atomic write in compile.mjs" "$hits"

if grep -q "sections-manifest" engine/scene-build.mjs; then
  ok "scene-build consumes the hash-pinned sections manifest"
else
  bad "scene-build does not consume sections-manifest.json"
fi

n=$(grep -c "compile\\." engine/compile.mjs 2>/dev/null || true)
[ "${n:-0}" -ge 8 ] && ok "compile.mjs carries >= 8 compile.* codes ($n)" || bad "compile rule table missing, found ${n:-0}"

if test -f skills/core/SCENE-CONTRACT.md && test -f engine/templates/scene-seek.html && test -f engine/templates/scene-hyperframes.html && test -f examples/fixture-compile/board.xlsx && grep -q "case 'compile'" bin/astalene.mjs && grep -q "compile:" PROCESS.md && grep -q "SCENE-CONTRACT.md" skills/core/SKILL.md; then
  ok "scene contract, templates, fixture, dispatcher + PROCESS/skill references present"
else
  bad "S8 compiler surface is incomplete"
fi

# --- S9: filmcraft assembly v3 + word-anchored trims ---
hits=$(grep -rn "'/home/" engine/filmcraft-assemble.mjs engine/edit-resolve.mjs 2>/dev/null || true)
[ -z "$hits" ] && ok "no absolute host paths in new plan/editor modules" || bad "absolute host path leaked" "$hits"
hits=$(grep -rn "child_process" engine/filmcraft-assemble.mjs 2>/dev/null || true)
[ -z "$hits" ] && ok "assemble engine never drives MCP/child processes" || bad "assemble engine executes external tools" "$hits"
hits=$(grep -n "assemble-plan.mjs" bin/astalene.mjs 2>/dev/null || true)
[ -z "$hits" ] && ok "dispatcher routes assemble to the v3 module, not the shim" || bad "legacy shim still wired into dispatcher" "$hits"
if test -f schemas/assemble-plan.schema.json && test -f schemas/assemble-report.schema.json && grep -q "case 'assemble'" bin/astalene.mjs && grep -q "case 'edit'" bin/astalene.mjs && grep -q "assemble:" PROCESS.md && grep -q "edit:" PROCESS.md && grep -q "edit sheet" examples/fixture-cues/README.md; then
  ok "assembly v3 schemas, CLI verbs, docs and edit fixture present"
else
  bad "S9 assembly surface is incomplete"
fi

# --- S10: pack status data + rubric plumbing + docs parity ---
n=$(ls skills/create/*/STATUS.json 2>/dev/null | wc -l)
[ "$n" -ge 7 ] && ok "seven genre-pack STATUS.json files present ($n)" || bad "genre-pack status files missing ($n)"
if test -f schemas/pack-status.schema.json && test -f skills/create/explainer/EVALS.md && test -f skills/create/vertical/EVALS.md; then
  ok "pack status schema + explainer/vertical rubrics present"
else
  bad "S10 pack/rubric files missing"
fi
n=$(grep -c "rubric" engine/gates-lib.mjs 2>/dev/null || true)
[ "${n:-0}" -ge 3 ] && ok "rubricFor parser wired into gates-lib ($n)" || bad "rubric parser missing"
if grep -q "rubricFor" engine/gates.mjs && grep -q "draftPackBanner" engine/init.mjs && grep -q "status.critic" bin/astalene.mjs && grep -q "status.pack" bin/astalene.mjs; then
  ok "rubric checklists, draft banner and consolidated status wired"
else
  bad "S10 integration incomplete"
fi
if bash scripts/docs-parity.sh >/dev/null 2>&1; then
  ok "docs/behavior parity (verbs, code namespaces, explicit absences)"
else
  bad "docs-parity.sh failed"
fi

# (all checks below run before the single exit)

# --- brand library + agent registry extension (codex / mistral-vibe / craft servers) ---
hits=$(grep -n "case 'brand'" bin/astalene.mjs 2>/dev/null || true)
[ -z "$hits" ] && bad "dispatcher does not route brand" || ok "dispatcher routes brand"

if test -f engine/brand.mjs && test -f engine/style-adopt.mjs && test -f engine/style-stubs.mjs \
  && test -f assets/brands/starter/brand.json && test -f assets/brands/starter/MOTION.json; then
  ok "brand library modules + shipped starter brand present"
else
  bad "brand library surface incomplete"
fi

n=$(grep -E "style\\.brand-(drift|waivers|unknown)" engine/style-lint.mjs engine/style-adopt.mjs 2>/dev/null | wc -l)
[ "${n:-0}" -ge 3 ] && ok "brand findings codes present ($n)" || bad "brand finding codes missing, found ${n:-0}"

n=$(grep -c "id: 'codex'\\|id: 'mistral-vibe'\\|id: 'soundcraft'\\|id: 'gridcraft'" config/agents.mjs 2>/dev/null || true)
[ "${n:-0}" -ge 4 ] && ok "registry carries codex, mistral-vibe + soundcraft, gridcraft ($n)" || bad "registry extension missing, found ${n:-0}"

if test -f skills/backends/soundcraft/SKILL.md && test -f skills/backends/gridcraft/SKILL.md; then
  ok "soundcraft + gridcraft backend doctrine present"
else
  bad "craft MCP backend skills missing"
fi

if grep -q "brand:" PROCESS.md && grep -q "mistral-vibe" PROCESS.md && grep -q "soundcraft" PROCESS.md && grep -qi "brand library" README.md; then
  ok "docs parity: brand command, agents registry, craft servers in PROCESS + README"
else
  bad "docs parity missing (brand/agents/servers in PROCESS or README)"
fi

exit "$bad"
