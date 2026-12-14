// Inbox: per-project review mail, Gmail-style. A UX metaphor over the CLI — the
// ledger, packets and IR are READ here for display; every decision goes through
// gates_decide(), which spawns `astalene gates ... --via manager` (origin
// "manager"). The manager never hashes, derives gate state, or mutates a project.
// Reading is inline: the expanded card carries the evidence AND the feedback
// editor — approve rides the note, deny requires it.
(() => {  // classic script: scope everything, app.js re-declares these names
const { invoke } = window.__TAURI__.core;

window.Inbox = (() => {
  const $ = id => document.getElementById(id);
  const state = {
    platform: null, ws: '', projects: [], project: null, items: [],
    view: 'inbox', search: '', expanded: -1, selected: new Set(),
    denyView: null, denyTarget: null, notes: new Map(), apTarget: null,
  };
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const keyOf = it => it.kind === 'gate' ? `gate:${it.stage}:${it.packet}` : it.kind === 'gen' ? `gen:${it.id}` : `finding:${it.code}|${it.message}`;
  const flagsKey = () => `astalene-manager:flags:${state.project ?? ''}`;
  const flagSet = () => new Set(JSON.parse(localStorage.getItem(flagsKey()) ?? '[]'));
  const isFlagged = it => flagSet().has(keyOf(it));
  const toggleFlag = it => {
    const s = flagSet(); const k = keyOf(it);
    s.has(k) ? s.delete(k) : s.add(k);
    localStorage.setItem(flagsKey(), JSON.stringify([...s]));
  };
  const readKey = () => `astalene-manager:read:${state.project ?? ''}`;
  const readSet = () => new Set(JSON.parse(localStorage.getItem(readKey()) ?? '[]'));
  const markRead = k => { const s = readSet(); s.add(k); localStorage.setItem(readKey(), JSON.stringify([...s])); };
  const effectiveUnread = it => it.kind === 'finding' ? (it.unread && !readSet().has(`${it.code}|${it.message}`)) : it.unread;
  const hue = slug => [...slug].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);

  const err = msg => { const e = $('status'); if (e) e.textContent = msg ?? ''; };
  const fail = e => err(String(e));

  // ---- rail ----
  async function scan() {
    state.ws = $('in-ws').value.trim();
    if (!state.ws) { err('set a workspace folder first'); return; }
    localStorage.setItem('astalene-manager:ws', state.ws);
    try {
      const doc = await invoke('list_projects', { platform: state.platform, ws: state.ws });
      state.projects = doc.projects ?? [];
      $('in-projects').innerHTML = state.projects.length
        ? state.projects.map(p => {
          const c = `hsl(${hue(p.slug)}, 62%, 52%)`;
          return `<button class="rail-item project" data-dir="${esc(p.dir)}"><span class="pdot" style="background:${c}"></span> <span>${esc(p.slug)}</span></button>`;
        }).join('')
        : '<div class="rail-mini">no projects found (plan/json/timeline.json)</div>';
      for (const b of document.querySelectorAll('#in-projects .project'))
        b.addEventListener('click', () => openProject(b.dataset.dir, b));
      const saved = localStorage.getItem('astalene-manager:project');
      if (saved) {
        const btn = [...document.querySelectorAll('#in-projects .project')].find(b => b.dataset.dir === saved);
        if (btn) await openProject(saved, btn);
      }
    } catch (e) { fail(e); }
  }

  async function openProject(dir, btn) {
    for (const b of document.querySelectorAll('#in-projects .project')) b.classList.toggle('active', b === btn);
    state.project = dir; state.expanded = -1; state.selected.clear();
    localStorage.setItem('astalene-manager:project', dir);
    await refresh();
  }

  async function refresh() {
    if (!state.project) return;
    try {
      const doc = await invoke('gates_inbox', { platform: state.platform, project: state.project });
      state.items = doc.items ?? [];
      // keep an expanded mail open across refreshes when its item survives
      if (state.expanded >= 0) {
        const key = keyOf(state.items[state.expanded] ?? {});
        const at = state.items.findIndex(it => keyOf(it) === key);
        state.expanded = at; // -1 when the item is gone (decided & replaced)
      }
      renderRailCounts(); renderList();
      err('');
    } catch (e) { fail(e); }
  }

  function renderRailCounts() {
    const unread = state.items.filter(effectiveUnread);
    $('rail-unread').textContent = unread.length || '';
    $('rail-gates').textContent = state.items.filter(i => i.kind === 'gate' && i.unread).length || '';
    $('in-range').textContent = state.project ? `${unread.length} unread · ${state.items.length} total` : '';
  }

  // ---- list ----
  const matchView = it => {
    switch (state.view) {
      case 'inbox': return !(it.kind === 'gate' && !it.unread);
      case 'flagged': return isFlagged(it);
      case 'gates': return it.kind === 'gate' && it.unread;
      case 'gen': return it.kind === 'gen';
      case 'finding': return it.kind === 'finding';
      case 'archive': return it.kind === 'gate' && !it.unread;
      default: return true;
    }
  };
  const matchSearch = it => {
    const q = state.search.toLowerCase();
    if (!q) return true;
    const hay = it.kind === 'gate' ? `${it.stage} ${it.packet} ${it.note ?? ''}`
      : it.kind === 'gen' ? `${it.id} ${it.workflow} ${it.out ?? ''}`
      : `${it.code} ${it.message ?? ''} ${it.fix ?? ''}`;
    return hay.toLowerCase().includes(q);
  };
  const fromOf = it => it.kind === 'gate'
    ? (it.unread ? `${it.stage} gate` : `${it.decision}: ${it.stage}`)
    : it.kind === 'gen' ? `gen · ${it.id}` : it.code;
  const subjectOf = it => it.kind === 'gate'
    ? (it.unread ? `review request — packet ${it.packet ?? '?'}` : (it.note ? it.note : it.decision))
    : it.kind === 'gen' ? it.workflow
    : (it.message ?? '').slice(0, 90);
  const snippetOf = it => it.kind === 'gate'
    ? (it.unread ? 'sheet + diff attached — read, then approve or deny' : `${it.origin ?? ''} ${(it.at ?? '').slice(0, 16)}`)
    : it.kind === 'gen' ? (it.out ?? '') : (it.fix ? `fix: ${it.fix}` : '');
  const whenOf = it => (it.at ?? '').replace('T', ' ').slice(5, 16);

  function renderList() {
    // stash the open editor's draft first: collapse/re-expand must never lose feedback
    if (state.denyView && state.expanded >= 0) {
      const open = state.items[state.expanded];
      if (open && open.kind !== 'finding') state.notes.set(keyOf(open), window.AstEditor.value(state.denyView));
    }
    const list = state.items.map((it, i) => ({ it, i })).filter(({ it }) => matchView(it) && matchSearch(it));
    $('in-range').textContent = state.project
      ? `${list.filter(({ it }) => effectiveUnread(it)).length} unread · ${list.length} shown`
      : '';
    if (!state.project) { $('in-list').innerHTML = '<div class="mail-empty muted">Pick a project in the left rail.</div>'; renderBulk(); return; }
    let html = '';
    for (const { it, i } of list) {
      const flagged = isFlagged(it);
      const unread = effectiveUnread(it);
      html += `<div class="mailrow ${unread ? 'unread' : ''} ${state.expanded === i ? 'expanded' : ''}" data-i="${i}">
        <input type="checkbox" data-sel="${i}" ${state.selected.has(i) ? 'checked' : ''} title="select for bulk actions" />
        <button class="star ${flagged ? 'on' : ''}" data-flag="${i}" title="flag for follow-up">${flagged ? '★' : '☆'}</button>
        <span class="from">${esc(fromOf(it))}</span>
        <span class="line"><span class="subject">${esc(subjectOf(it))}</span>${it.kind === 'finding' ? ` <span class="status ${it.severity === 'error' ? 'fail' : it.severity === 'warn' ? 'warn' : 'skip'}">${esc(it.severity)}</span>` : ''} <span class="snippet">— ${esc(snippetOf(it))}</span></span>
        <span class="when">${esc(whenOf(it))}</span>
      </div>`;
      if (state.expanded === i) html += expandedHTML(it, i);
    }
    $('in-list').innerHTML = html || '<div class="mail-empty muted">nothing here — the queue is clear.</div>';
    wireList();
    if (state.expanded >= 0) mountCardEditor(state.items[state.expanded]);
    renderBulk();
  }

  function expandedHTML(it, i) {
    const d = it.details ?? {};
    const pins = d.packet_json?.pins ?? [];
    const checklist = d.packet_json?.checklist ?? [];
    let h = `<div class="mailcard" data-card="${i}">`;
    h += `<h3>${it.kind === 'gate' ? `${esc(it.stage)} gate — packet ${esc(it.packet ?? '')}` : it.kind === 'gen' ? `generated — ${esc(it.id)}` : `finding — ${esc(it.code)}`}</h3>`;
    h += `<div class="meta mono">${esc(it.kind === 'gen' ? `${it.workflow} · seed ${it.seed ?? '?'}` : `from ${it.from || 'agent'} · ${(it.at ?? '').replace('T', ' ').slice(0, 16)}`)}</div>`;
    if (it.kind === 'gate' && !it.unread) h += it.note ? `<blockquote>${esc(it.note)}</blockquote>` : '';
    if (d.primer) h += `<div class="primer">${esc(d.primer)}</div>`;
    h += `<div class="imgs" data-role="imgs"></div>`;
    if (checklist.length) {
      h += '<h4 class="small muted" style="margin:10px 0 2px">checklist</h4><div class="checklist">';
      for (const c of checklist)
        h += `<div class="check ${esc(c.kind)}"><span class="mark">${c.kind === 'derived' ? '•' : c.kind === 'rubric' ? '[r]' : '[check]'}</span>${esc(c.item).replace(/\n/g, '<br/>')}</div>`;
      h += '</div>';
    }
    if (pins.length) {
      h += '<h4 class="small muted" style="margin:10px 0 2px">what approval binds (pins)</h4><div class="pins">';
      for (const p of pins) h += `<div><code>${esc(p.role)}</code> = <code>${esc(p.path)}</code> @ <span class="layer">${esc(String(p.hash).slice(0, 12))}</span></div>`;
      h += '</div>';
    }
    h += '<div class="feedback-label">feedback / revisions / changes — recorded verbatim with your decision:</div>';
    h += `<div class="note-editor" data-note="${i}"></div>`;
    h += '<div class="reader-actions">';
    if (it.kind === 'gate' && it.unread) h += '<button class="primary" data-approve>✓ Approve…</button><button class="danger" data-deny>✎ Deny</button>';
    if (it.kind === 'gen') h += '<button class="primary" data-pick>✓ Record pick</button>';
    h += `<button data-reveal>↗ Open in file manager</button>`;
    if (it.kind === 'finding') h += '<button data-read>Mark read</button>';
    h += '</div></div>';
    return h;
  }

  async function mountCardEditor(it) {
    const i = state.expanded;
    const card = document.querySelector(`.mailcard[data-card="${i}"]`);
    if (!card) return;
    // evidence images (confined read_asset → data URLs)
    const imgs = card.querySelector('[data-role="imgs"]');
    const targets = it.kind === 'gate' ? [it.details?.sheet, it.details?.diff] : it.kind === 'gen' ? [it.out] : [];
    for (const rel of targets.filter(Boolean)) {
      const img = document.createElement('img');
      img.className = 'packet-img'; img.alt = rel;
      try { img.src = await invoke('read_asset', { platform: state.platform, project: state.project, rel }); } catch { /* keep alt */ }
      imgs.appendChild(img);
    }
    // the feedback editor: reading IS editing here
    const holder = card.querySelector('[data-note]');
    if (holder && it.kind !== 'finding') {
      if (state.denyView) { state.denyView.destroy(); state.denyView = null; }
      state.denyView = window.AstEditor.mount(holder, state.notes.get(keyOf(it)) ?? '',
        'feedback, revisions, changes — what should change, or why this works');
      state.denyView.__key = keyOf(it);
    }
    card.querySelector('[data-approve]')?.addEventListener('click', () => openApprove(it));
    card.querySelector('[data-deny]')?.addEventListener('click', () => decideDeny(it));
    card.querySelector('[data-pick]')?.addEventListener('click', () => decidePick(it));
    card.querySelector('[data-reveal]')?.addEventListener('click', () => reveal(it.kind === 'gate' ? (it.details?.sheet ?? 'plan') : it.kind === 'gen' ? (it.out ?? '.') : '.'));
    card.querySelector('[data-read]')?.addEventListener('click', () => { markRead(`${it.code}|${it.message}`); renderList(); });
  }

  const noteOf = it => {
    const v = state.denyView && state.denyView.__key === keyOf(it) ? window.AstEditor.value(state.denyView) : (state.notes.get(keyOf(it)) ?? '');
    state.notes.set(keyOf(it), v);
    return v.trim();
  };

  async function decideDeny(it) {
    const note = noteOf(it);
    if (!note) { err('type feedback first — the note drives the revision'); return; }
    try {
      await invoke('gates_decide', { platform: state.platform, project: state.project, action: 'reject', stage: it.stage, packet: it.packet, note });
      state.expanded = -1;
      await refresh();
    } catch (e) { fail(e); }
  }

  async function decidePick(it) {
    const picked = (it.out ?? '').split('/').pop();
    try {
      await invoke('gates_decide', { platform: state.platform, project: state.project, action: 'pick', batch: it.id, picked, note: noteOf(it) || null });
      state.expanded = -1;
      await refresh();
    } catch (e) { fail(e); }
  }

  // ---- approve: the confirm dialog is the manager-side twin of the tty prompt ----
  function openApprove(it) {
    state.apTarget = it;
    const d = it.details ?? {};
    const pins = d.packet_json?.pins ?? [];
    const checklist = d.packet_json?.checklist ?? [];
    $('ap-stage').textContent = `${it.stage} (${it.packet ?? ''})`;
    $('ap-note').textContent = noteOf(it) ? `note: ${noteOf(it)}` : '(no feedback recorded)';
    $('ap-confirmed').checked = false;
    $('ap-send').disabled = true;
    $('ap-pins').innerHTML = pins.length
      ? pins.map(p => `<div><code>${esc(p.role)}</code> = <code>${esc(p.path)}</code> @ <span class="layer">${esc(String(p.hash).slice(0, 12))}</span></div>`).join('')
      : '<p class="muted">no pins (legacy/fixture)</p>';
    $('ap-checklist').innerHTML = checklist.slice(0, 8).map(c => `<div class="check ${esc(c.kind)}"><span class="mark">${c.kind === 'derived' ? '•' : '[check]'}</span>${esc(c.item).split('\n')[0]}</div>`).join('');
    $('approve-modal').classList.remove('hidden');
  }

  // ---- bulk ----
  function renderBulk() {
    const bar = $('bulkbar');
    const n = state.selected.size;
    bar.classList.toggle('hidden', n === 0);
    if (!n) return;
    const kinds = [...state.selected].map(i => state.items[i]?.kind);
    $('bulk-n').textContent = `${n} selected`;
    $('bulk-pick').classList.toggle('hidden', !kinds.includes('gen'));
    $('bulk-read').classList.toggle('hidden', !kinds.includes('finding'));
  }

  async function bulkPick() {
    const gens = [...state.selected].map(i => state.items[i]).filter(it => it?.kind === 'gen');
    for (const it of gens) {
      try {
        await invoke('gates_decide', { platform: state.platform, project: state.project, action: 'pick', batch: it.id, picked: (it.out ?? '').split('/').pop() });
      } catch (e) { fail(e); return; }
    }
    state.selected.clear();
    state.expanded = -1;
    await refresh();
  }
  function bulkRead() {
    for (const i of state.selected) {
      const it = state.items[i];
      if (it?.kind === 'finding') markRead(`${it.code}|${it.message}`);
    }
    state.selected.clear();
    renderList();
  }

  // ---- wiring ----
  function wireList() {
    for (const row of document.querySelectorAll('#in-list .mailrow')) {
      const i = +row.dataset.i;
      row.addEventListener('click', e => {
        if (e.target.closest('input,button')) return;
        state.expanded = state.expanded === i ? -1 : i;
        renderList();
      });
      row.querySelector(`input[data-sel="${i}"]`)?.addEventListener('click', e => {
        e.stopPropagation();
        e.target.checked ? state.selected.add(i) : state.selected.delete(i);
        renderBulk();
      });
      row.querySelector(`button[data-flag="${i}"]`)?.addEventListener('click', e => {
        e.stopPropagation();
        toggleFlag(state.items[i]);
        renderList();
      });
    }
    $('bulk-pick').onclick = bulkPick;
    $('bulk-read').onclick = bulkRead;
    $('bulk-clear').onclick = () => { state.selected.clear(); renderList(); };
  }

  async function reveal(rel) {
    try { await invoke('reveal_path', { platform: state.platform, project: state.project, rel }); }
    catch (e) { fail(e); }
  }

  async function init(platform) {
    state.platform = platform;
    $('in-ws').value = localStorage.getItem('astalene-manager:ws') ?? '';
    $('in-scan').addEventListener('click', scan);
    $('global-search').addEventListener('input', e => { state.search = e.target.value.trim(); renderList(); });
    $('ap-cancel').addEventListener('click', () => $('approve-modal').classList.add('hidden'));
    $('ap-confirmed').addEventListener('change', e => { $('ap-send').disabled = !e.target.checked; });
    $('ap-send').addEventListener('click', async () => {
      const it = state.apTarget;
      if (!it) return;
      try {
        await invoke('gates_decide', { platform: state.platform, project: state.project, action: 'approve', stage: it.stage, packet: it.packet, note: noteOf(it) || null });
        $('approve-modal').classList.add('hidden');
        state.expanded = -1;
        await refresh();
      } catch (e) { fail(e); }
    });
    if ($('in-ws').value) await scan();
    window.addEventListener('focus', refresh);
  }

  function setView(v) { state.view = v; state.expanded = -1; renderList(); }

  return { init, refresh, setView };
})();
})();
