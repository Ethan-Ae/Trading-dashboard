// ════════════════════════════════════════════════════════════════
//  Collectes automatiques « Banques centrales »
//   - runRates()      : taux directeurs BIS + sources officielles (1×/heure)
//   - runPolymarket() : probabilités Polymarket par réunion (1×/heure)
//  N'écrivent QUE dans : central_banks, cb_rate_history, cb_meeting_probs,
//  cb_meeting_probs_history, app_settings (état des sources). Aucune suppression.
// ════════════════════════════════════════════════════════════════

import { OFFICIAL, fetchOfficial } from './cb-official.js';
import { readMeetings, active } from './cb-calendar.js';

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

// ── Fusion BIS + source officielle ─────────────────────────────────────────
// La BIS publie avec ~1 semaine de retard. Une décision officielle plus récente
// (communiqué / API de la banque centrale) est appliquée tant que la BIS ne l'a
// pas publiée ; dès que la BIS montre le changement, elle reprend la main.
// Si la BIS publie 10 jours après la décision SANS ce changement, la BIS fait foi.
export const BIS_TRUST_DAYS = 10;
export const MAX_MOVE_BPS = 100;
const bisPage = (code) => `https://data.bis.org/topics/CBPOL/BIS%2CWS_CBPOL%2C1.0/D.${code}`;
// Fed : la BIS publie le MILIEU de la fourchette cible (largeur 25 pb)
const upperFor = (cur, rate) => (cur === 'USD' ? Math.round((rate + 0.125) * 1000) / 1000 : null);
const same = (a, b) => Math.abs(Number(a) - Number(b)) < 1e-9;
const bisCovers = (bis, date) =>
  (bis.lastChangeDate && bis.lastChangeDate >= date) || dayDiff(bis.asOf, date) >= BIS_TRUST_DAYS;

// → { row: champs à écrire, status: 'bis'|'official'|'kept'|'rejected'|'conflict', note }
export function mergeOfficial(cur, code, bis, off, prev) {
  const base = {
    rate: bis.rate, rate_upper: upperFor(cur, bis.rate), rate_as_of: bis.asOf, rate_source: 'bis',
    rate_source_url: bisPage(code),
    last_change_date: bis.lastChangeDate, last_change_bps: bis.lastChangeBps,
  };
  if (off && off.confirm_only) return confirmOnly(base, bis, off);
  if (!off) {
    // Source officielle indisponible : on garde la dernière valeur officielle valide
    // tant que la BIS ne l'a pas rattrapée.
    if (prev && prev.rate_source && prev.rate_source !== 'bis' && prev.rate_source !== 'manual'
        && prev.last_change_date && !bisCovers(bis, prev.last_change_date) && !same(prev.rate, bis.rate)) {
      return { status: 'kept', row: {
        rate: Number(prev.rate), rate_upper: prev.rate_upper === null ? null : Number(prev.rate_upper),
        rate_as_of: prev.rate_as_of, rate_source: prev.rate_source, rate_source_url: prev.rate_source_url || base.rate_source_url,
        last_change_date: prev.last_change_date, last_change_bps: prev.last_change_bps,
      } };
    }
    // Confirmation seule (BoJ) momentanément indisponible : date de décision et
    // lien officiels déjà affichés conservés tant qu'ils collent au changement BIS.
    if (prev && prev.rate_source === 'bis' && /^https:\/\/www\.boj\.or\.jp\//.test(prev.rate_source_url || '')
        && same(prev.rate, bis.rate) && prev.last_change_date && bis.lastChangeDate
        && prev.last_change_date <= bis.lastChangeDate && dayDiff(bis.lastChangeDate, prev.last_change_date) <= BIS_TRUST_DAYS) {
      return { status: 'kept', row: { ...base, last_change_date: prev.last_change_date, rate_source_url: prev.rate_source_url } };
    }
    return { status: 'bis', row: base };
  }
  if (same(off.rate, bis.rate)) {
    // Même niveau : la BIS reste la source ; le lien pointe vers le communiqué qui le confirme
    const confirms = !bis.lastChangeDate || off.date >= bis.lastChangeDate;
    return { status: 'bis', row: { ...base, rate_source_url: confirms ? off.url : base.rate_source_url } };
  }
  if (bisCovers(bis, off.date)) {
    // La BIS est plus récente (ou a publié 10 jours après sans ce changement)
    const conflict = !(bis.lastChangeDate && bis.lastChangeDate >= off.date);
    return { status: conflict ? 'conflict' : 'bis', row: base,
      note: conflict ? `source officielle ${off.rate} % (${off.date}) ≠ BIS ${bis.rate} % : la BIS fait foi` : undefined };
  }
  const bps = Math.round((off.rate - bis.rate) * 100);
  if (bps % 5 !== 0 || Math.abs(bps) > MAX_MOVE_BPS) {
    const r = mergeOfficial(cur, code, bis, null, prev);
    return { status: 'rejected', row: r.row,
      note: `valeur officielle rejetée : ${off.rate} % (variation ${bps} pb vs BIS ${bis.rate} %)` };
  }
  return { status: 'official', row: {
    rate: off.rate, rate_upper: cur === 'USD' ? (off.rate_upper ?? upperFor(cur, off.rate)) : null,
    rate_as_of: off.date, rate_source: off.source, rate_source_url: off.url,
    last_change_date: off.date, last_change_bps: bps,
  } };
}

