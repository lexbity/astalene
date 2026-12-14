// The feedback editor: CodeMirror 6, bundled to vendor/editor.bundle.js (committed;
// `npm run build:editor` regenerates). Exposes one thing on window: AstEditor.
// The note is plain text recorded verbatim into the gates ledger - no markup magic.
import { EditorView, basicSetup } from 'codemirror';
import { keymap, placeholder } from '@codemirror/view';
import { indentWithTab, history } from '@codemirror/commands';

const isDark = () => document.documentElement.dataset.theme === 'dark'
  || (document.documentElement.dataset.theme !== 'light'
    && window.matchMedia('(prefers-color-scheme: dark)').matches);

const theme = () => EditorView.theme({
  '&': { height: '100%', fontSize: '13px', background: 'transparent', color: 'var(--ink)' },
  '.cm-gutters': { background: 'transparent', border: 'none', color: 'var(--muted)' },
  '.cm-activeLine': { background: 'rgba(127,127,127,0.08)' },
  '.cm-content': { fontFamily: 'ui-monospace, monospace', caretColor: 'var(--accent)' },
  '.cm-placeholder': { color: 'var(--muted)' },
  '&.cm-focused': { outline: 'none' },
  '&.cm-focused .cm-selectionBackground, ::selection': { background: 'rgba(127,127,127,0.25)' },
}, { dark: isDark() });

window.AstEditor = {
  // mount(el, text, placeholder) -> view; caller keeps the view and reads .value(view) on save
  mount(el, text = '', placeholderText = '') {
    const view = new EditorView({
      doc: text,
      extensions: [basicSetup, history(), keymap.of([indentWithTab]), EditorView.lineWrapping,
        placeholderText ? placeholder(placeholderText) : [], theme()],
      parent: el,
    });
    view.focus();
    return view;
  },
  value: view => view.state.doc.toString(),
};
