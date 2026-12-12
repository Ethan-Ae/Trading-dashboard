// ════════════════════════════════════════════════════════════════
//  Collectes automatiques « Banques centrales »
//   - runRates()      : taux directeurs BIS (1×/jour)
//   - runPolymarket() : probabilités Polymarket par réunion (1×/heure)
//  N'écrivent QUE dans : central_banks, cb_meeting_probs,
//  cb_meeting_probs_history. Aucune suppression.
// ════════════════════════════════════════════════════════════════

export const BANKS = {
  USD: { bank: 'Fed',  bis: 'US', pmQuery: 'Fed Decision',                         pmTitle: /^Fed decision in /i },
  EUR: { bank: 'BCE',  bis: 'XM', pmQuery: 'ECB Interest Rates',                   pmTitle: /^ECB interest rates:/i },
  GBP: { bank: 'BoE',  bis: 'GB', pmQuery: 'Bank of England Decision',             pmTitle: /^Bank of England decision in /i },
  JPY: { bank: 'BoJ',  bis: 'JP', pmQuery: 'Bank of Japan Decision',               pmTitle: /^Bank of Japan decision in /i },
  CHF: { bank: 'BNS',  bis: 'CH', pmQuery: 'Swiss National Bank Decision',         pmTitle: /^Swiss National Bank decision in /i },
  CAD: { bank: 'BoC',  bis: 'CA', pmQuery: 'Bank of Canada Decision',              pmTitle: /^Bank of Canada decision in /i },
  AUD: { bank: 'RBA',  bis: 'AU', pmQuery: 'Reserve Bank of Australia Decision',   pmTitle: /^Reserve Bank of Australia decision in /i },
  NZD: { bank: 'RBNZ', bis: 'NZ', pmQuery: 'Reserve Bank of New Zealand Decision', pmTitle: /^Reserve Bank of New Zealand decision in /i },
};

const BIS_URL   = 'https://stats.bis.org/api/v1/data/WS_CBPOL';
const GAMMA_URL = 'https://gamma-api.polymarket.com';
const DAY = 86400000;

export const isoDay = (d) => new Date(d).toISOString().slice(0, 10);
const dayDiff = (a, b) => Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / DAY);

async function fetchText(fetchImpl, url, timeoutMs = 20000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetchImpl(url, { signal: ctrl.signal, headers: { 'User-Agent': 'rates-dashboard/1.0' } });
    if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
    return await r.text();
  } finally { clearTimeout(t); }
}

// ── BIS ─────────────────────────────────────────────────────────────────────
// CSV « dataonly » : FREQ,REF_AREA,TIME_PERIOD,OBS_VALUE
export function parseBisCsv(text) {
  const lines = text.trim().split(/\r?\n/);
  const head = lines.shift().split(',');
  const iP = head.indexOf('TIME_PERIOD'), iV = head.indexOf('OBS_VALUE');
  if (iP < 0 || iV < 0) throw new Error('CSV BIS inattendu');
  const out = [];
  for (const l of lines) {
    const c = l.split(',');
    const v = parseFloat(c[iV]);
    if (c[iP] && Number.isFinite(v)) out.push([c[iP], v]);
  }
  out.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return out;
}

// Dernière valeur + dernier changement (date de la 1re observation au nouveau niveau)
export function summarizeRates(obs) {
  if (!obs.length) return null;
  const [asOf, rate] = obs[obs.length - 1];
  let lastChangeDate = null, lastChangeBps = null;
  for (let i = obs.length - 1; i > 0; i--) {
    if (obs[i][1] !== obs[i - 1][1]) {
      lastChangeDate = obs[i][0];
      lastChangeBps = Math.round((obs[i][1] - obs[i - 1][1]) * 100);
      break;
    }
  }
  return { asOf, rate, lastChangeDate, lastChangeBps };
}

// ── Décisions Polymarket RÉSOLUES (rattrapage du retard de publication BIS) ──
// Une décision est retenue si l'événement est clos et qu'exactement UNE issue
// a été résolue « Oui » (prix [1,0]). Date de décision = min(date de fin, date
// de clôture) en UTC. En cas de résolutions contradictoires pour une même
// date, la décision est ignorée.
const BUCKET_BPS = { p_cut50: -50, p_cut25: -25, p_hold: 0, p_hike25: 25, p_hike50: 50 };

