---
name: astalene-comfyui
description: >
  Local generation stage via ComfyUI (127.0.0.1:8188): seed-pinned text-to-image and
  image-to-video assets for compositions. A production stage - gated like every other
  stage. Read together with skills/core/SKILL.md.
---

# astalene × ComfyUI (local generation: image, video, audio)

ComfyUI is the platform's local generation stage across **all three media types**:
- **image** — backdrops, textures, hero stills, storyboard frames (t2i workflows)
- **video** — short cinematic clips (img2video from a start frame, t2v); scene-length
  b-roll and establishing shots; rendered clips become `scenes[]` entries / composition
  `<video>` sources and go through the same probe/sheet loop as any footage
- **audio** — sound effects from prompts (footsteps, whooshes, ambience beds), music
  beds and stems; generated audio joins the mix path (mix-audio.py masters everything
  to −14 LUFS regardless of origin)

No cloud. Everything is **seed-pinned** — the same workflow + seed + prompt reproduces
the same asset, which keeps the determinism doctrine intact for generated inputs.
The client handles all output shapes (`images`, `gifs/videos`, `audio`) and tags each
ledger entry `kind: image|video|audio`.

## Rules (non-negotiable)

1. **Gated**: generation runs only after the brief gate (`astalene gates require brief`) — a draft of pre-production drives what to generate; the look gate reviews it for real.
   Generated assets are production inputs, and what to generate is a look decision.
2. **Ledgered in the IR**: every asset is a `generation.items[]` entry (workflow, prompt,
   seed, out, status). Prompts never live inside compositions — compositions reference the
   fetched file under `assets/gen/`.
3. **Provenance**: workflow template name + seed + prompt = reproducible. Re-running with
   the same triple must produce the same pixels (modulo sampler nondeterminism on some
   GPUs — note it in the ledger when observed).
4. **Probes apply to generated media too**: images get dimensions/format checks before
   use; generated video clips go through the same probe/sheet loop as any scene.

## Workflow templates

Exported from ComfyUI with "Save (API format)" into `assets/gen/workflows/<name>.json`.
The client patches, by input heuristics: every `seed`/`noise_seed` input ← item seed
(image, video AND audio samplers); first positive `CLIPTextEncode` ← item prompt
(negatives stay in the template); output-node `filename_prefix` ← `gen/<item-id>`
(SaveImage, VHS_VideoCombine, SaveAudio, SaveAnimatedWEBP). Negative prompts, samplers,
models and durations stay in the template (curated, not improvised per item).

Template families (add by exporting from your ComfyUI install):
`assets/gen/workflows/`
- `t2i-basic` — checkpoint → image (backdrops, textures, stills)
- `t2i-texture` — tiling textures
- `img2video-basic` — start frame → short cinematic clip (b-roll, establishing shots)
- `t2v-clip` — prompt → short clip (when the model supports it)
- `audio-sfx` — prompt → sound effect (impact/whoosh/ambience bed)
- `audio-music` — prompt/style → music bed or stem
- `upscale-basic` — image upscaler pass

Video clips: keep them short (2–8s); they are inserts, not sequences. Audio: 5–30s beds
and one-shots; music goes through the same −14 LUFS mastering as synth music.

## Commands

```bash
node engine/comfy.mjs doctor               # endpoint up?
node engine/comfy.mjs queue  <project>     # submit pending IR items
node engine/comfy.mjs status <project>     # poll, update ledger
node engine/comfy.mjs fetch  <project>     # pull outputs into assets/gen/, ledger paths
```

## Endpoints 

comfyui lives on http://127.0.0.1:8188/

freevideo (comfyui fork for local video generation) lives on http://127.0.0.1:8189/

## Pipeline placement

```
look gate ✓ (picture generation) | board gate ✓ (audio generation) → author
generation.items[] (what/why per board section) → queue → status → fetch → probe + sheet
the generated assets (they are MEDIA, review them like scenes) → use in compositions →
master as usual
```

Audio generation unlocks at the board gate (the audio_intent is part of what the board
approves); image/video generation unlocks at the look gate (the look governs imagery).

Style continuity (video-factory's pattern, applied locally): reuse one seed family per
project for visual consistency; judge generated stills against the approved look with a
human-reviewed sheet before they enter a composition; failed reviews go back as prompt
revisions with a NEW ledger entry (never edit a done entry silently).

## Gotchas ledger (ComfyUI-specific, earned on this machine)

1. **Multiple instances share one GPU.** A video-gen fork (e.g. FreeVideo) runs a
   resource-budget admission check and refuses when VRAM is held by the main instance's
   loaded models. Free them: `POST /free {"unload_models":true,"free_memory":true}` on
   the other instance, then re-queue. Schedule video generation so it doesn't race
   image/audio generation.
2. **UI-format exports vs API format**: "Save" writes the graph (nodes/links, possibly
   with SUBGRAPHS and PrimitiveNode literal nodes); "Save (API format)" writes what
   /prompt accepts. `engine/comfy-convert.mjs` converts — subgraph expansion, primitive
   inlining, dynamic-combo flattening, linked-widget value slots. Always convert, never
   hand-translate.
3. **Dynamic combos** (COMFY_DYNAMICCOMBO_V2/V3, e.g. SaveImageAdvanced's format) expand
   to `name` = selected key + `name.subwidget` = values; the converter reads the
   expansion schema from object_info.
4. **Hidden advanced widgets** (spec flag `advanced: true`) are NOT saved into
   widgets_values — fall back to the def's default when values run out.
5. **Per-item endpoints**: video forks may run on a different port; IR item `endpoint`
   overrides `generation.endpoint`. doctor any endpoint: `comfy.mjs doctor <url>`.
6. FreeVideo specifics: `seconds`/`width`/`height` are item-patchable; a resource
   refusal names the VRAM shortfall — retry after freeing, or drop
   `upscale_factor`/`two_pass`/seconds.
7. **Prompt patching is key-based, class-agnostic**: video/audio generators carry plain
   `text`/`prompt` string widgets on their own classes (FreeVideoGenerate, ACE-Step
   nodes) — never rely on CLIPText-class patterns. Template demo prompts get submitted
   verbatim if the patch misses, so for expensive renders (video) verify the RUNNING
   graph carries the item prompt before waiting: GET /queue → find the entry dict →
   check the generator node's text starts with the item prompt.
8. **FreeVideo normalizes unknown COMBO strings server-side**: an `overrides` value the
   fork's enum doesn't recognize (e.g. `upscale_factor: "1"` when its table only has "2")
   is silently replaced by the node default in the RUNNING graph — the /prompt POST still
   200s and `fill()` output is correct. Always re-check the queued entry's pinned inputs
   (same check as gotcha 7), not just the submit body.
9. **FreeVideo keyframes go through FreeVideoMedia, not a LoadImage link**: connecting a
   legacy IMAGE output straight into `FreeVideoGenerate.first` crashes at execute
   (`Boolean value of Tensor with more than one value is ambiguous` — their `any((first,…))`
   sees a bare tensor), and history records the error with EMPTY status_messages; the real
   message is in the instance's comfy.log. The supported path: FreeVideoMedia node with
   `assets` = JSON string of `[{"file":"<name in input dir>","role":"first"}]`, `media` out
   → `FreeVideoGenerate.media`. Roles: first/last/middle/reference.
