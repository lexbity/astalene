// astalene manager UI - vanilla, talks to the Rust commands via withGlobalTauri.
const { invoke } = window.__TAURI__.core;

const $ = id => document.getElementById(id);
const state = { platform: null, doctor: null };

function status(msg) { $('status').textContent = msg; }

/* ---- theme: light modeled on the UX draft, dark from the platform palette.
   System preference by default; the toggle pins a choice in localStorage. ---- */
function applyTheme(t) {
  if (t) document.documentElement.dataset.theme = t;
  else delete document.documentElement.dataset.theme;
  localStorage.setItem('astalene-manager:theme', t ?? '');
}
function initTheme() {
  const saved = localStorage.getItem('astalene-manager:theme');
  if (saved) document.documentElement.dataset.theme = saved;
  $('theme-toggle').addEventListener('click', () => {
    const darkNow = document.documentElement.dataset.theme === 'dark'
      || (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);
    applyTheme(darkNow ? 'light' : 'dark');
  });
}

/* ---- rail: mail views drive Inbox; tab-* views show a platform pane ---- */
function setView(view) {
  for (const b of document.querySelectorAll('.rail-item')) b.classList.toggle('active', b.dataset.view === view);
  const isPlatform = view.startsWith('tab-');
  $('view-mail').classList.toggle('hidden', isPlatform);
  for (const p of document.querySelectorAll('.mainpane [id^="view-tab-"]'))
    p.classList.toggle('hidden', p.id !== `view-${view}`);
  if (!isPlatform) Inbox.setView(view);
}
function initRail() {
  for (const b of document.querySelectorAll('.rail-item[data-view]'))
    b.addEventListener('click', () => setView(b.dataset.view));
}

function renderDoctor(doc) {
  state.doctor = doc;
  const body = $('doctor-body');
  body.innerHTML = '';
  for (const c of doc.checks) {
    const tr = document.createElement('tr');
    const statusCell = c.required
      ? c.status
      : `${c.status}<span class="layer">(optional)</span>`;
    let fix = '';
    if (c.fix && ['miss', 'fail'].includes(c.status)) {
      const parts = [];
      for (const cmd of c.fix.commands ?? []) {
        parts.push(`<span class="layer">[${c.fix.layer}]</span><code>${cmd}</code>`);
      }
      for (const alt of c.fix.alternatives ?? []) {
        for (const cmd of alt.commands ?? []) {
          parts.push(`<span class="layer">[${alt.layer}]</span><code>${cmd}</code>`);
        }
      }
      if (c.fix.note) parts.push(`<span class="layer">${c.fix.note}</span>`);
      fix = parts.join('<br/>');
    }
    tr.innerHTML = `<td><code>${c.id}</code></td>
      <td><span class="status ${c.status}">${statusCell}</span></td>
      <td>${c.detail}</td>
      <td class="fix">${fix}</td>`;
    body.appendChild(tr);
  }
  const s = doc.summary;
  const sum = $('doctor-summary');
  sum.classList.remove('hidden', 'ok', 'gaps');
  sum.classList.add(doc.ok ? 'ok' : 'gaps');
  sum.textContent = doc.ok
    ? `environment ready — ${doc.checks.length} checks, ${s.warnings} optional warning${s.warnings === 1 ? '' : 's'}`
    : `${s.required_gaps} required gap${s.required_gaps > 1 ? 's' : ''}, ${s.warnings} optional warning${s.warnings === 1 ? '' : 's'} — fix system rows with the printed commands, then Apply the automatic layer`;
  $('doctor-table').classList.remove('hidden');
  $('doctor-error').classList.add('hidden');
}

async function runDoctor() {
  const btn = $('doctor-btn');
  btn.disabled = true;
  status('running doctor…');
  try {
    renderDoctor(await invoke('run_doctor', { platform: state.platform }));
    status('');
  } catch (e) {
    const pre = $('doctor-error');
    pre.textContent = String(e);
    pre.classList.remove('hidden');
    status('');
  } finally {
    btn.disabled = false;
  }
}

