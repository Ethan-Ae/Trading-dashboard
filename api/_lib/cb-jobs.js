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

export async function runRates({ sb, fetchImpl = fetch, now = new Date() } = {}) {
  const today = isoDay(now);
  const start = isoDay(now.getTime() - 8 * 365 * DAY);

  const [{ data: cbRows, error: e1 }, { data: meetings, error: e2 }] = await Promise.all([
    sb.from('central_banks').select('currency, manual_override'),
    sb.from('cb_meetings').select('currency, meeting_date').gte('meeting_date', today).order('meeting_date'),
  ]);
  if (e1) throw new Error('lecture central_banks : ' + e1.message);
  if (e2) throw new Error('lecture cb_meetings : ' + e2.message);

  const locked = new Set((cbRows || []).filter(r => r.manual_override).map(r => r.currency));
  const nextMeeting = {};
  for (const m of meetings || []) if (!nextMeeting[m.currency]) nextMeeting[m.currency] = m.meeting_date;

  const rows = [], errors = [], skipped = [];
  await Promise.all(Object.entries(BANKS).map(async ([cur, b]) => {
    if (locked.has(cur)) { skipped.push(cur); return; }
    try {
      const csv = await fetchText(fetchImpl, `${BIS_URL}/D.${b.bis}?startPeriod=${start}&detail=dataonly&format=csv`);
      const s = summarizeRates(parseBisCsv(csv));
      if (!s) throw new Error('aucune observation');
      const row = {
        currency: cur, bank: b.bank,
        rate: s.rate, rate_upper: null, rate_as_of: s.asOf, rate_source: 'bis',
        next_meeting: nextMeeting[cur] || null,
        updated_at: new Date().toISOString(),
      };
      // Fed : la BIS publie le MILIEU de la fourchette cible (largeur 25 pb)
      if (cur === 'USD') { row.rate_upper = Math.round((s.rate + 0.125) * 1000) / 1000; }
      if (s.lastChangeDate) { row.last_change_date = s.lastChangeDate; row.last_change_bps = s.lastChangeBps; }
      rows.push(row);
    } catch (e) {
      errors.push(`${cur}: ${e.message}`);
    }
  }));

  if (rows.length) {
    const { error } = await sb.from('central_banks').upsert(rows, { onConflict: 'currency' });
    if (error) throw new Error('écriture central_banks : ' + error.message);
  }
  return { updated: rows.map(r => r.currency).sort(), skipped, errors };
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

// Biais à partir de la variation attendue (±12,5 pb = une demi-décision)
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
