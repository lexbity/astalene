# S9 real-data validation — dawn-tide assembly v3

Date 2026-12-09. Tracked here (not in gitignored `devdocs/`). All commands ran on
a **copy** of `projects/dawn-tide` at `/tmp/opencode/dawn-assemble/proj`; the live
project's absolute-path v2 `assemble-plan.json` was never modified (Q17).

## 1. Plan generation (real)

```
$ astalene assemble <copy> plan --json
findings: info assemble.ok
$ cat <copy>/assemble-plan.json   (v3 excerpt)
{
  "tool": "filmcraft-assemble", "version": 3, "project": "dawn-tide",
  "ir_hash": "02134e3e3c194026f3f993da583d30c623dae7b0f00db6ef5bc21e2a92b31c37",
  "intermediates": [
    {"scene":"s1-hook","path":"out/scenes/s1-hook.mp4","sha256":"…","dur_s":4},
    {"scene":"s2-tide","path":"out/scenes/s2-tide.mp4","sha256":"…","dur_s":8},
    {"scene":"s3-type","path":"out/scenes/s3-type.mp4","sha256":"…","dur_s":5},
    {"scene":"s4-cta","path":"out/scenes/s4-cta.mp4","sha256":"…","dur_s":3}
  ],
  "audio": {"path":"audio.wav","sha256":"…"},
  "steps": [
    {"seq":1,"tool":"media_import","params":{"paths":["out/scenes/s1-hook.mp4",…,"audio.wav"]},
     "verify":{"kind":"import_count","expect":5}},
    {"seq":2,"tool":"command_run","id":"file.newSequence",
     "params":{"name":"dawn-tide","width":1080,"height":1920,"fps":"30","sampleRate":48000},
     "verify":{"kind":"sequence_inspect","expect":{
       "clip_order":["s1-hook","s2-tide","s3-type","s4-cta"],
       "duration_s":17,"tolerance_s":0.05,"gaps":0,"overlaps":0}}},
    {"seq":3,"tool":"command_run","id":"file.saveAs","params":{"path":"out/dawn-tide.fcproj"},
     "verify":{"kind":"file_exists_nonempty","expect":{"min_bytes":2000}}},
    {"seq":4,"tool":"render_preview","params":{"seconds":[3.967,4,11.967,12,16.967,17]},
     "verify":{"kind":"frames_rendered","expect":{"count":6}}}
  ],
  "review_matrix":{"boundaries":[4,12,17],
    "frames":[3.967,4,11.967,12,16.967,17]},
  "whitelist_note": "steps reference only whitelisted tools/command ids; assemble check refuses anything else"
}
```
Every path is project-relative (the v2 defect is gone); boundaries 4/12/17 and
the ±1-frame review matrix match the board promise. The schema validates the
plan (tested in `engine/test/assemble.test.mjs`).

## 2. Check-path proof (synthetic report — NOT execution evidence)

A report was hand-authored with observed values and a loud `note` field:
`"SYNTHETIC report for check-path proof only - NOT filmcraft execution evidence"`.
It was deliberately made with `observed` ≠ `expect` shapes (inspect values carry
a `source` field, `frames_rendered` carries a `renderer` field) so the
`suspicious-copy` heuristic stays quiet.

```
$ astalene assemble <copy> check --json
{ "verdict": "green", "findings": [
    {"code":"assemble.verified","severity":"info",
     "message":"assemble report matches the plan: every step ok, verifies green, hashes and IR bound"} ] }
```
This proves the **verifier** half only: step coverage, verify arithmetic,
artifact hashes, current IR hash, and whitelist. It is **not** proof that a
filmcraft sequence was built.

## 3. Boundary-frame previews (local ffmpeg, NOT filmcraft)

Two frames were extracted from the existing local master for visual disposition:

| t | path | sha256 |
|---|---|---|
| 3.967 | `out/previews/3.967.png` | `6fb6a2a143ebb119f2c2ad8f077215d0f93d605e7d95927222ca09ff9cb9c09d` |
| 4.000 | `out/previews/4.png` | `e3bd43eace76bcd1536016b6f6c7c40ca3cf6427aba830c34c8792995d8b9c6c` |

They are local ffmpeg stills from `out/video.mp4`, not `render_preview` output
from filmcraft. They are recorded here only to show the review matrix times are
well-formed and decodable.

## 4. Honest gap — execution half NOT RUN

`filmcraft-cli` is on PATH and the doctor discovers a stdio MCP command from the
local agent config, but this harness does not expose filmcraft MCP tools to the
agent, and the engine is forbidden from driving MCP itself (Q10). Therefore:

- `media_import` / `file.newSequence` / `file.saveAs` / `render_preview` were
  **not executed** against filmcraft; no .fcproj was produced by this run.
- The green report above is synthetic; `gates request final` with **real**
  assembly evidence remains unverified end to end.
- No completion claim is made for the execution half. The plan+check halves are
  proven by the fixture suite and this real-data plan/check run; the human
  final gate watching the scrubbed .fcproj remains the backstop (Q10).

## 5. V2 shim

The original absolute-path v2 plan was copied into a temp project and loaded via
`node engine/assemble-plan.mjs <dir> --json`: `assemble.legacy-plan` info finding,
exit 0, file hash unchanged (read-only). `assemble check` on that v2 file returns
`assemble.plan-version` with a regenerate hint.