async function runSetup(dryRun) {
  const out = $('setup-output');
  for (const id of ['setup-dry', 'setup-run']) $(id).disabled = true;
  $('setup-busy').classList.remove('hidden');
  out.classList.remove('hidden', 'error');
  out.textContent = dryRun ? 'planning…' : 'running…';
  try {
    out.textContent = await invoke('run_setup', { platform: state.platform, dryRun });
    if (!dryRun) await runDoctor();
    status('');
  } catch (e) {
    out.textContent = String(e);
    out.classList.add('error');
  } finally {
    for (const id of ['setup-dry', 'setup-run']) $(id).disabled = false;
    $('setup-busy').classList.add('hidden');
  }
}

async function runAgents() {
  const btn = $('agents-btn');
  btn.disabled = true;
  status('scanning agents…');
  try {
    const doc = await invoke('run_agents', { platform: state.platform });
    const body = $('agents-body');
    body.innerHTML = '';
    for (const a of doc.agents) {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td><code>${a.id}</code> · ${a.name}</td>
        <td><span class="status ${a.installed ? 'ok' : 'warn'}">${a.installed ? 'installed' : 'not found'}</span></td>
        <td><code>${a.launch}</code></td>
        <td>${a.skillDir ? `<code>${a.skillDir}/</code>` : '<span class="layer">doctrine via AGENTS.md</span>'}</td>
        <td>${a.instructions}</td>
        <td class="fix">${a.mcpFile ? `<code>${a.mcpFile}</code><span class="layer">${a.mcpNote}</span>` : `<span class="layer">${a.mcpNote}</span>`}</td>`;
      body.appendChild(tr);
    }
    $('agents-table').classList.remove('hidden');
    // one row per craft MCP server (discovered from this machine's agent configs)
    for (const s of doc.servers ?? []) {
      const d = s.mcp;
      const tr = document.createElement('tr');
      tr.innerHTML = `<td><code>${s.id}</code> · craft MCP</td>
        <td><span class="status ${d ? 'ok' : 'warn'}">${d ? 'discovered' : 'not discovered'}</span></td>
        <td>${d ? (d.transport === 'stdio' ? '<code>stdio</code>' : '<code>http</code>') : `<span class="layer">${s.hint}</span>`}</td>
        <td></td>
        <td></td>
        <td class="fix">${d ? `<code>${d.transport === 'stdio' ? d.command.join(' ') : d.url}</code><span class="layer">via ${d.source}</span>` : `<span class="layer">workspace configs will omit ${s.id} until discovered</span>`}</td>`;
      body.appendChild(tr);
    }
    $('agents-error').classList.add('hidden');
    status('');
  } catch (e) {
    const pre = $('agents-error');
    pre.textContent = String(e);
    pre.classList.remove('hidden');
    status('');
  } finally {
    btn.disabled = false;
  }
}

async function createWorkspace() {
  const out = $('ws-output');
  const dir = $('ws-path').value.trim();
  const slug = $('ws-slug').value.trim();
  const fcCmd = $('ws-fc-cmd').value.trim();
  const fcUrl = $('ws-fc-url').value.trim();
  const scCmd = $('ws-sc-cmd').value.trim();
  const gcCmd = $('ws-gc-cmd').value.trim();
  const boxes = [...document.querySelectorAll('#ws-agent-chips input[type=checkbox]')];
  const agents = boxes.filter(b => b.checked).map(b => b.id.replace(/^agent-/, ''));
  $('ws-btn').disabled = true;
  out.classList.remove('hidden', 'error');
  out.textContent = 'creating…';
  if (!agents.length) {
    out.textContent = 'select at least one agent';
    out.classList.add('error');
    $('ws-btn').disabled = false;
    return;
  }
  try {
    out.textContent = await invoke('create_workspace', {
      platform: state.platform, dir, project: slug || null,
      agents: agents.length === boxes.length ? null : agents,
      filmcraftCmd: fcCmd || null, filmcraftUrl: fcCmd ? null : (fcUrl || null),
      soundcraftCmd: scCmd || null, gridcraftCmd: gcCmd || null,
    });
    status('');
  } catch (e) {
    out.textContent = String(e);
    out.classList.add('error');
  } finally {
    $('ws-btn').disabled = false;
  }
}

/* ---- brand library tab ---- */
async function runBrands() {
  const btn = $('brand-btn');
  btn.disabled = true;
  status('scanning brands…');
  try {
    const doc = await invoke('brand_list', { platform: state.platform, workspace: $('brand-ws').value.trim() || null });
    const body = $('brand-body');
    body.innerHTML = '';
    for (const b of doc.brands) {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td><code>${b.name}</code></td>
        <td>${b.source}</td>
        <td><span class="status ${b.filled ? 'ok' : 'warn'}">${b.filled ? 'filled' : 'ASK ME open'}</span></td>
        <td><code>${b.dir}</code></td>`;
      body.appendChild(tr);
    }
    $('brand-table').classList.remove('hidden');
    $('brand-error').classList.add('hidden');
    status('');
  } catch (e) {
    const pre = $('brand-error');
    pre.textContent = String(e);
    pre.classList.remove('hidden');
    status('');
  } finally {
    btn.disabled = false;
  }
}