// Source « confirmation seule » (BoJ) : le niveau reste TOUJOURS celui de la BIS.
//  - changement vu par la BIS (date d'effet) ≤ 10 jours après une décision officielle
//    « Change in the Guideline… » → date de la décision + lien vers le communiqué ;
//  - dernière décision = pause postérieure au dernier changement BIS → lien vers ce
//    communiqué (« confirmé par le communiqué officiel ») ;
//  - dernière décision = changement pas encore publié par la BIS → rien n'est
//    confirmé (statut « pending », lien BIS conservé).
export function confirmOnly(base, bis, off) {
  const row = { ...base };
  const decs = [...(off.decisions || [])].sort((a, b) => (a.date < b.date ? 1 : -1));
  const lc = bis.lastChangeDate;
  const matched = lc ? decs.find((d) => d.change && d.date <= lc && dayDiff(lc, d.date) <= BIS_TRUST_DAYS) : null;
  if (matched) { row.last_change_date = matched.date; row.rate_source_url = matched.url; }
  const last = decs[0];
  if (last && last !== matched && (!lc || last.date > lc)) {
    if (last.change) return { status: 'pending', row: { ...row, rate_source_url: base.rate_source_url } };
    row.rate_source_url = last.url;
  }
  return { status: 'bis', row };
}

// État des sources (affiché dans « Modifier ») : app_settings[SOURCES_KEY]
export const SOURCES_KEY = 'cb_sources_status';

// ── Historique quotidien BIS → cb_rate_history (migration 013) ──────────────
// Étape ISOLÉE, lancée APRÈS l'écriture de central_banks : une erreur ici
// (table absente, écriture refusée) n'empêche jamais la mise à jour du taux
// actuel et ne change pas le statut de la collecte ; elle est seulement notée
// dans l'état des sources (admin). Chaque banque est traitée à part.
//  - remplissage : tout l'historique reçu (8 ans) tant que la BIS renvoie des
//    jours plus anciens que le plus ancien enregistré (1re fois, ou lot raté) ;
//  - ensuite : upsert des 30 derniers jours (suit les corrections de la BIS).
export const HIST_TABLE = 'cb_rate_history';
export const HIST_RECENT_DAYS = 30;
const HIST_CHUNK = 1000;

export async function saveRateHistory(sb, obsByCur, now = new Date()) {
  const recentFrom = isoDay(now.getTime() - HIST_RECENT_DAYS * DAY);
  const fetchedAt = new Date().toISOString();
  const out = {};
  await Promise.all(Object.entries(obsByCur).map(async ([cur, obs]) => {
    try {
      if (!obs || !obs.length) { out[cur] = { state: 'ok', saved: 0 }; return; }
      const q = await sb.from(HIST_TABLE).select('obs_date').eq('currency', cur)
        .order('obs_date', { ascending: true }).limit(1);
      if (q.error) throw new Error(q.error.message);
      const first = q.data && q.data[0] ? String(q.data[0].obs_date).slice(0, 10) : null;
      const backfill = !first || obs[0][0] < first;
      const pick = backfill ? obs : obs.filter((o) => o[0] >= recentFrom);
      const rows = pick.map(([d, v]) => ({ currency: cur, obs_date: d, rate: v, source: 'bis', fetched_at: fetchedAt }));
      // Du plus récent au plus ancien : si un lot échoue, le plus ancien manque
      // encore et le remplissage est relancé à la collecte suivante.
      rows.reverse();
      for (let i = 0; i < rows.length; i += HIST_CHUNK) {
        const { error } = await sb.from(HIST_TABLE).upsert(rows.slice(i, i + HIST_CHUNK), { onConflict: 'currency,obs_date' });
        if (error) throw new Error(error.message);
      }
      out[cur] = { state: 'ok', saved: rows.length, backfill };
    } catch (e) {
      const msg = String((e && e.message) || e);
      out[cur] = { state: 'error', error: /cb_rate_history/.test(msg) && /exist|schema cache|not find/i.test(msg)
        ? 'table cb_rate_history absente : exécuter la migration 013' : msg };
    }
  }));
  return out;
}

