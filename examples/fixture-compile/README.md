# fixture-compile (S8)

Four-section seek board with one named `hold` (s2), one intentional gap
(6 → 6.5 between s2 and s3, so `compile.gap` must warn with both ids), and a
12 s declared film duration. `astalene compile <dir>` generates
`scenes/<id>/index.html` scaffolds, `scenes/<id>/motion-kit.js`,
`sections-manifest.json` (verbatim sections + `board_sha256`) and merges IR
`scenes[]` by id. Tests mutate copies of this fixture to exercise the matrix.
