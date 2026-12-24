// Chromium discovery shared by check, seek-render, stills and the doctor.
// One resolution order everywhere: explicit AST_CHROME -> the project's own
// playwright-core managed chromium -> system paths that can actually launch.
// System stubs (e.g. Ubuntu's snap wrapper) exist on disk but fail headless
// launch, so they are probed once and skipped rather than breaking pure lanes.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const SYS = [
  '/usr/sbin/chromium', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome-stable', '/usr/bin/google-chrome', '/snap/bin/chromium',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files\\Chromium\\Application\\chrome.exe',
];
const exists = p => { try { return fs.existsSync(p); } catch { return false; } };
const probeCache = new Map();
const launchable = p => {
  if (probeCache.has(p)) return probeCache.get(p);
  let ok = false;
  try {
    const r = spawnSync(p, ['--headless', '--no-sandbox', '--disable-gpu', '--dump-dom', 'about:blank'],
      { encoding: 'utf8', timeout: 8000, stdio: ['ignore', 'pipe', 'ignore'] });
    ok = r.status === 0;
  } catch { ok = false; }
  probeCache.set(p, ok);
  return ok;
};

// Returns { path, via } or null. `via`: AST_CHROME | playwright | system.
export function findChrome() {
  if (process.env.AST_CHROME && exists(process.env.AST_CHROME))
    return { path: process.env.AST_CHROME, via: 'AST_CHROME' };
  // playwright-core's executablePath is version-matched to the lockfile; the
  // require is lazy so the doctor still runs before `npm ci`.
  try {
    const pw = createRequire(import.meta.url)('playwright-core');
    const exe = pw.chromium.executablePath();
    if (exe && exists(exe)) return { path: exe, via: 'playwright' };
  } catch { /* playwright-core not installed yet (doctor runs before npm ci) */ }
  for (const p of SYS) if (exists(p) && launchable(p)) return { path: p, via: 'system' };
  // older playwright cache layout (chrome-linux/chrome)
  const cache = path.join(process.env.HOME ?? process.env.LOCALAPPDATA ?? '', '.cache/ms-playwright');
  if (exists(cache)) for (const d of fs.readdirSync(cache).reverse())
    if (d.startsWith('chromium-')) for (const rel of ['chrome-linux64/chrome', 'chrome-linux/chrome']) {
      const x = path.join(cache, d, rel);
      if (exists(x) && launchable(x)) return { path: x, via: 'playwright' };
    }
  return null;
}
export const chromePath = () => findChrome()?.path ?? null;
