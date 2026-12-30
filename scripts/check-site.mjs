/**
 * Live compatibility check: does geoguessr.com still provide every hook
 * GeoGuessr Streaks+ relies on?
 *
 *   node scripts/check-site.mjs
 *
 * Loads GeoGuessr's public client manifest (/static/_start/), follows the exact
 * Vite dependency graph for `/game/$token/` and `/challenge/$token`, and checks:
 *   - every `data-qa` attribute, class hook, and DOM attribute the userscript queries;
 *   - game/challenge routes, `/api/v3/games` & `/api/v3/challenges` endpoints, and
 *     client-referenced game payload fields;
 *   - GeoGuessr design-system CSS variables (`--ds-color-*`, `--default-font`) used
 *     to match the native HUD theme;
 *   - the OpenStreetMap Nominatim reverse-geocoding response schema.
 *
 * Exits non-zero on any failure so scheduled GitHub Actions runs alert before users do.
 */

const ORIGIN = 'https://www.geoguessr.com';
const HEADERS = { 'user-agent': 'Mozilla/5.0 (GeoGuessr Streaks+ compatibility check)' };

const failures = [];
const ok = (msg) => console.log(`  ok    ${msg}`);
const fail = (msg) => {
  failures.push(msg);
  console.log(`  FAIL  ${msg}`);
};

async function fetchWithRetry(url, init = {}, attempts = 3) {
  let lastErr;
  for (let i = 1; i <= attempts; i++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    try {
      const res = await fetch(url, { ...init, signal: controller.signal });
      if (res.ok || (res.status < 500 && res.status !== 429)) return res;
      lastErr = new Error(`${url}: HTTP ${res.status}`);
    } catch (err) {
      lastErr = err;
    } finally {
      clearTimeout(timer);
    }
    if (i < attempts) await new Promise((r) => setTimeout(r, 500 * i));
  }
  throw lastErr;
}

async function fetchText(path) {
  const res = await fetchWithRetry(new URL(path, ORIGIN), { headers: HEADERS });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.text();
}

async function pool(items, limit, run) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const index = next++;
        results[index] = await run(items[index]);
      }
    }),
  );
  return results;
}

const assets = (source, base, ext) => {
  const escapedBase = base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new Set(
    [...source.matchAll(new RegExp(`${escapedBase}([\\w.-]+\\.${ext})\\b`, 'g'))].map((m) => m[1]),
  );
};

const hasLiteral = (bundle, value) => {
  const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`["'\`]${escaped}["'\`]`).test(bundle);
};