export async function runRates({ sb, fetchImpl = fetch, now = new Date() } = {}) {
  const today = isoDay(now);
  const start = isoDay(now.getTime() - 8 * 365 * DAY);

  let hasUrlCol = true;
  let cbq = await sb.from('central_banks').select('currency, manual_override, rate, rate_upper, rate_as_of, rate_source, rate_source_url, last_change_date, last_change_bps');
  if (cbq.error && /rate_source_url/.test(cbq.error.message || '')) {          // migration 005 pas encore passée
    hasUrlCol = false;
    cbq = await sb.from('central_banks').select('currency, manual_override, rate, rate_upper, rate_as_of, rate_source, last_change_date, last_change_bps');
  }
  if (cbq.error) throw new Error('lecture central_banks : ' + cbq.error.message);
  const meetings = active((await readMeetings(sb, today)).rows);   // dates remplacées ignorées

  const prevRows = {}; for (const r of cbq.data || []) prevRows[r.currency] = r;
  const locked = new Set((cbq.data || []).filter(r => r.manual_override).map(r => r.currency));
  const nextMeeting = {};
  for (const m of meetings || []) if (!nextMeeting[m.currency]) nextMeeting[m.currency] = m.meeting_date;

  const rows = [], errors = [], skipped = [], official = [], status = {}, bisObs = {};
  const checkedAt = new Date().toISOString();
  await Promise.all(Object.entries(BANKS).map(async ([cur, b]) => {
    if (locked.has(cur)) { skipped.push(cur); status[cur] = { state: 'manual', checked_at: checkedAt }; return; }
    const st = status[cur] = { state: 'ok', checked_at: checkedAt, official: OFFICIAL[cur] ? 'ok' : 'none' };
    // 1) BIS
    let bis;
    try {
      const csv = await fetchText(fetchImpl, `${BIS_URL}/D.${b.bis}?startPeriod=${start}&detail=dataonly&format=csv`);
      const obs = parseBisCsv(csv);
      bis = summarizeRates(obs);
      if (!bis) throw new Error('aucune observation');
      bisObs[cur] = obs;
    } catch (e) {
      // BIS indisponible : la ligne n'est pas modifiée (dernière valeur valide conservée)
      errors.push(`${cur} BIS : ${e.message}`); st.state = 'error'; st.bis_error = e.message; return;
    }
    // 2) Source officielle (erreur non bloquante)
    let off = null;
    if (OFFICIAL[cur]) {
      try {
        off = await fetchOfficial(cur, fetchImpl, now);
        st.official_date = off.date; st.official_url = off.url;
        if (off.rate !== null && off.rate !== undefined) st.official_rate = off.rate;
        if (off.confirm_only) st.official_mode = 'confirm';
      }
      catch (e) { errors.push(`${cur} ${b.bank} (officiel) : ${e.message}`); st.state = 'error'; st.official = 'error'; st.official_error = e.message; }
    }
    // 3) Fusion + garde-fous
    const m = mergeOfficial(cur, b.bis, bis, off, prevRows[cur]);
    st.applied = m.status; st.rate = m.row.rate; st.source = m.row.rate_source;
    if (m.note) { errors.push(`${cur} : ${m.note}`); st.note = m.note; if (st.state === 'ok') st.state = 'warning'; }
    if (m.status === 'official') official.push(`${cur} ${m.row.last_change_bps > 0 ? '+' : ''}${m.row.last_change_bps} pb (${m.row.rate_source}, ${m.row.last_change_date})`);
    const row = { currency: cur, bank: b.bank, ...m.row, next_meeting: nextMeeting[cur] || null, updated_at: new Date().toISOString() };
    if (row.last_change_date == null) { delete row.last_change_date; delete row.last_change_bps; }
    rows.push(row);
  }));

  if (rows.length) {
    let out = hasUrlCol ? rows : rows.map(({ rate_source_url, ...r }) => r);
    let { error } = await sb.from('central_banks').upsert(out, { onConflict: 'currency' });
    if (error && hasUrlCol && /rate_source_url/.test(error.message || '')) {
      hasUrlCol = false;
      ({ error } = await sb.from('central_banks').upsert(rows.map(({ rate_source_url, ...r }) => r), { onConflict: 'currency' }));
    }
    if (error) throw new Error('écriture central_banks : ' + error.message);
  }
  if (!hasUrlCol) errors.push('colonne rate_source_url absente : exécuter la migration 005');
  // Historique (après central_banks, jamais bloquant)
  let history = {};
  try { history = await saveRateHistory(sb, bisObs, now); }
  catch (e) { for (const cur of Object.keys(bisObs)) history[cur] = { state: 'error', error: String((e && e.message) || e) }; }
  for (const [cur, h] of Object.entries(history)) {
    if (status[cur]) { status[cur].history = h.state; if (h.error) status[cur].history_error = h.error; }
  }
  const { error: es } = await sb.from('app_settings')
    .upsert({ key: SOURCES_KEY, value: status, updated_at: checkedAt }, { onConflict: 'key' });
  if (es) errors.push('écriture état des sources : ' + es.message);
  const historyErrors = Object.entries(history).filter(([, h]) => h.state === 'error').map(([c, h]) => `${c} : ${h.error}`).sort();
  return { updated: rows.map(r => r.currency).sort(), official: official.sort(), skipped, errors,
    history_saved: Object.values(history).reduce((n, h) => n + (h.saved || 0), 0), history_errors: historyErrors };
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
  const meetings = active((await readMeetings(sb, from)).rows);    // dates remplacées ignorées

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