export function resolvedDecision(ev) {
  if (!ev || ev.closed !== true) return null;
  let winner = null, yesCount = 0;
  for (const m of ev.markets || []) {
    const k = outcomeBucket(m.groupItemTitle || m.question);
    if (!k) continue;
    let prices = m.outcomePrices;
    try { if (typeof prices === 'string') prices = JSON.parse(prices); } catch { prices = null; }
    if (!Array.isArray(prices) || m.closed === false) return null;   // issue pas encore tranchée
    const yes = parseFloat(prices[0]);
    if (yes === 1) { winner = k; yesCount++; }
    else if (yes !== 0) return null;                                 // prix non définitif
  }
  if (yesCount !== 1) return null;
  const days = [ev.endDate, ev.closedTime].map(d => String(d || '').slice(0, 10)).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d));
  if (!days.length) return null;
  const date = days.sort()[0];
  // « 50+ bps » : on ne peut pas connaître l'ampleur exacte au-delà de 50 → ignoré
  if (winner === 'p_cut50' || winner === 'p_hike50') {
    const lbl = (ev.markets || []).map(m => m.groupItemTitle || '').join(' ');
    if (/50\s*\+/.test(lbl)) return { date, bps: BUCKET_BPS[winner], slug: ev.slug, approx: true };
  }
  return { date, bps: BUCKET_BPS[winner], slug: ev.slug, approx: false };
}

async function searchClosedEvents(fetchImpl, q) {
  const all = [];
  for (let page = 1; page <= 4; page++) {
    const u = `${GAMMA_URL}/public-search?` + new URLSearchParams({ q, limit_per_type: '50', events_status: 'closed', page: String(page) });
    const j = JSON.parse(await fetchText(fetchImpl, u));
    if (Array.isArray(j.events)) all.push(...j.events);
    if (!j.pagination || !j.pagination.hasMore) break;
  }
  return all;
}

// Décisions résolues des `days` derniers jours, triées par date (une par date)
export async function recentResolvedDecisions(fetchImpl, b, now, days = 30) {
  const from = isoDay(now.getTime() - days * DAY), to = isoDay(now);
  const byDate = new Map();
  for (const ev of await searchClosedEvents(fetchImpl, b.pmQuery)) {
    if (!b.pmTitle.test(ev.title || '')) continue;
    const d = resolvedDecision(ev);
    if (!d || d.date < from || d.date > to) continue;
    const prev = byDate.get(d.date);
    if (prev === undefined) byDate.set(d.date, d);
    else if (prev && prev.bps !== d.bps) byDate.set(d.date, null);       // contradiction → ignorée
  }
  return [...byDate.values()].filter(Boolean).sort((a, b) => (a.date < b.date ? -1 : 1));
}

// La BIS « couvre » une décision si elle montre un changement à partir de cette
// date, ou si elle publie 10 jours ou plus après sans changement (la BIS fait foi).
export const BIS_TRUST_DAYS = 10;
export function applyResolved(s, decisions) {
  let rate = s.rate, lastDate = s.lastChangeDate, lastBps = s.lastChangeBps, used = null;
  for (const d of decisions) {
    const covered = (s.lastChangeDate && s.lastChangeDate >= d.date) || dayDiff(s.asOf, d.date) >= BIS_TRUST_DAYS;
    // Pause : le taux ne change pas, la BIS reste la source
    if (covered || d.approx || d.bps === 0) continue;
    rate = Math.round((rate + d.bps / 100) * 1000) / 1000;
    lastDate = d.date; lastBps = d.bps;
    used = d;
  }
  return used ? { rate, lastChangeDate: lastDate, lastChangeBps: lastBps, asOf: used.date, source: 'polymarket_resolved', slug: used.slug }
              : { rate: s.rate, lastChangeDate: s.lastChangeDate, lastChangeBps: s.lastChangeBps, asOf: s.asOf, source: 'bis' };
}

// Correction « Polymarket (résolu) » : app_settings[OVERLAY_KEY] = { USD: {...}, ... }
// (aucune policy RLS sur app_settings → jamais lisible directement par un client)
export const OVERLAY_KEY = 'cb_rate_overlay';
// Fed : la BIS publie le MILIEU de la fourchette cible (largeur 25 pb)
const upperFor = (cur, rate) => (cur === 'USD' ? Math.round((rate + 0.125) * 1000) / 1000 : null);