// 1. Discover GeoGuessr's public bundle manifest and game/challenge route graph
const home = await fetchText('/');
const base = home.match(/\/static\/_start\//) ? '/static/_start/' : null;
if (!base) {
  fail('GeoGuessr no longer serves its bundle from /static/_start/ (new bundler?)');
  process.exit(1);
}

const escapedBase = base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const idxName =
  home.match(new RegExp(`<script[^>]+src=["']${escapedBase}([\\w.-]+\\.js)["']`))?.[1] ??
  [...assets(home, base, 'js')].find((name) => /^index-/.test(name));
if (!idxName) {
  fail('Could not locate entry JS chunk on homepage');
  process.exit(1);
}

const idx = await fetchText(base + idxName);
const arrMatch = idx.match(/__vite__mapDeps\s*=\s*[^[]*\[((?:"[^"]+",?)+)\]/);
const depList = arrMatch ? JSON.parse(`[${arrMatch[1]}]`) : [];
if (!depList.length) {
  fail('Could not parse __vite__mapDeps asset table from entry bundle');
}

const routeChunks = new Set([idxName]);
const routeCss = new Set([...assets(home, base, 'css')]);

console.log('Routes');
for (const route of ['/game/$token/', '/challenge/$token']) {
  const escRoute = route.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const routeRe = new RegExp(`\\(["'\`](?:\\/_[^/"'\`]+)*${escRoute}["'\`]\\)\\(\\{`);
  const match = idx.match(routeRe);
  const marker = match ? match.index : -1;
  if (marker < 0) {
    fail(`Route definition ${route} not found in entry bundle`);
    continue;
  }
  ok(`route ${route}`);
  const end = idx.indexOf('`component`)', marker);
  const slice = idx.slice(marker, end > marker ? end + 20 : marker + 4000);
  for (const m of slice.matchAll(/import\(["'`]\.\/([^"'`]+)["'`]\)/g)) {
    routeChunks.add(m[1]);
  }
  for (const m of slice.matchAll(/__vite__mapDeps\(\[([0-9,]+)\]\)/g)) {
    for (const id of m[1].split(',')) {
      const p = depList[Number(id)];
      if (p?.endsWith('.js')) routeChunks.add(p.split('/').pop());
      if (p?.endsWith('.css')) routeCss.add(p.split('/').pop());
    }
  }
}

// Walk static/dynamic JS imports from route chunks (up to 3 hops)
const fetchedJs = new Map([[idxName, idx]]);
const queue = [...routeChunks].filter((name) => name !== idxName);
for (let depth = 0; depth < 3 && queue.length; depth++) {
  const batch = queue.splice(0, queue.length);
  const loaded = await pool(batch, 16, async (name) => [name, await fetchText(base + name).catch(() => '')]);
  for (const [name, src] of loaded) {
    fetchedJs.set(name, src);
    for (const m of src.matchAll(/(?:from|import\()\s*["'`]\.\/([\w.-]+\.js)["'`]/g)) {
      if (!fetchedJs.has(m[1])) queue.push(m[1]);
    }
  }
}

const cssTexts = await pool([...routeCss], 16, (name) => fetchText(base + name).catch(() => ''));
console.log(`\nLoaded ${fetchedJs.size} JS chunks and ${cssTexts.length} stylesheets for game/challenge routes.\n`);

const jsBundle = [...fetchedJs.values()].join('\n');
const cssBundle = cssTexts.join('\n');

// 2. DOM data-qa hooks & class/attribute hooks
console.log('DOM & UI hooks');
const dataQaHooks = [
  ['rounds-status', 'HUD anchor'],
  ['panorama-canvas', 'in-game page detection'],
  ['toggle-hide-game-hud', 'Hide UI button sync'],
  ['close-round-result', 'result bar button'],
  ['result-bar-save-location', 'result bar button'],
  ['result-bar-home', 'result bar button'],
  ['play-again-button', 'result bar button'],
  ['result-view-bottom', 'result screen fallback'],
  ['result-view-top', 'result screen observer'],
  ['correct-location-marker', 'result screen confirmation'],
];
for (const [qa, purpose] of dataQaHooks) {
  (hasLiteral(jsBundle, qa) ? ok : fail)(`data-qa="${qa}" (${purpose})`);
}

const domHooks = [
  ['data-game-hud attribute', jsBundle.includes('data-game-hud')],
  ['bottomNewHidden class hook', jsBundle.includes('bottomNewHidden')],
  ['result bar surface class', /surface[_-][\w-]+/.test(cssBundle) || jsBundle.includes('surface')],
];
for (const [label, present] of domHooks) {
  (present ? ok : fail)(label);
}

// 3. Game API endpoints & client payload fields
console.log('\nAPI & payload hooks');
const apiHooks = [
  ['/api/v3/games endpoint', jsBundle.includes('/api/v3/games')],
  ['/api/v3/challenges endpoint', jsBundle.includes('/api/v3/challenges')],
  ['daily-challenge identifier', jsBundle.includes('daily-challenge')],
  ['payload field totalScoreInPoints', jsBundle.includes('totalScoreInPoints')],
  ['payload field roundScoreInPoints', jsBundle.includes('roundScoreInPoints')],
  ['payload field timedOutWithGuess', jsBundle.includes('timedOutWithGuess')],
];
for (const [label, present] of apiHooks) {
  (present ? ok : fail)(label);
}

// 4. GeoGuessr design-system CSS custom properties
console.log('\nCSS theme tokens');
const cssTokens = [
  '--default-font',
  '--ds-color-purple-20',
  '--ds-color-purple-50',
  '--ds-color-purple-80',
  '--ds-color-purple-90',
  '--ds-color-purple-100',
  '--ds-color-green-50',
  '--ds-color-red-50',
  '--ds-color-yellow-50',
];
for (const token of cssTokens) {
  (cssBundle.includes(`${token}:`) ? ok : fail)(`${token} defined in stylesheets`);
}

// 5. Reverse geocoder (OSM Nominatim)
console.log('\nGeocoding (OSM Nominatim)');
try {
  const osmRes = await fetchWithRetry(
    'https://nominatim.openstreetmap.org/reverse.php?lat=37.7749&lon=-122.4194&zoom=18&format=jsonv2&accept-language=en',
    { headers: { 'user-agent': 'GeoGuessr-Streaks-Plus-CompatCheck/0.1 (https://github.com/Lonanche/geoguessr-streaks-plus)' } },
  );
  if (!osmRes.ok) {
    fail(`Nominatim HTTP ${osmRes.status}`);
  } else {
    const data = await osmRes.json();
    const addr = data?.address || {};
    (addr.country_code?.toUpperCase() === 'US' ? ok : fail)(`Nominatim country_code (${addr.country_code})`);
    (addr['ISO3166-2-lvl4'] === 'US-CA' ? ok : fail)(`Nominatim ISO3166-2-lvl4 (${addr['ISO3166-2-lvl4']})`);
    (addr.state === 'California' ? ok : fail)(`Nominatim state (${addr.state})`);
  }
} catch (err) {
  fail(`Nominatim request error: ${err.message}`);
}

if (failures.length) {
  console.log(`\n${failures.length} check(s) failed. GeoGuessr or Nominatim changed something GeoGuessr Streaks+ uses.`);
  process.exit(1);
}
console.log('\nAll checks passed.');
