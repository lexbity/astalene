// astalene manager UI - vanilla, talks to the Rust commands via withGlobalTauri.
const { invoke } = window.__TAURI__.core;

const $ = id => document.getElementById(id);
const state = { platform: null, doctor: null };

function status(msg) { $('status').textContent = msg; }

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
        <td><code>${a.skillDir}/</code></td>
        <td>${a.instructions}</td>
        <td class="fix">${a.mcpFile ? `<code>${a.mcpFile}</code><span class="layer">${a.mcpNote}</span>` : `<span class="layer">${a.mcpNote}</span>`}</td>`;
      body.appendChild(tr);
    }
    $('agents-table').classList.remove('hidden');
    // filmcraft transport row (discovered from this machine's agent configs)
    const tr = document.createElement('tr');
    const fc = doc.filmcraft;
    tr.innerHTML = `<td><code>filmcraft</code> · MCP NLE</td>
      <td><span class="status ${fc ? 'ok' : 'warn'}">${fc ? 'discovered' : 'not discovered'}</span></td>
      <td>${fc ? (fc.transport === 'stdio' ? '<code>stdio</code>' : '<code>http</code>') : '<span class="layer">import filmcraft in any agent, or set AST_FILMCRAFT_CMD</span>'}</td>
      <td></td>
      <td></td>
      <td class="fix">${fc ? `<code>${fc.transport === 'stdio' ? fc.command.join(' ') : fc.url}</code><span class="layer">via ${fc.source}</span>` : '<span class="layer">workspace configs will omit filmcraft until discovered</span>'}</td>`;
    body.appendChild(tr);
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
  const agents = ['zcode', 'claude-code', 'opencode'].filter(id => $(`agent-${id}`).checked);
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
      agents: agents.length === 3 ? null : agents,
      filmcraftCmd: fcCmd || null, filmcraftUrl: fcCmd ? null : (fcUrl || null),
    });
    status('');
  } catch (e) {
    out.textContent = String(e);
    out.classList.add('error');
  } finally {
    $('ws-btn').disabled = false;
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
  $('platform-path').textContent = res.platform;
  $('platform-path').title = `candidates probed: ${(res.candidates ?? []).join(', ')}`;
}

async function init() {
  // tabs
  for (const tab of document.querySelectorAll('.tab')) {
    tab.addEventListener('click', () => {
      for (const t of document.querySelectorAll('.tab')) t.classList.toggle('active', t === tab);
      for (const p of document.querySelectorAll('.tabpane')) p.classList.toggle('hidden', p.id !== `tab-${tab.dataset.tab}`);
    });
  }
  $('doctor-btn').addEventListener('click', runDoctor);
  $('setup-dry').addEventListener('click', () => runSetup(true));
  $('setup-run').addEventListener('click', () => runSetup(false));
  $('agents-btn').addEventListener('click', runAgents);
  $('ws-btn').addEventListener('click', createWorkspace);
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
}

init();
