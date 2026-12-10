#!/usr/bin/env node
// Environment doctor v2 for astalene: the single dependency graph that the CLI,
// CI and the desktop manager all consume. Every check has an id, a status and a fix
// hint with per-distro commands.
//   node config/env-doctor.mjs                human table (exit 1 on required gaps)
//   node config/env-doctor.mjs --json         machine contract on stdout (pure JSON)
//   node config/env-doctor.mjs --comfy URL    override the ComfyUI endpoint probe
// Doctor approach: system-layer fixes are ADVISORY (the human runs the command);
// node/python-layer fixes are what `astalene setup` may run automatically.
// Statuses: ok | warn (optional, absent) | miss (required, absent) | fail (present, wrong) | skip (not applicable here).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverServer, MCP_SERVERS } from './agents.mjs';

export const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const DISTRO = distro();
const IS_WIN = process.platform === 'win32';
const NPM = IS_WIN ? 'npm.cmd' : 'npm';

// ---------- helpers ----------
const sh = (cmd, args) => { const r = spawnSync(cmd, args, { encoding: 'utf8' }); return r.status === 0 ? (r.stdout ?? '') : null; };
const exists = p => { try { return fs.existsSync(p); } catch { return false; } };

// distro family from /etc/os-release, so fix commands name the real package manager
function distro() {
  if (process.platform !== 'linux') return process.platform;
  try {
    const rel = fs.readFileSync('/etc/os-release', 'utf8');
    const grab = re => (rel.match(re) ?? [])[1] ?? '';
    const id = grab(/^ID="?([^"\n]+)"?/m);
    const like = grab(/^ID_LIKE="?([^"\n]+)"?/m);
    const fam = `${id} ${like}`;
    if (/arch/.test(fam)) return 'arch';
    if (/debian|ubuntu/.test(fam)) return 'debian';
    if (/fedora|rhel|centos/.test(fam)) return 'fedora';
    if (/suse/.test(fam)) return 'suse';
    if (/alpine/.test(fam)) return 'alpine';
    return 'unknown';
  } catch { return 'unknown'; }
}

// per-distro system commands, by check id (linux family | darwin | win32)
const SYS = {
  node: {
    arch: 'sudo pacman -S nodejs npm', debian: 'curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs',
    fedora: 'sudo dnf install nodejs npm', suse: 'sudo zypper install nodejs22', alpine: 'sudo apk add nodejs npm',
    darwin: 'brew install node', win32: 'winget install OpenJS.NodeJS.LTS',
    note: 'needs Node >= 22 (Debian/Ubuntu stable ship older - use the nodesource line)',
  },
  ffmpeg: {
    arch: 'sudo pacman -S ffmpeg', debian: 'sudo apt-get install -y ffmpeg', fedora: 'sudo dnf install -y ffmpeg',
    suse: 'sudo zypper install -y ffmpeg', alpine: 'sudo apk add ffmpeg',
    darwin: 'brew install ffmpeg', win32: 'winget install Gyan.FFmpeg',
  },
  chromium: {
    arch: 'sudo pacman -S chromium', debian: 'sudo apt-get install -y chromium', fedora: 'sudo dnf install -y chromium',
    suse: 'sudo zypper install -y chromium', alpine: 'sudo apk add chromium',
    darwin: 'brew install chromium', win32: 'winget install Hibbiki.Chromium',
    note: 'or let setup install the playwright-managed chromium (node layer, automatic)',
  },
  fonts: {
    arch: 'sudo pacman -S ttf-dejavu noto-fonts noto-fonts-cjk', debian: 'sudo apt-get install -y fonts-dejavu-core fonts-noto-cjk',
    fedora: 'sudo dnf install -y dejavu-sans-fonts google-noto-sans-cjk-fonts', suse: 'sudo zypper install -y dejavu-fonts noto-sans-cjk-fonts',
    darwin: 'brew install fontconfig', win32: '(fonts ship with Windows; install fontconfig for this check)',
  },
  python: {
    arch: 'sudo pacman -S python', debian: 'sudo apt-get install -y python3 python3-pip', fedora: 'sudo dnf install -y python3',
    suse: 'sudo zypper install -y python3', alpine: 'sudo apk add python3 py3-pip',
    darwin: 'brew install python', win32: 'winget install Python.Python.3.12',
    note: 'needs Python >= 3.9',
  },
  numpy: {
    arch: 'sudo pacman -S python-numpy', debian: 'sudo apt-get install -y python3-numpy', fedora: 'sudo dnf install -y python3-numpy',
    suse: 'sudo zypper install -y python311-numpy', alpine: 'sudo apk add py3-numpy',
    darwin: 'python3 -m pip install --user numpy', win32: 'python -m pip install numpy',
    note: 'or let setup try pip first (python layer, automatic)',
  },
};
const sysFix = id => {
  const t = SYS[id];
  const cmd = t[process.platform === 'linux' ? DISTRO : process.platform] ?? t.debian;
  return { layer: 'system', commands: [cmd], note: t.note };
};

