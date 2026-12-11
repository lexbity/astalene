# fixture-migrate

Minimal v0.3 seek IR (`plan/timeline.json`, beat sync absent, no transitions) —
born-old on purpose so `astalene migrate` has a real 0.3 -> 0.4 upgrade to prove
(idempotent second run is a noop). The v5 layout migration (root files -> `plan/`,
`out/` -> `finish/`) is exercised by projects migrated in place; this fixture keeps
only the IR-upgrade half.
