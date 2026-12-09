# fixture-net (S5)

Seek page whose `seek(t)` is driven by `fetch('./data/tones.json?api_key=XYZ')`.
`check.mjs` serves the project over `http://127.0.0.1:<ephemeral>/`, so net.mjs can
intercept the http(s) request (file:// fetches are never intercepted).

`engine/test/check-net.test.mjs` copies this fixture to a temp dir and runs
`check --record` / `--replay` / `seek-render --net …` against it:

- record → `net/<page_sha256>/manifest.json` (count=1, redactions≥1), no `.incomplete`
- stored `url` contains `api_key=[REDACTED]`, never `XYZ`
- replay with `AST_NO_NET=1` → byte-identical render, 0 outbound sockets
- altered fetch URL → `check.net-miss` listing every miss with `first_seen_t`
- page comment appended → `check.net-stale` refusal
- `.incomplete` sentinel → `check.net-incomplete` refusal
- `--net replay` vs `--net off` overhead ≤ 15% locally / ≤ 25% in CI

The ephemeral local-origin port is normalized by `canonicalUrl()` so record keys
are stable across runs (check.mjs binds a new port each time).
