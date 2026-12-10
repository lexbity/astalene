// Shared style scaffolds (S7 + brand library): one source for the ASK-ME stubs
// used by `astalene new` (project style/) and `astalene brand init` (library).
// ASK ME placeholders are schema-valid so style lint reports them as errors
// until the human fills them - the mechanical form of "ASK ME" from
// motion-graphics-skills' brand intake.
const FALLBACK = { base_unit_ms: 220, stagger_rhythm_ms: 45, overshoot_budget: 0.02, damping_min: 0.72 };

export function motionStub(cell = {}, tone = 'ASK ME') {
  const c = { ...FALLBACK, ...(cell ?? {}) }; // the caller's cell always wins
  return {
    version: '1.0',
    note: 'EDIT THIS: canonical motion language (Q7). Run: astalene style <dir> render for the human MOTION.md.',
    tone, tone_overrides: {},
    base_unit_ms: c.base_unit_ms, easing_family: ['ASK ME'],
    enter_policy: 'ASK ME', transition_family: 'ASK ME',
    stagger_rhythm_ms: c.stagger_rhythm_ms, hold_discipline: 'ASK ME',
    overshoot_budget: c.overshoot_budget, damping_min: c.damping_min,
    banned_defaults: [], waivers: [],
  };
}

export function brandStub() {
  return {
    version: '1.0', note: 'EDIT THIS: brand intake (palette, type pair, voice, banned visuals).',
    palette: {
      bg: { hex: '#0d0f14', usage: 'ASK ME' },
      ink: { hex: '#eef2f5', usage: 'ASK ME' },
      accent: { hex: '#8a7cf6', usage: 'ASK ME' },
    },
    type: { display: 'ASK ME', data: 'ASK ME', display_weight: 400, data_weight: 700 },
    logos: [], voice: ['ASK ME', 'ASK ME', 'ASK ME'], banned_visuals: [],
  };
}
