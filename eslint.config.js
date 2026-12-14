// Minimal eslint: bug-class rules only. The dense hand-formatted house style is
// deliberate - no stylistic rules, no prettier. Add a rule when it catches a real
// bug class, not to enforce taste.
import js from '@eslint/js';
import globals from 'globals';

export default [
  {
    // projects = local working state; vendor = third-party minified; compositions
    // (*.html) are prose+markup with their own gates (hyperframes lint, prover).
    // D12: name the generated/vendor boundary inside projects explicitly - the
    // broad projects/** ignore is the real gate, these entries document it and
    // keep the boundary from widening silently if that ignore ever narrows;
    // target/dist/artifacts = cargo/tauri/goreleaser build output (generated and
    // release-packaged copies of engine files must not be linted);
    // devdocs = gitignored local working state (reference repos, never shipped).
    ignores: ['node_modules/**', 'projects/**', 'projects/**/vendor/**', 'projects/**/out/**',
      'devdocs/**', 'docs/**', '**/vendor/**', '**/*.html', '**/target/**', 'dist/**', 'artifacts/**'],
  },
  js.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'module',
      globals: { ...globals.node },
    },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
      'no-console': 'off', // console IS the CLI interface here
    },
  },
  {
    // harness files that carry PAGE-SIDE code (p.evaluate callbacks, injected page
    // scripts): the callbacks run in Chromium, so browser globals are their API
    files: [
      'engine/motion-kit.js', '**/motion-kit.js',
      'engine/check.mjs', 'engine/seek-render.mjs', 'engine/stills.mjs', 'engine/scene-build.mjs',
      'engine/critic.mjs',
    ],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    // the manager's webview frontend runs in the Tauri webview - browser globals,
    // plus the script-tag globals (editor bundle, inbox module) that esbuild/script
    // order provide at runtime
    files: ['manager/ui/**/*.js'],
    languageOptions: { globals: { ...globals.browser, Inbox: 'readonly', AstEditor: 'readonly', __TAURI__: 'readonly' } },
  },
];
