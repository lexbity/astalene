# comfyui-templates — API-format workflow templates (engine/comfy.mjs patches them)

Patch points (skills/backends/comfyui): every `seed`/`noise_seed` ← item seed;
first non-negative `text` input ← item prompt; `Save*` `filename_prefix` ← `gen/<item-id>`.

Template keys become ComfyUI node IDs — NO extra keys (a `_comment` key 500s the
/prompt endpoint). Curate notes here or per-template as a sibling .md.

- `audio-music` — local text-to-music via Stable Audio 3 medium
  (`stable_audio_3_medium_base.safetensors`), 16 s beds; −14 LUFS mastering happens
  in the mix path (mix-audio.py).