export async function runRates({ sb, fetchImpl = fetch, now = new Date() } = {}) {
  const today = isoDay(now);
  const start = isoDay(now.getTime() - 8 * 365 * DAY);

  const [{ data: cbRows, error: e1 }, { data: meetings, error: e2 }, { data: ovRow, error: e3 }] = await Promise.all([
    sb.from('central_banks').select('currency, manual_override'),
    sb.from('cb_meetings').select('currency, meeting_date').gte('meeting_date', today).order('meeting_date'),
    sb.from('app_settings').select('value').eq('key', OVERLAY_KEY).maybeSingle(),
  ]);
  if (e1) throw new Error('lecture central_banks : ' + e1.message);
  if (e2) throw new Error('lecture cb_meetings : ' + e2.message);
  if (e3) throw new Error('lecture app_settings : ' + e3.message);
  const prevOverlay = (ovRow && ovRow.value && typeof ovRow.value === 'object') ? ovRow.value : {};
  const overlay = {};

  const locked = new Set((cbRows || []).filter(r => r.manual_override).map(r => r.currency));
  const nextMeeting = {};
  for (const m of meetings || []) if (!nextMeeting[m.currency]) nextMeeting[m.currency] = m.meeting_date;

  const rows = [], errors = [], skipped = [], corrected = [];
  await Promise.all(Object.entries(BANKS).map(async ([cur, b]) => {
    if (locked.has(cur)) { skipped.push(cur); return; }           // verrou : pas de correction non plus
    try {
      const csv = await fetchText(fetchImpl, `${BIS_URL}/D.${b.bis}?startPeriod=${start}&detail=dataonly&format=csv`);
      const bis = summarizeRates(parseBisCsv(csv));
      if (!bis) throw new Error('aucune observation');
      // Décisions Polymarket résolues plus récentes que la BIS (erreur non bloquante)
      let decisions = [];
      try { decisions = await recentResolvedDecisions(fetchImpl, b, now); }
      catch (e) { errors.push(`${cur}: Polymarket résolu indisponible (${e.message})`); }
      // central_banks = BIS uniquement (vue client)
      const row = {
        currency: cur, bank: b.bank,
        rate: bis.rate, rate_upper: upperFor(cur, bis.rate), rate_as_of: bis.asOf, rate_source: 'bis',
        next_meeting: nextMeeting[cur] || null,
        updated_at: new Date().toISOString(),
      };
      if (bis.lastChangeDate) { row.last_change_date = bis.lastChangeDate; row.last_change_bps = bis.lastChangeBps; }
      rows.push(row);
      // Correction Polymarket (résolu) : stockée à part, servie seulement par /api/cb-probs
      const s = applyResolved(bis, decisions);
      if (s.source !== 'bis') {
        corrected.push(`${cur} ${s.lastChangeBps > 0 ? '+' : ''}${s.lastChangeBps} pb (${s.asOf})`);
        overlay[cur] = {
          rate: s.rate, rate_upper: upperFor(cur, s.rate), rate_as_of: s.asOf, rate_source: s.source,
          last_change_date: s.lastChangeDate, last_change_bps: s.lastChangeBps, event_slug: s.slug,
        };
      }
    } catch (e) {
      errors.push(`${cur}: ${e.message}`);
      if (prevOverlay[cur]) overlay[cur] = prevOverlay[cur];        // BIS indisponible : on garde l'ancienne correction
    }
  }));

  if (rows.length) {
    const { error } = await sb.from('central_banks').upsert(rows, { onConflict: 'currency' });
    if (error) throw new Error('écriture central_banks : ' + error.message);
  }
  const { error: eo } = await sb.from('app_settings')
    .upsert({ key: OVERLAY_KEY, value: overlay, updated_at: new Date().toISOString() }, { onConflict: 'key' });
  if (eo) throw new Error('écriture app_settings : ' + eo.message);
  return { updated: rows.map(r => r.currency).sort(), corrected: corrected.sort(), skipped, errors };
}

// ── Polymarket ──────────────────────────────────────────────────────────────
export function outcomeBucket(label) {
  const t = String(label || '').toLowerCase();
  if (/no change|unchanged|\bhold\b|\bpause\b/.test(t)) return 'p_hold';
  const m = /(\d+)\s*\+?\s*bps?\b[^a-z]*(decrease|cut|increase|hike|raise)/.exec(t);
  if (!m) return null;
  const big = Number(m[1]) >= 50;
  return /decrease|cut/.test(m[2]) ? (big ? 'p_cut50' : 'p_cut25') : (big ? 'p_hike50' : 'p_hike25');
}

export function eventToProbs(ev) {
  const p = { p_cut50: 0, p_cut25: 0, p_hold: 0, p_hike25: 0, p_hike50: 0 };
  let found = 0;
  for (const m of ev.markets || []) {
    const k = outcomeBucket(m.groupItemTitle || m.question);
    if (!k) continue;
    let prices = m.outcomePrices;
    try { if (typeof prices === 'string') prices = JSON.parse(prices); } catch { prices = null; }
    const yes = Array.isArray(prices) ? parseFloat(prices[0]) : NaN;
    if (!Number.isFinite(yes)) continue;
    p[k] += yes; found++;
  }
  const sum = p.p_cut50 + p.p_cut25 + p.p_hold + p.p_hike25 + p.p_hike50;
  if (found < 2 || !(sum > 0)) return null;
  for (const k of Object.keys(p)) p[k] = Math.round((p[k] / sum) * 10000) / 10000;   // normalisé, somme = 1
  const expected = 25 * (p.p_hike25 - p.p_cut25) + 50 * (p.p_hike50 - p.p_cut50);
  return { ...p, expected_bps: Math.round(expected * 100) / 100 };
}