// chromium resolution mirrors engine/seek-render.mjs chromePath(): AST_CHROME ->
// system paths -> playwright cache; darwin/win candidates are forward-compat.
const CHROME_PATHS = [
  '/usr/sbin/chromium', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome-stable', '/usr/bin/google-chrome', '/snap/bin/chromium',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files\\Chromium\\Application\\chrome.exe',
];
function findChromium() {
  if (process.env.AST_CHROME && exists(process.env.AST_CHROME)) return { path: process.env.AST_CHROME, via: 'AST_CHROME' };
  const sys = CHROME_PATHS.find(exists);
  if (sys) return { path: sys, via: 'system' };
  const cache = path.join(process.env.HOME ?? process.env.LOCALAPPDATA ?? '', '.cache/ms-playwright');
  if (exists(cache)) for (const d of fs.readdirSync(cache).reverse())
    if (d.startsWith('chromium-')) { const x = path.join(cache, d, 'chrome-linux', 'chrome'); if (exists(x)) return { path: x, via: 'playwright' }; }
  return null;
}

const probeHttp = async (base, ms = 1500) => {
  try {
    const r = await fetch(base.replace(/\/$/, '') + '/system_stats', { signal: AbortSignal.timeout(ms) });
    return r.ok;
  } catch { return false; }
};

