// ==UserScript==
// @name         GeoGuessr Streaks+
// @description  All-in-one Country, State/Region, and Hedge streak tracker for GeoGuessr.
// @version      0.1.5
// @author       trausi
// @match        *://*.geoguessr.com/*
// @icon         https://www.google.com/s2/favicons?domain=geoguessr.com
// @grant        unsafeWindow
// @run-at       document-start
// @license      MIT
// @downloadURL  https://github.com/Lonanche/geoguessr-streaks-plus/raw/main/geoguessr-streaks-plus.user.js
// @updateURL    https://github.com/Lonanche/geoguessr-streaks-plus/raw/main/geoguessr-streaks-plus.user.js
// ==/UserScript==

(function () {
  'use strict';

  if (window.frameElement) return;

  const WIN = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
  const STORAGE_KEY = 'GG_StreaksPlus_v1';
  const STREAK_IDS = ['country', 'state', 'hedge'];
  const LABELS = { country: 'Country', state: 'State', hedge: 'Hedge' };
  const PROCESSED_LIMIT = 100;
  const UNDO_LIMIT = 25;

  const DEFAULT_SETTINGS = {
    enabled: { country: true, state: true, hedge: true },
    enabledOnChallenges: true,
    sovereignTerritories: true,
    hedgeThreshold: 20000,
    hotkeysEnabled: true,
  };

  // Country: 1/2/0/8 | State: Alt+1/2/0/8 | Hedge: 5/6/9/7
  const HOTKEYS = {
    country: { alt: false, inc: '1', dec: '2', reset: '0', undo: '8' },
    state:   { alt: true,  inc: '1', dec: '2', reset: '0', undo: '8' },
    hedge:   { alt: false, inc: '5', dec: '6', reset: '9', undo: '7' },
  };

  // Overseas territories & dependencies mapped to sovereign ISO codes
  const CC_DICT = {
    AX: 'FI', AS: 'US', AI: 'GB', AW: 'NL', BM: 'GB', BQ: 'NL', BV: 'NO',
    IO: 'GB', KY: 'GB', CX: 'AU', CC: 'AU', CK: 'NZ', CW: 'NL', FK: 'GB',
    FO: 'DK', GF: 'FR', PF: 'FR', TF: 'FR', GI: 'GB', GL: 'DK', GP: 'FR',
    GU: 'US', GG: 'GB', HM: 'AU', HK: 'CN', IM: 'GB', JE: 'GB', MO: 'CN',
    MQ: 'FR', YT: 'FR', MS: 'GB', AN: 'NL', NC: 'FR', NU: 'NZ', NF: 'AU',
    MP: 'US', PS: 'IL', PN: 'GB', PR: 'US', RE: 'FR', BL: 'FR', SH: 'GB',
    MF: 'FR', PM: 'FR', SX: 'NL', GS: 'GB', SJ: 'NO', TK: 'NZ', TC: 'GB',
    UM: 'US', VG: 'GB', VI: 'US', WF: 'FR', EH: 'MA',
  };

  /* ------------------------------------------------------------------------- */
  /* State & Persistence                                                       */
  /* ------------------------------------------------------------------------- */
  const newSlot = () => ({
    streak: 0,
    previous: 0,
    undoStack: [],
    guessName: null,
    actualName: null,
    lastResult: null,
  });

  function loadStore() {
    const def = {
      settings: { ...DEFAULT_SETTINGS, enabled: { ...DEFAULT_SETTINGS.enabled } },
      streaks: { country: newSlot(), state: newSlot(), hedge: newSlot() },
      processedRounds: [],
    };
    try {
      const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null');
      if (!parsed || typeof parsed !== 'object') return def;

      const ps = parsed.settings || {};
      for (const k of ['enabledOnChallenges', 'sovereignTerritories', 'hotkeysEnabled']) {
        if (typeof ps[k] === 'boolean') def.settings[k] = ps[k];
      }
      if (typeof ps.hedgeThreshold === 'number') def.settings.hedgeThreshold = ps.hedgeThreshold;
      for (const id of STREAK_IDS) {
        if (typeof ps.enabled?.[id] === 'boolean') def.settings.enabled[id] = ps.enabled[id];
        const src = parsed.streaks?.[id];
        if (src && typeof src === 'object') {
          def.streaks[id] = {
            streak: Number(src.streak) || 0,
            previous: Number(src.previous) || 0,
            undoStack: Array.isArray(src.undoStack) ? src.undoStack.slice(-UNDO_LIMIT) : [],
            guessName: src.guessName ?? null,
            actualName: src.actualName ?? null,
            lastResult: src.lastResult ?? null,
          };
        }
      }
      if (Array.isArray(parsed.processedRounds)) {
        def.processedRounds = parsed.processedRounds.slice(-PROCESSED_LIMIT);
      }
    } catch (_) {
      // Fall back to defaults on corrupt storage
    }
    return def;
  }

  let store = loadStore();

  function saveStore() {
    try {
      store.processedRounds = store.processedRounds.slice(-PROCESSED_LIMIT);
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch (_) {}
  }

  function syncFromStorage() {
    const latest = loadStore();
    for (const id of STREAK_IDS) {
      store.streaks[id].streak = latest.streaks[id].streak;
      store.streaks[id].undoStack = latest.streaks[id].undoStack;
    }
    store.processedRounds = Array.from(new Set([...latest.processedRounds, ...store.processedRounds])).slice(-PROCESSED_LIMIT);
  }

  function setStreak(id, nextValue, meta = {}) {
    syncFromStorage();
    const slot = store.streaks[id];
    const clean = Math.max(0, Number.isFinite(nextValue) ? Math.floor(nextValue) : 0);

    if (clean !== slot.streak) {
      slot.undoStack.push(slot.streak);
      if (slot.undoStack.length > UNDO_LIMIT) slot.undoStack.shift();
      slot.previous = slot.streak;
      slot.streak = clean;
    } else if (clean === 0 && meta.result === 'miss') {
      slot.previous = 0;
    }

    if ('guessName' in meta) slot.guessName = meta.guessName;
    if ('actualName' in meta) slot.actualName = meta.actualName;
    if ('result' in meta) slot.lastResult = meta.result;

    saveStore();
    ui.render();
  }

  function adjustStreak(id, delta) {
    syncFromStorage();
    setStreak(id, store.streaks[id].streak + delta, delta > 0 ? { result: 'hit' } : {});
  }

  function undoStreak(id) {
    syncFromStorage();
    const slot = store.streaks[id];
    if (!slot.undoStack.length) return;
    slot.previous = slot.streak;
    slot.streak = slot.undoStack.pop();
    saveStore();
    ui.render();
  }

  /* ------------------------------------------------------------------------- */
  /* Geocoding (OpenStreetMap Nominatim, sequential with retry & cache)        */
  /* ------------------------------------------------------------------------- */
  const nativeFetch = WIN.fetch.bind(WIN);
  const geocodeCache = new Map();
  const regionDisplay = (() => {
    try { return new Intl.DisplayNames(['en'], { type: 'region' }); } catch (_) { return null; }
  })();

  const cleanCode = (val) => (typeof val === 'string' && val.trim() ? val.trim().toUpperCase() : null);

  function formatCountryName(code, fallback) {
    if (code && regionDisplay) {
      try {
        const name = regionDisplay.of(code);
        if (name && name !== code) return name;
      } catch (_) {}
    }
    return fallback ? fallback.replace(/\s*\(the\)\s*$/i, '').trim() : 'Undefined';
  }

  function normalizeRegionName(name) {
    const base = (name || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
    if (!base) return '';
    const stripped = base
      .replace(/\b(state of|province of|region of|prefecture|oblast|krai|republic of|autonomous community of|county)\b/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    return stripped || base;
  }

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  let nominatimQueue = Promise.resolve();

  function enqueueNominatim(fn) {
    const task = nominatimQueue.then(fn, fn);
    nominatimQueue = task.catch(() => {});
    return task;
  }

  async function fetchJson(url, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await nativeFetch(url, { signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async function queryNominatim(lat, lng) {
    const url = `https://nominatim.openstreetmap.org/reverse.php?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}&zoom=18&format=jsonv2&accept-language=en`;
    let data;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        data = await enqueueNominatim(() => fetchJson(url, 7000));
        break;
      } catch (err) {
        if (attempt === 1 || (/^HTTP 4\d\d$/.test(err?.message) && err.message !== 'HTTP 429')) throw err;
        await sleep(1200);
      }
    }
    const addr = data?.address || {};
    const rawCountryCode = cleanCode(addr.country_code);
    const regionName =
      addr.state ||
      addr.territory ||
      addr.province ||
      addr.county ||
      addr.municipality ||
      addr.city ||
      cleanCode(addr['ISO3166-2-lvl4']) ||
      cleanCode(addr['ISO3166-2-lvl6']) ||
      null;
    return {
      rawCountryCode,
      countryName: addr.country || formatCountryName(rawCountryCode, null),
      regionName,
    };
  }

  async function resolveCoordinate(lat, lng) {
    const key = `${lat.toFixed(5)},${lng.toFixed(5)}`;
    const cached = geocodeCache.get(key);
    if (cached) return cached;

    const res = await queryNominatim(lat, lng).catch(() => null);
    if (!res) {
      return { rawCountryCode: null, countryName: 'Undefined', regionName: null, apiFailed: true };
    }
    res.apiFailed = false;
    if (res.rawCountryCode) {
      if (geocodeCache.size > 200) geocodeCache.clear();
      geocodeCache.set(key, res);
    }
    return res;
  }

  function evaluateGeoMatch(guess, actual) {
    const normCC = (cc) => (cc ? (store.settings.sovereignTerritories ? CC_DICT[cc] || cc : cc) : null);
    const gCC = normCC(guess.rawCountryCode);
    const aCC = normCC(actual.rawCountryCode);
    const countryMatch = Boolean(gCC && aCC && gCC === aCC);

    let stateMatch = false;
    if (countryMatch && guess.regionName && actual.regionName) {
      const gName = normalizeRegionName(guess.regionName);
      stateMatch = Boolean(gName && gName === normalizeRegionName(actual.regionName));
    }

    const countryLabel = (geo, cc) => {
      const rawName = geo.countryName || 'Undefined';
      if (store.settings.sovereignTerritories && cc && cc !== geo.rawCountryCode) {
        const sovName = formatCountryName(cc, rawName);
        return rawName !== 'Undefined' && rawName !== sovName ? `${sovName} (${rawName})` : sovName;
      }
      return rawName;
    };

    return {
      country: { match: countryMatch, guessName: countryLabel(guess, gCC), actualName: countryLabel(actual, aCC) },
      state:   { match: stateMatch,   guessName: guess.regionName || 'Undefined', actualName: actual.regionName || 'Undefined' },
    };
  }

  /* ------------------------------------------------------------------------- */
  /* Game State & API Interception                                             */
  /* ------------------------------------------------------------------------- */
  const game = {
    id: '',
    isChallenge: false,
    isDaily: false,
    round: 0,
    roundCount: 5,
    inProgress: false,
    totalScore: 0,
    checkingApi: false,
    apiError: { country: false, state: false },
  };

  function getTotalScore(data) {
    if (typeof data?.player?.totalScoreInPoints === 'number') return data.player.totalScoreInPoints;
    const amt = Number(data?.player?.totalScore?.amount);
    if (Number.isFinite(amt)) return amt;
    return (data?.player?.guesses || []).reduce((sum, g) => sum + (g?.roundScoreInPoints || 0), 0);
  }

  const isTrackingAllowed = () => !game.isDaily && (!game.isChallenge || store.settings.enabledOnChallenges);

  function handleGamePayload(data, url = '') {
    if (!data || typeof data.round !== 'number' || !data.token || !data.player) return;

    const guesses = Array.isArray(data.player.guesses) ? data.player.guesses : [];
    const roundFinished = guesses.length >= data.round;
    const isNewRound = data.round !== game.round || data.token !== game.id;

    game.id = data.token;
    game.round = data.round;
    game.roundCount = data.roundCount || 5;
    game.isChallenge = data.type === 'challenge' || /\/challenges\//.test(url);
    game.isDaily = /daily-challenge/i.test(url) || /daily-challenge/i.test(location.pathname) || data.mode === 'daily-challenge';
    game.totalScore = getTotalScore(data);

    if (roundFinished) {
      game.inProgress = false;
      onRoundEnd(data);
    } else if (isNewRound) {
      game.inProgress = true;
      game.checkingApi = false;
      game.apiError = { country: false, state: false };
      ui.render();
    }
  }

  async function onRoundEnd(data) {
    if (!isTrackingAllowed()) return ui.render();

    const loc = data.rounds?.[data.round - 1];
    const guess = data.player?.guesses?.[data.round - 1];
    if (!loc || !guess) return;

    const roundKey = `${data.token}-${data.round}`;
    syncFromStorage();
    if (store.processedRounds.includes(roundKey)) return ui.render();

    store.processedRounds.push(roundKey);
    saveStore();

    const { country: wantCountry, state: wantState, hedge: wantHedgeFlag } = store.settings.enabled;

    if (wantHedgeFlag && data.round >= (data.roundCount || 5)) {
      const total = getTotalScore(data);
      const threshold = Number(store.settings.hedgeThreshold) || 20000;
      const hit = total >= threshold;
      setStreak('hedge', hit ? store.streaks.hedge.streak + 1 : 0, {
        guessName: `${total.toLocaleString()} pts`,
        actualName: null,
        result: hit ? 'hit' : 'miss',
      });
    }

    if (!wantCountry && !wantState) return;

    const noPin = (guess.timedOut && !guess.timedOutWithGuess) ||
      guess.lat == null || guess.lng == null || loc.lat == null || loc.lng == null;

    if (noPin) {
      if (wantCountry) setStreak('country', 0, { guessName: null, actualName: null, result: 'miss' });
      if (wantState) setStreak('state', 0, { guessName: null, actualName: null, result: 'miss' });
      return;
    }

    game.checkingApi = true;
    game.apiError = { country: false, state: false };
    ui.render();

    try {
      const guessGeo = await resolveCoordinate(guess.lat, guess.lng);
      const actualGeo = await resolveCoordinate(loc.lat, loc.lng);
      game.checkingApi = false;

      if (guessGeo.apiFailed || actualGeo.apiFailed || !actualGeo.rawCountryCode) {
        game.apiError = { country: wantCountry, state: wantState };
        ui.render();
        return;
      }

      const matched = evaluateGeoMatch(guessGeo, actualGeo);
      for (const id of ['country', 'state']) {
        if (!store.settings.enabled[id]) continue;
        const m = matched[id];
        setStreak(id, m.match ? store.streaks[id].streak + 1 : 0, {
          guessName: m.guessName,
          actualName: m.actualName,
          result: m.match ? 'hit' : 'miss',
        });
      }
    } catch (_) {
      game.checkingApi = false;
      game.apiError = { country: wantCountry, state: wantState };
      ui.render();
    }
  }

  function installFetchHook() {
    if (WIN.fetch?.__ggStreaksPlusHooked) return;
    const prevFetch = WIN.fetch;
    const wrapped = async function (...args) {
      const req = args[0];
      const url = typeof req === 'string' ? req : (req?.url || String(req));
      const method = (args[1]?.method || req?.method || 'GET').toUpperCase();
      const shouldInspect =
        (/geoguessr\.com\/api\/v3\/games\/?$/.test(url) && method === 'POST') ||
        (/geoguessr\.com\/api\/v3\/(games|challenges)\//.test(url) && !/daily-challenge/i.test(url));

      const res = await prevFetch.apply(this, args);
      if (shouldInspect) {
        try {
          res.clone().json().then((json) => {
            if (json && typeof json.round === 'number') handleGamePayload(json, url);
          }).catch(() => {});
        } catch (_) {}
      }
      return res;
    };
    wrapped.__ggStreaksPlusHooked = true;
    WIN.fetch = wrapped;
  }

  /* ------------------------------------------------------------------------- */
  /* Shadow DOM UI                                                             */
  /* ------------------------------------------------------------------------- */
  const FONT = 'var(--default-font, "neo-sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif)';
  const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
  const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ESC_MAP[ch]);

  const HUD_CSS = `
    .bar { pointer-events: auto; display: flex; align-items: center; background: var(--ds-color-purple-90, #231f42); color: var(--ds-color-white, #fff); font-family: ${FONT}; border-radius: 0.75rem; padding: 4px 6px; box-shadow: 0 4px 16px rgba(0,0,0,.35); border: 1px solid var(--ds-color-purple-50, rgba(255,255,255,.14)); user-select: none; }
    .section { all: unset; cursor: pointer; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 2px 10px; border-radius: 6px; transition: background .12s; }
    .section:hover { background: var(--ds-color-purple-80, rgba(255,255,255,.1)); }
    .section + .section { border-left: 1px solid var(--ds-color-purple-50, rgba(255,255,255,.16)); border-radius: 0; }
    .label { font-size: 10px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: var(--ds-color-purple-20, #b8b0de); line-height: 1.1; }
    .value { font-size: 16px; font-weight: 800; font-style: italic; line-height: 1.2; color: var(--ds-color-white, #fff); }
    .pace { font-size: 9px; font-weight: 700; color: var(--ds-color-purple-20, #b8b0de); line-height: 1.1; }
    .pace-dead { color: var(--ds-color-red-50, #f95252); }
    .pace-locked { color: var(--ds-color-green-50, #6cb928); }
    .gear { all: unset; cursor: pointer; margin-left: 4px; padding: 4px 7px; font-size: 14px; color: var(--ds-color-purple-20, #c4bce8); border-radius: 6px; border-left: 1px solid var(--ds-color-purple-50, rgba(255,255,255,.16)); }
    .gear:hover { background: var(--ds-color-purple-80, rgba(255,255,255,.12)); color: var(--ds-color-white, #fff); }
  `;

  const SUMMARY_CSS = `
    .pill { pointer-events: auto; display: inline-flex; align-items: center; flex-wrap: wrap; justify-content: center; background: var(--bar-bg, var(--ds-color-purple-90, rgba(26,26,46,.92))); backdrop-filter: var(--bar-blur, blur(12px)); -webkit-backdrop-filter: var(--bar-blur, blur(12px)); color: var(--ds-color-white, #fff); font-family: ${FONT}; border-radius: 999px; border: 1px solid var(--ds-color-purple-50, rgba(255,255,255,.14)); box-shadow: 0 6px 20px rgba(0,0,0,.35); padding: 5px 14px; gap: 2px; max-width: calc(100vw - 24px); }
    .stat { display: inline-flex; align-items: center; gap: 6px; padding: 1px 10px; }
    .stat + .stat { border-left: 1px solid var(--ds-color-purple-50, rgba(255,255,255,.16)); }
    .stat-label { font-size: 10px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: var(--ds-color-purple-20, rgba(255,255,255,.65)); }
    .stat-val { display: inline-flex; align-items: center; gap: 4px; font-size: 13px; font-weight: 700; font-style: italic; white-space: nowrap; }
    .muted { color: var(--ds-color-purple-20, #b8b0de); font-weight: 600; }
    .ok { color: var(--ds-color-green-50, #6cb928); }
    .bad { color: var(--ds-color-red-50, #f95252); }
    .arrow { color: var(--ds-color-purple-20, rgba(255,255,255,.55)); margin: 0 2px; font-style: normal; }
    .count { color: var(--ds-color-yellow-50, #fecd19); font-weight: 800; margin-left: 2px; }
    .lost-badge { display: inline-block; font-style: normal; font-size: 10px; font-weight: 800; letter-spacing: .05em; color: var(--ds-color-white, #fff); background: var(--ds-color-red-50, #e03e3e); padding: 1px 6px; border-radius: 999px; margin-left: 3px; }
    .ended { color: var(--ds-color-purple-20, rgba(255,255,255,.7)); font-size: 11px; font-weight: 600; font-style: normal; }
  `;

  const MODAL_CSS = `
    * { box-sizing: border-box; }
    .backdrop { position: fixed; inset: 0; background: rgba(12,11,24,.6); backdrop-filter: blur(4px); -webkit-backdrop-filter: blur(4px); display: flex; align-items: center; justify-content: center; font-family: ${FONT}; }
    .panel { width: 344px; max-width: calc(100vw - 24px); background: var(--ds-color-purple-100, #1a1a2e); color: var(--ds-color-white, #fff); border: 1px solid var(--ds-color-purple-50, rgba(255,255,255,.14)); border-radius: 16px; padding: 16px; box-shadow: 0 20px 56px rgba(0,0,0,.55); }
    .header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 14px; }
    .title { margin: 0; font-size: 13px; font-weight: 800; font-style: italic; text-transform: uppercase; letter-spacing: .08em; color: var(--ds-color-purple-20, #c4bce8); }
    .close { all: unset; width: 26px; height: 26px; display: inline-flex; align-items: center; justify-content: center; border-radius: 50%; color: var(--ds-color-purple-20, #b8b0de); font-size: 18px; cursor: pointer; transition: background .12s, color .12s; }
    .close:hover { background: var(--ds-color-purple-80, rgba(255,255,255,.1)); color: #fff; }
    .streaks { display: flex; flex-direction: column; gap: 8px; }
    .streak-card { background: var(--ds-color-purple-90, #231f42); border: 1px solid var(--ds-color-purple-50, rgba(255,255,255,.1)); border-radius: 11px; padding: 9px 11px; transition: opacity .15s; }
    .streak-card.is-off { opacity: .52; }
    .card-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .switch-row { display: inline-flex; align-items: center; gap: 9px; cursor: pointer; user-select: none; }
    .sw-input { position: absolute; opacity: 0; width: 0; height: 0; }
    .sw-track { position: relative; width: 30px; height: 17px; border-radius: 999px; background: var(--ds-color-purple-100, #161428); border: 1px solid var(--ds-color-purple-50, rgba(255,255,255,.2)); transition: background .15s, border-color .15s; flex-shrink: 0; }
    .sw-track::after { content: ""; position: absolute; top: 2px; left: 2px; width: 11px; height: 11px; border-radius: 50%; background: var(--ds-color-purple-20, #b8b0de); transition: transform .15s, background .15s; }
    .sw-input:checked + .sw-track { background: var(--ds-color-green-50, #6cb928); border-color: transparent; }
    .sw-input:checked + .sw-track::after { transform: translateX(13px); background: #fff; }
    .streak-name { font-size: 13px; font-weight: 700; letter-spacing: .02em; }
    .ctrl-group { display: inline-flex; align-items: center; gap: 4px; }
    .count-pill { min-width: 28px; text-align: center; font-size: 14px; font-weight: 800; font-style: italic; color: var(--ds-color-yellow-50, #fecd19); margin-right: 2px; }
    .ctrl-btn { all: unset; width: 24px; height: 24px; display: inline-flex; align-items: center; justify-content: center; border-radius: 6px; background: var(--ds-color-purple-80, rgba(255,255,255,.08)); color: var(--ds-color-white, #fff); font-size: 13px; font-weight: 700; cursor: pointer; transition: background .12s; }
    .ctrl-btn:hover:not(:disabled) { background: var(--ds-color-purple-60, rgba(255,255,255,.18)); }
    .ctrl-btn:disabled { opacity: .3; cursor: default; }
    .ctrl-reset:hover { background: var(--ds-color-red-50, #d94141); }
    .hk-line { margin-top: 4px; padding-left: 39px; font-size: 10px; letter-spacing: .04em; color: var(--ds-color-purple-20, rgba(255,255,255,.45)); }
    .sep { height: 1px; background: var(--ds-color-purple-50, rgba(255,255,255,.1)); margin: 13px 0; }
    .prefs { display: flex; flex-direction: column; gap: 10px; }
    .pref-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; font-size: 13px; color: var(--ds-color-white, #f1effa); cursor: pointer; user-select: none; }
    .num-input { width: 84px; text-align: right; background: var(--ds-color-purple-90, #231f42); color: var(--ds-color-white, #fff); border: 1px solid var(--ds-color-purple-50, rgba(255,255,255,.16)); border-radius: 8px; padding: 4px 8px; font-family: inherit; font-size: 13px; font-weight: 700; font-style: italic; outline: none; }
    .num-input:focus { border-color: var(--ds-color-yellow-50, #fecd19); }
  `;

  const ui = {
    hud: null,
    summary: null,
    modal: null,
    modalOpen: false,
    hideKeyHeld: false,
    rafPending: false,

    scheduleRender() {
      if (this.rafPending) return;
      this.rafPending = true;
      requestAnimationFrame(() => {
        this.rafPending = false;
        this.render();
      });
    },

    createHost(id, hudAttr = true) {
      const el = document.createElement('div');
      el.id = id;
      if (hudAttr) el.setAttribute('data-game-hud', 'true');
      const shadow = el.attachShadow({ mode: 'open' });
      return { el, shadow, lastHtml: '' };
    },

    setShadowHtml(host, css, bodyHtml) {
      const full = `<style>${css}</style>${bodyHtml}`;
      if (host.lastHtml === full) return false;
      host.lastHtml = full;
      host.shadow.innerHTML = full;
      return true;
    },

    isVisible(el) {
      if (!el || /bottomNewHidden|hidden/i.test(String(el.className || ''))) return false;
      try {
        for (let cur = el; cur && cur !== document.body && cur.nodeType === 1; cur = cur.parentElement) {
          const cs = WIN.getComputedStyle?.(cur);
          if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0)) return false;
        }
        const rect = el.getBoundingClientRect?.();
        if (rect && (rect.width === 0 || rect.height === 0)) return false;
      } catch (_) {}
      return true;
    },

    isInGamePage() {
      if (/\/daily-challenge/i.test(location.pathname) || game.isDaily) return false;
      return /^\/(game|challenge)\//.test(location.pathname) || Boolean(
        document.querySelector('[data-qa="rounds-status"], [data-qa="panorama-canvas"], [data-qa="result-view-top"]')
      );
    },

    getHudAnchor() {
      return document.querySelector('[data-qa="rounds-status"]');
    },

    getResultBar() {
      const btn = document.querySelector(
        '[data-qa="close-round-result"], [data-qa="result-bar-save-location"], [data-qa="result-bar-home"], [data-qa="play-again-button"]'
      );
      const bar = btn?.parentElement?.parentElement;
      const stack = bar?.parentElement;
      if (!bar || !stack || bar === document.body || !this.isVisible(bar)) return null;
      return (bar.children?.length >= 2 || /bar|root/i.test(bar.className || '')) ? { bar, stack } : null;
    },

    isResultScreen() {
      if (this.getResultBar()) return true;
      const bottom = document.querySelector('[data-qa="result-view-bottom"]');
      if (this.isVisible(bottom)) return true;
      const top = document.querySelector('[data-qa="result-view-top"]');
      return Boolean(top && this.isVisible(top) && (document.querySelector('[data-qa="correct-location-marker"]') || (!game.inProgress && game.id)));
    },

    shouldHideHud() {
      if (this.hideKeyHeld || !this.isInGamePage()) return true;
      const anchor = this.getHudAnchor();
      return Boolean(anchor && !this.isVisible(anchor));
    },

    applyVisibility() {
      const hidden = this.shouldHideHud();
      for (const host of [this.hud, this.summary]) {
        if (!host) continue;
        host.el.style.opacity = hidden ? '0' : '1';
        host.el.style.visibility = hidden ? 'hidden' : 'visible';
      }
    },

    getHedgePace() {
      const threshold = Number(store.settings.hedgeThreshold) || 20000;
      const roundsLeft = Math.max(0, game.roundCount - (game.inProgress ? game.round - 1 : game.round));
      if (!game.id || roundsLeft === 0) return null;
      const needed = Math.max(0, threshold - game.totalScore);
      if (needed === 0) return { text: 'LOCKED', status: 'locked' };
      if (needed > roundsLeft * 5000) return { text: 'DEAD', status: 'dead' };
      return { text: `${(Math.ceil(needed / roundsLeft) / 1000).toFixed(1)}k/rd`, status: 'alive' };
    },

    renderHud() {
      if (!document.body) return;
      if (this.shouldHideHud()) return this.applyVisibility();

      this.hud ||= this.createHost('gg-streaks-plus-hud');
      if (this.hud.el.parentElement !== document.body) document.body.appendChild(this.hud.el);

      let top = 72, right = 16;
      const rect = this.getHudAnchor()?.getBoundingClientRect?.();
      if (rect && rect.width > 0 && rect.height > 0) {
        top = Math.round(rect.bottom + 6);
        right = Math.max(8, Math.round(WIN.innerWidth - rect.right));
      }
      this.hud.el.style.cssText = `position:fixed;top:${top}px;right:${right}px;z-index:9990;pointer-events:none;opacity:1;visibility:visible;transition:opacity .12s ease;`;

      const pace = store.settings.enabled.hedge ? this.getHedgePace() : null;
      const sections = STREAK_IDS.filter((id) => store.settings.enabled[id]).map((id) => {
        const sub = id === 'hedge' && pace ? `<div class="pace pace-${pace.status}">${pace.text}</div>` : '';
        return `<button class="section" data-open="1" title="${LABELS[id]} Streak"><div class="label">${LABELS[id]}</div><div class="value">${store.streaks[id].streak}</div>${sub}</button>`;
      }).join('');

      const html = `<div class="bar">${sections || '<span class="label" style="padding:4px 6px;">STREAKS OFF</span>'}<button class="gear" data-open="1" title="Settings">⚙</button></div>`;
      if (this.setShadowHtml(this.hud, HUD_CSS, html)) {
        this.hud.shadow.querySelectorAll('[data-open]').forEach((b) =>
          b.addEventListener('click', (e) => { e.stopPropagation(); this.toggleModal(); })
        );
      }
    },

    formatResultItem(id) {
      const slot = store.streaks[id];
      const stat = (body) => `<div class="stat"><span class="stat-label">${LABELS[id]}</span><span class="stat-val">${body}</span></div>`;

      if (game.checkingApi && id !== 'hedge') return stat('<span class="muted">Checking...</span>');
      if (game.apiError[id]) return stat(`<span class="muted">Geocode failed</span><span class="count">${slot.streak}</span>`);

      const lost = `<span class="lost-badge">LOST</span><span class="ended">was ${slot.previous}</span>`;
      if (id === 'hedge') {
        return slot.streak > 0 && slot.lastResult !== 'miss'
          ? stat(`<span class="ok">✓ ${esc(slot.guessName || '')}</span><span class="count">${slot.streak}</span>`)
          : stat(`<span class="bad">✗ ${esc(slot.guessName || 'Missed')}</span>${lost}`);
      }

      if (slot.streak > 0) {
        return stat(`<span class="ok">✓ ${esc(slot.actualName || slot.guessName || 'Correct')}</span><span class="count">${slot.streak}</span>`);
      }
      const miss = slot.guessName && slot.actualName
        ? `<span class="bad">✗ ${esc(slot.guessName)}</span><span class="arrow">→</span><span class="ok">${esc(slot.actualName)}</span>`
        : '<span class="bad">✗ No guess</span>';
      return stat(`${miss}${lost}`);
    },

    renderSummary() {
      if (!document.body) return;
      const ids = STREAK_IDS.filter((id) =>
        store.settings.enabled[id] &&
        (id !== 'hedge' || game.round >= game.roundCount) &&
        (game.checkingApi || game.apiError[id] || store.streaks[id].lastResult !== null)
      );

      if (this.shouldHideHud() || !isTrackingAllowed() || !this.isResultScreen() || !ids.length) {
        if (this.summary) this.summary.el.style.display = 'none';
        return;
      }

      this.summary ||= this.createHost('gg-streaks-plus-summary');
      const el = this.summary.el;
      const barInfo = this.getResultBar();
      const baseCss = 'display:flex;justify-content:center;pointer-events:none;opacity:1;visibility:visible;transition:opacity .12s ease;';

      let surfaceStyle = '';
      if (barInfo) {
        const { bar, stack } = barInfo;
        const surface = bar.querySelector?.('[class*="surface"]') || bar;
        const scs = WIN.getComputedStyle?.(surface);
        if (scs?.backgroundColor && scs.backgroundColor !== 'rgba(0, 0, 0, 0)' && scs.backgroundColor !== 'transparent') {
          surfaceStyle += `--bar-bg:${scs.backgroundColor};`;
        }
        if (scs?.backdropFilter && scs.backdropFilter !== 'none') {
          surfaceStyle += `--bar-blur:${scs.backdropFilter};`;
        }

        const stackCs = WIN.getComputedStyle?.(stack);
        const vertical = !stackCs || stackCs.display !== 'flex' || stackCs.flexDirection.startsWith('column');
        if (vertical) {
          if (el.parentElement !== stack || el.nextElementSibling !== bar) stack.insertBefore(el, bar);
          el.style.cssText = `${baseCss}${surfaceStyle}width:100%;margin-bottom:6px;`;
        } else {
          if (el.parentElement !== document.body) document.body.appendChild(el);
          const rect = bar.getBoundingClientRect?.();
          const bottom = rect?.height > 0 ? Math.max(16, Math.round((WIN.innerHeight || 900) - rect.top + 8)) : 110;
          el.style.cssText = `${baseCss}${surfaceStyle}position:fixed;left:50%;bottom:${bottom}px;transform:translateX(-50%);z-index:9991;max-width:calc(100vw - 24px);`;
        }
      } else {
        const bottomEl = document.querySelector('[data-qa="result-view-bottom"]');
        if (bottomEl && this.isVisible(bottomEl)) {
          bottomEl.style.flex = '0 0 auto';
          bottomEl.style.maxHeight = 'none';
          bottomEl.style.height = 'auto';
          const first = Array.from(bottomEl.children || []).find((c) => c !== el) || null;
          if (el.parentElement !== bottomEl) bottomEl.insertBefore(el, first);
          el.style.cssText = `${baseCss}width:100%;padding:8px 12px 0;box-sizing:border-box;`;
        } else {
          if (el.parentElement !== document.body) document.body.appendChild(el);
          el.style.cssText = `${baseCss}position:fixed;left:50%;bottom:110px;transform:translateX(-50%);z-index:9991;max-width:calc(100vw - 24px);`;
        }
      }

      this.setShadowHtml(this.summary, SUMMARY_CSS, `<div class="pill">${ids.map((id) => this.formatResultItem(id)).join('')}</div>`);
    },

    toggleModal(force) {
      this.modalOpen = typeof force === 'boolean' ? force : !this.modalOpen;
      this.renderModal();
    },

    renderModal() {
      if (!document.body) return;
      if (!this.modalOpen) {
        this.modal?.el.remove();
        this.modal = null;
        return;
      }

      if (!this.modal) {
        this.modal = this.createHost('gg-streaks-plus-modal', false);
        this.modal.el.style.cssText = 'position:fixed;inset:0;z-index:2147483647;';
        document.body.appendChild(this.modal.el);
      }

      const s = store.settings;
      const sw = (attr, checked) => `<input type="checkbox" class="sw-input" ${attr} ${checked ? 'checked' : ''}><span class="sw-track"></span>`;

      const rows = STREAK_IDS.map((id) => {
        const slot = store.streaks[id];
        const hk = HOTKEYS[id];
        const hint = `${hk.alt ? 'Alt+' : ''}${hk.inc}/${hk.dec}/${hk.reset}/${hk.undo}`;
        return `
          <div class="streak-card ${s.enabled[id] ? '' : 'is-off'}">
            <div class="card-top">
              <label class="switch-row">${sw(`data-toggle="${id}"`, s.enabled[id])}<span class="streak-name">${LABELS[id]}</span></label>
              <div class="ctrl-group">
                <span class="count-pill">${slot.streak}</span>
                <button class="ctrl-btn" data-act="dec" data-id="${id}" title="-1">−</button>
                <button class="ctrl-btn" data-act="inc" data-id="${id}" title="+1">+</button>
                <button class="ctrl-btn" data-act="undo" data-id="${id}" ${slot.undoStack.length ? '' : 'disabled'} title="Undo">↺</button>
                <button class="ctrl-btn ctrl-reset" data-act="reset" data-id="${id}" title="Reset">0</button>
              </div>
            </div>
            <div class="hk-line">${hint}</div>
          </div>`;
      }).join('');

      const html = `
        <div class="backdrop" data-close="backdrop">
          <div class="panel">
            <div class="header"><h3 class="title">Streaks+</h3><button class="close" data-close="btn" aria-label="Close">×</button></div>
            <div class="streaks">${rows}</div>
            <div class="sep"></div>
            <div class="prefs">
              <label class="pref-row"><span>Hedge score</span><input type="number" class="num-input" id="opt-hedge" min="0" max="25000" step="500" value="${s.hedgeThreshold}"></label>
              <label class="pref-row"><span>Track challenges</span>${sw('data-pref="enabledOnChallenges"', s.enabledOnChallenges)}</label>
              <label class="pref-row"><span>Group territories</span>${sw('data-pref="sovereignTerritories"', s.sovereignTerritories)}</label>
              <label class="pref-row"><span>Keyboard shortcuts</span>${sw('data-pref="hotkeysEnabled"', s.hotkeysEnabled)}</label>
            </div>
          </div>
        </div>`;

      if (!this.setShadowHtml(this.modal, MODAL_CSS, html)) return;

      const root = this.modal.shadow;
      root.querySelector('[data-close="backdrop"]').addEventListener('click', (e) => {
        if (e.target.dataset.close === 'backdrop') this.toggleModal(false);
      });
      root.querySelector('[data-close="btn"]').addEventListener('click', () => this.toggleModal(false));

      root.querySelectorAll('[data-toggle]').forEach((el) => el.addEventListener('change', () => {
        store.settings.enabled[el.dataset.toggle] = el.checked;
        saveStore();
        this.render();
      }));

      root.querySelectorAll('[data-pref]').forEach((el) => el.addEventListener('change', () => {
        store.settings[el.dataset.pref] = el.checked;
        saveStore();
        this.render();
      }));

      root.querySelectorAll('[data-act]').forEach((btn) => btn.addEventListener('click', () => {
        const { id, act } = btn.dataset;
        if (act === 'inc') adjustStreak(id, 1);
        else if (act === 'dec') adjustStreak(id, -1);
        else if (act === 'undo') undoStreak(id);
        else if (act === 'reset') setStreak(id, 0);
      }));

      root.getElementById('opt-hedge').addEventListener('change', (e) => {
        store.settings.hedgeThreshold = Math.max(0, Math.min(25000, Number(e.target.value) || 20000));
        saveStore();
        this.render();
      });
    },

    render() {
      this.renderHud();
      this.renderSummary();
      if (this.modalOpen) this.renderModal();
    },
  };

  /* ------------------------------------------------------------------------- */
  /* Keyboard Shortcuts, Hold-V Sync & SPA Observers                           */
  /* ------------------------------------------------------------------------- */
  const isEditable = (el) => el?.nodeType === 1 && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
  const getDigit = (e) => (/^Digit[0-9]$/.test(e.code) ? e.code.slice(5) : (/^[0-9]$/.test(e.key) ? e.key : null));

  function installListeners() {
    // Sync with GeoGuessr's Hold-V UI hide
    WIN.addEventListener('keydown', (e) => {
      if (e.code === 'KeyV' && !e.ctrlKey && !e.metaKey && !e.altKey && !ui.modalOpen && !isEditable(e.target) && !ui.hideKeyHeld) {
        ui.hideKeyHeld = true;
        ui.applyVisibility();
      }
    }, true);

    const releaseHideKey = () => {
      if (!ui.hideKeyHeld) return;
      ui.hideKeyHeld = false;
      ui.scheduleRender();
    };
    WIN.addEventListener('keyup', (e) => { if (e.code === 'KeyV') releaseHideKey(); }, true);
    WIN.addEventListener('blur', releaseHideKey);

    // Sync with clicking GeoGuessr's Hide UI button
    document.addEventListener('click', (e) => {
      if (e.target?.closest?.('[data-qa="toggle-hide-game-hud"]')) {
        ui.scheduleRender();
        setTimeout(() => ui.scheduleRender(), 220);
      }
    }, true);

    // Streak hotkeys & Escape to close modal
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && ui.modalOpen) return ui.toggleModal(false);
      if (!store.settings.hotkeysEnabled || e.ctrlKey || e.metaKey || isEditable(e.target) || !ui.isInGamePage()) return;

      const digit = getDigit(e);
      if (!digit) return;

      for (const id of STREAK_IDS) {
        if (!store.settings.enabled[id]) continue;
        const hk = HOTKEYS[id];
        if (Boolean(e.altKey) !== Boolean(hk.alt)) continue;
        if (digit === hk.inc)   { e.preventDefault(); return adjustStreak(id, 1); }
        if (digit === hk.dec)   { e.preventDefault(); return adjustStreak(id, -1); }
        if (digit === hk.reset) { e.preventDefault(); return setStreak(id, 0); }
        if (digit === hk.undo)  { e.preventDefault(); return undoStreak(id); }
      }
    });

    // SPA navigation, resize & multi-tab sync
    for (const fn of ['pushState', 'replaceState']) {
      const orig = WIN.history[fn];
      WIN.history[fn] = function (...args) {
        const res = orig.apply(this, args);
        ui.scheduleRender();
        return res;
      };
    }
    WIN.addEventListener('popstate', () => ui.scheduleRender());
    WIN.addEventListener('resize', () => ui.scheduleRender());
    WIN.addEventListener('storage', (e) => {
      if (e.key === STORAGE_KEY) {
        store = loadStore();
        ui.scheduleRender();
      }
    });
  }

  function startObserver() {
    if (!document.body) return;
    const watched = new WeakSet();
    const attrObs = new MutationObserver(() => ui.scheduleRender());
    const watchAttrs = () => {
      const anchor = ui.getHudAnchor();
      for (const el of [anchor, anchor?.parentElement, document.querySelector('[data-qa="result-view-bottom"]'), document.querySelector('[data-qa="result-view-top"]')]) {
        if (el && el !== document.body && !watched.has(el)) {
          watched.add(el);
          attrObs.observe(el, { attributes: true, attributeFilter: ['class', 'style', 'data-game-hud'] });
        }
      }
    };

    const isOwn = (n) => n?.nodeType === 1 && typeof n.id === 'string' && n.id.startsWith('gg-streaks-plus-');
    const isOwnMutation = (m) => isOwn(m.target) || ((m.addedNodes.length + m.removedNodes.length) > 0 && [...m.addedNodes, ...m.removedNodes].every(isOwn));

    new MutationObserver((muts) => {
      if (!muts.some((m) => !isOwnMutation(m))) return;
      watchAttrs();
      ui.scheduleRender();
    }).observe(document.body, { childList: true, subtree: true });

    watchAttrs();
    ui.render();
  }

  /* ------------------------------------------------------------------------- */
  /* Bootstrap                                                                 */
  /* ------------------------------------------------------------------------- */
  installFetchHook();
  installListeners();

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startObserver);
  } else {
    startObserver();
  }
})();