// Biais à partir des probabilités : « incertain » si les deux scénarios les plus
// probables (baisse · pause · hausse) sont à moins de 10 points l'un de l'autre,
// sinon selon la variation attendue (±12,5 pb = une demi-décision).
export const UNCERTAIN_GAP = 0.10;
export function biasFromProbs(p) {
  if (!p) return null;
  const g = [
    Number(p.p_cut25) + Number(p.p_cut50),
    Number(p.p_hold),
    Number(p.p_hike25) + Number(p.p_hike50),
  ];
  if (g.some(x => !Number.isFinite(x))) return null;
  g.sort((a, b) => b - a);
  if (g[0] - g[1] < UNCERTAIN_GAP - 1e-9) return 'incertain';
  return biasFromExpected(p.expected_bps === null || p.expected_bps === undefined ? null : Number(p.expected_bps));
}

export function biasFromExpected(bps) {
  if (bps === null || bps === undefined || !Number.isFinite(Number(bps))) return null;
  if (bps >= 12.5) return 'hausse';
  if (bps <= -12.5) return 'baisse';
  return 'pause';
}

async function searchEvents(fetchImpl, q) {
  const u = `${GAMMA_URL}/public-search?` + new URLSearchParams({ q, limit_per_type: '50', events_status: 'active' });
  const j = JSON.parse(await fetchText(fetchImpl, u));
  return Array.isArray(j.events) ? j.events : [];
}

export async function runPolymarket({ sb, fetchImpl = fetch, now = new Date() } = {}) {
  const from = isoDay(now.getTime() - DAY);   // la réunion du jour reste suivie
  const { data: meetings, error } = await sb.from('cb_meetings')
    .select('currency, meeting_date').gte('meeting_date', from).order('meeting_date');
  if (error) throw new Error('lecture cb_meetings : ' + error.message);

  const byCur = {};
  for (const m of meetings || []) (byCur[m.currency] ||= []).push(m.meeting_date);

  const observedAt = new Date(Math.floor(now.getTime() / 3600000) * 3600000).toISOString();
  const latest = new Map();   // clé currency|date → ligne (la plus liquide si doublon)
  const errors = [], unmatched = [];

  await Promise.all(Object.entries(BANKS).map(async ([cur, b]) => {
    try {
      const events = (await searchEvents(fetchImpl, b.pmQuery))
        .filter(e => !e.closed && e.active !== false && b.pmTitle.test(e.title || ''));
      for (const ev of events) {
        const endDay = (ev.endDate || '').slice(0, 10);
        if (!endDay) continue;
        // Réunion officielle la plus proche de la date de fin (±2 jours)
        let best = null;
        for (const d of byCur[cur] || []) {
          const diff = Math.abs(dayDiff(d, endDay));
          if (diff <= 2 && (!best || diff < best.diff)) best = { d, diff };
        }
        if (!best) { unmatched.push(`${cur}:${ev.slug}`); continue; }
        const probs = eventToProbs(ev);
        if (!probs) { errors.push(`${cur}: issues illisibles (${ev.slug})`); continue; }
        const row = {
          currency: cur, meeting_date: best.d, event_slug: ev.slug, ...probs,
          liquidity: Number(ev.liquidity) || null, volume: Number(ev.volume) || null,
          fetched_at: now.toISOString(),
        };
        const key = `${cur}|${best.d}`;
        const prev = latest.get(key);
        if (!prev || (row.liquidity || 0) > (prev.liquidity || 0)) latest.set(key, row);
      }
    } catch (e) {
      errors.push(`${cur}: ${e.message}`);
    }
  }));

  const rows = [...latest.values()];
  if (rows.length) {
    const { error: e1 } = await sb.from('cb_meeting_probs').upsert(rows, { onConflict: 'currency,meeting_date' });
    if (e1) throw new Error('écriture cb_meeting_probs : ' + e1.message);
    const hist = rows.map(({ event_slug, volume, fetched_at, ...r }) => ({ ...r, observed_at: observedAt }));
    const { error: e2 } = await sb.from('cb_meeting_probs_history')
      .upsert(hist, { onConflict: 'currency,meeting_date,observed_at' });
    if (e2) throw new Error('écriture cb_meeting_probs_history : ' + e2.message);
  }
  return { meetings: rows.map(r => `${r.currency} ${r.meeting_date}`).sort(), unmatched, errors };
}