async function initBrand() {
  const out = $('brand-output');
  out.classList.remove('hidden', 'error');
  out.textContent = 'stubbing…';
  try {
    out.textContent = await invoke('brand_init', {
      platform: state.platform, ws: $('brand-ws').value.trim(), name: $('brand-name').value.trim(),
    });
    await runBrands();
    status('');
  } catch (e) {
    out.textContent = String(e);
    out.classList.add('error');
  }
}

async function adoptBrand() {
  const out = $('brand-output');
  out.classList.remove('hidden', 'error');
  out.textContent = 'adopting…';
  try {
    out.textContent = await invoke('style_adopt', {
      platform: state.platform, project: $('adopt-project').value.trim(),
      brand: $('adopt-brand').value.trim(), workspace: $('adopt-ws').value.trim() || null,
    });
    status('');
  } catch (e) {
    out.textContent = String(e);
    out.classList.add('error');
  }
}

function renderPlatform(res) {
  state.platform = res.platform;
  const chip = $('platform-chip');
  if (!res.platform) {
    chip.classList.add('hidden');
    $('adopt').classList.remove('hidden');
    $('content').classList.add('hidden');
    return;
  }
  $('adopt').classList.add('hidden');
  $('content').classList.remove('hidden');
  chip.classList.remove('hidden');
  $('platform-version').textContent = `v${res.version ?? '?'}`;
  chip.title = `${res.platform}\ncandidates probed: ${(res.candidates ?? []).join(', ')}`;
}

async function init() {
  initTheme();
  initRail();
  $('doctor-btn').addEventListener('click', runDoctor);
  $('setup-dry').addEventListener('click', () => runSetup(true));
  $('setup-run').addEventListener('click', () => runSetup(false));
  $('agents-btn').addEventListener('click', runAgents);
  $('ws-btn').addEventListener('click', createWorkspace);
  $('brand-btn').addEventListener('click', runBrands);
  $('brand-init-btn').addEventListener('click', initBrand);
  $('adopt-btn2').addEventListener('click', adoptBrand);
  $('adopt-btn').addEventListener('click', async () => {
    const err = $('adopt-error');
    err.textContent = '';
    try {
      await invoke('adopt_platform', { path: $('adopt-path').value.trim() });
      renderPlatform(await invoke('resolve_platform'));
    } catch (e) {
      err.textContent = String(e);
    }
  });

  renderPlatform(await invoke('resolve_platform'));
  Inbox.init(state.platform);
}

init();