// ---------- checks ----------
// each: { id, required, status, detail, fix }  - fix: { layer, commands[], note? , alternatives[]? }
export async function runChecks(opts = {}) {
  const checks = [];
  const add = (id, required, status, detail, fix) => checks.push({ id, required, status, detail, fix });

  // node (numeric compare - the engines field is >=22)
  const nodeMajor = +process.versions.node.split('.')[0];
  add('node', true, nodeMajor >= 22 ? 'ok' : 'fail', `v${process.versions.node}`,
    nodeMajor >= 22 ? null : sysFix('node'));

  const npmV = sh(NPM, ['-v']);
  add('npm', true, npmV ? 'ok' : 'miss', npmV ? `v${npmV.trim()}` : 'not found', npmV ? null : sysFix('node'));

  const ffv = sh('ffmpeg', ['-version'])?.split('\n')[0];
  add('ffmpeg', true, ffv ? 'ok' : 'miss', ffv ?? 'not found', ffv ? null : sysFix('ffmpeg'));

  const need = ['libx264', 'libass', 'zoompan', 'xfade', 'loudnorm', 'tmix', 'tile', 'ebur128', 'prores_ks'];
  if (ffv) {
    const enc = sh('ffmpeg', ['-hide_banner', '-encoders']) + sh('ffmpeg', ['-hide_banner', '-filters']);
    const missing = need.filter(n => !enc.includes(n));
    add('ffmpeg-features', true, missing.length ? 'fail' : 'ok',
      missing.length ? `missing: ${missing.join(', ')}` : `all: ${need.join(' ')}`,
      missing.length ? { layer: 'system', commands: [sysFix('ffmpeg').commands[0]], note: 'installed ffmpeg lacks required codecs/filters (distro builds are usually complete)' } : null);
  } else add('ffmpeg-features', true, 'skip', 'ffmpeg missing', null);

  const ppv = sh('ffprobe', ['-version'])?.split('\n')[0];
  add('ffprobe', true, ppv ? 'ok' : 'miss', ppv ?? 'not found', ppv ? null : sysFix('ffmpeg'));

  const chrome = findChromium();
  add('chromium', true, chrome ? 'ok' : 'miss',
    chrome ? `${chrome.path} (${chrome.via})` : 'not found (set AST_CHROME or install)',
    chrome ? null : {
      layer: 'node', commands: ['npx -y playwright install chromium'],
      alternatives: [sysFix('chromium')], note: 'setup can fetch a playwright-managed chromium; a system install also works',
    });

  const pw = exists(path.join(ROOT, 'node_modules', 'playwright-core'));
  add('playwright-core', true, pw ? 'ok' : 'miss', pw ? 'installed' : 'missing', pw ? null : { layer: 'node', commands: ['npm ci'], note: 'platform npm dependencies' });

  const hf = exists(path.join(ROOT, 'node_modules', '.bin', 'hyperframes'));
  add('hyperframes', true, hf ? 'ok' : 'miss', hf ? 'installed' : 'missing', hf ? null : { layer: 'node', commands: ['npm ci'], note: 'hyperframes CLI (devDependency, the default backend)' });

  const fonts = sh('fc-list', [':', 'family']);
  if (fonts === null) add('fonts', true, 'skip', 'not checked (no fontconfig)', null);
  else {
    const n = fonts.split('\n').filter(Boolean).length;
    add('fonts', true, n > 100 ? 'ok' : 'miss', `${n} via fontconfig${n > 0 && fonts.includes('CJK') ? ' (CJK present)' : ''}`,
      n > 100 ? null : sysFix('fonts'));
  }

  const pyv = sh(IS_WIN ? 'python' : 'python3', ['--version'])?.trim();
  const [, pyMaj, pyMin] = pyv?.match(/Python (\d+)\.(\d+)/) ?? [];
  const pyOK = pyMaj !== undefined && (+pyMaj > 3 || (+pyMaj === 3 && +pyMin >= 9));
  add('python', true, pyOK ? 'ok' : 'miss', pyv ?? 'not found', pyOK ? null : sysFix('python'));

  if (pyOK) {
    const np = sh(IS_WIN ? 'python' : 'python3', ['-c', 'import numpy; print(numpy.__version__)']);
    add('numpy', true, np ? 'ok' : 'miss', np ? `v${np.trim()}` : 'not importable', np ? null : {
      layer: 'python', commands: [`${IS_WIN ? 'python' : 'python3'} -m pip install --user numpy`],
      alternatives: [sysFix('numpy')], note: 'pip may refuse on distro-managed pythons (PEP 668) - then use the system package',
    });
  } else add('numpy', true, 'skip', 'python missing - fix python first', null);

  // optional stages: absent is a warning, never a gap
  const comfy = opts.comfy ?? process.env.COMFY_URL ?? 'http://127.0.0.1:8188';
  const comfyUp = await probeHttp(comfy);
  add('comfy', false, comfyUp ? 'ok' : 'warn', comfyUp ? `reachable at ${comfy}` : `not reachable at ${comfy} (optional generation stage)`, null);
  const fv = 'http://127.0.0.1:8189';
  const fvUp = await probeHttp(fv);
  add('freevideo', false, fvUp ? 'ok' : 'warn', fvUp ? `reachable at ${fv}` : `not reachable at ${fv} (optional video-gen fork)`, null);

  // craft MCP servers: probe an explicit URL, else verify the DISCOVERED stdio
  // command (imported in any agent config - "import once in any agent, wire
  // everywhere"), else honest advisory (they are agent-side MCP). Check ids:
  // filmcraft is historical contract; soundcraft/gridcraft are additive.
  for (const s of MCP_SERVERS) {
    const url = s.id === 'filmcraft' ? (opts.filmcraft ?? process.env.AST_FILMCRAFT_URL) : process.env[`AST_${s.id.toUpperCase()}_URL`];
    if (url) {
      const up = await probeHttp(url);
      add(s.id, false, up ? 'ok' : 'warn', up ? `reachable at ${url}` : `not reachable at ${url}`, null);
      continue;
    }
    const d = discoverServer(s.id, { env: process.env });
    if (d?.transport === 'stdio') {
      const exe = d.command[0];
      const exeOk = exe.includes('/') ? exists(exe) : sh('which', [exe]) !== null;
      add(s.id, false, exeOk ? 'ok' : 'warn',
        exeOk ? `stdio: ${d.command.join(' ')} (via ${d.source})` : `stdio command not found: ${exe} (via ${d.source})`,
        exeOk ? null : { layer: 'manual', commands: [], note: `the agent config references ${s.id} but the binary is not on PATH` });
    } else if (d?.transport === 'http') {
      const up = await probeHttp(d.url);
      add(s.id, false, up ? 'ok' : 'warn', up ? `reachable at ${d.url} (via ${d.source})` : `not reachable at ${d.url} (via ${d.source})`, null);
    } else {
      add(s.id, false, 'warn', `agent-side (MCP) - verify in your agent session (mcp__${s.id} tools); ${s.why}`, null);
    }
  }

  const requiredGaps = checks.filter(c => c.required && (c.status === 'miss' || c.status === 'fail')).length;
  const warnings = checks.filter(c => c.status === 'warn').length;
  return { ok: requiredGaps === 0, checks, summary: { required_gaps: requiredGaps, warnings } };
}

// ---------- output ----------
export function printHuman(report) {
  const pad = (s, n) => (s.length >= n ? s : s + ' '.repeat(n - s.length));
  console.log('astalene env-doctor v2');
  for (const c of report.checks) {
    const tag = { ok: 'ok  ', warn: 'warn', miss: 'MISS', fail: 'FAIL', skip: 'skip' }[c.status];
    console.log(`  ${tag} ${pad(c.id, 18)} ${c.detail}`);
    if (c.status === 'miss' || c.status === 'fail') for (const cmd of c.fix?.commands ?? []) console.log(`       -> ${cmd}${c.fix?.layer === 'system' ? '   (system: run it yourself)' : ''}`);
    if (c.status === 'miss' || c.status === 'fail') for (const alt of c.fix?.alternatives ?? []) for (const cmd of alt.commands ?? []) console.log(`       or: ${cmd}`);
    if (c.fix?.note && (c.status === 'miss' || c.status === 'fail')) console.log(`       (${c.fix.note})`);
  }
  const s = report.summary;
  console.log(s.required_gaps ? `doctor: ${s.required_gaps} required gap${s.required_gaps > 1 ? 's' : ''}, ${s.warnings} warning${s.warnings === 1 ? '' : 's'}` : `doctor: environment ready${s.warnings ? ` (${s.warnings} optional warning${s.warnings > 1 ? 's' : ''})` : ''}`);
}

// ---------- main ----------
const argv = process.argv.slice(2);
if (import.meta.url === `file://${process.argv[1]}`) {
  const opts = {
    comfy: argv.includes('--comfy') ? argv[argv.indexOf('--comfy') + 1] : undefined,
    filmcraft: argv.includes('--filmcraft-url') ? argv[argv.indexOf('--filmcraft-url') + 1] : undefined,
  };
  const report = await runChecks(opts);
  if (argv.includes('--json')) {
    console.log(JSON.stringify({ ok: report.ok, summary: report.summary, checks: report.checks }));
  } else printHuman(report);
  process.exit(report.ok ? 0 : 1);
}
