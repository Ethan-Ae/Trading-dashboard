// ════════════════════════════════════════════════════════════════
//  Collecte COT (CFTC, API publique Socrata publicreporting.cftc.gov)
//   - Legacy futures only (6dca-aqww) : non-commerciaux long / short
//   - TFF futures only    (gpe5-46if) : leveraged funds + asset managers
//  Relit 6 ans à chaque passage (2 requêtes) → historique complet dès le
//  1er lancement, révisions CFTC reprises. Écrit UNIQUEMENT dans
//  cot_reports (upsert sur report_date + currency). Aucune suppression.
// ════════════════════════════════════════════════════════════════

export const COT_CONTRACTS = {
  EUR: '099741',   // Euro FX — CME
  GBP: '096742',   // British Pound — CME
  JPY: '097741',   // Japanese Yen — CME
  CHF: '092741',   // Swiss Franc — CME
  CAD: '090741',   // Canadian Dollar — CME
  AUD: '232741',   // Australian Dollar — CME
  NZD: '112741',   // NZ Dollar — CME
  USD: '098662',   // USD Index — ICE Futures U.S.
};
const CUR_OF = Object.fromEntries(Object.entries(COT_CONTRACTS).map(([c, k]) => [k, c]));

const BASE = 'https://publicreporting.cftc.gov/resource';
export const DS_LEGACY = '6dca-aqww';
export const DS_TFF    = 'gpe5-46if';
const YEARS = 6;   // 3 ans affichés + 3 ans pour que l'indice COT 3 ans soit complet partout

const int = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : null; };
const diff = (a, b) => (a === null || b === null) ? null : a - b;

export function cotUrl(dataset, fields, sinceIso) {
  const codes = Object.values(COT_CONTRACTS).map((c) => `'${c}'`).join(',');
  const p = new URLSearchParams({
    $select: ['report_date_as_yyyy_mm_dd', 'cftc_contract_market_code', ...fields].join(','),
    $where: `cftc_contract_market_code in(${codes}) AND report_date_as_yyyy_mm_dd >= '${sinceIso}T00:00:00'`,
    $order: 'report_date_as_yyyy_mm_dd ASC',
    $limit: '50000',
  });
  return `${BASE}/${dataset}.json?${p}`;
}

async function fetchJson(fetchImpl, url, timeoutMs = 25000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetchImpl(url, { signal: ctrl.signal, headers: { Accept: 'application/json', 'User-Agent': 'rates-dashboard/1.0' } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = await r.json();
    if (!Array.isArray(j)) throw new Error('réponse CFTC inattendue');
    return j;
  } finally { clearTimeout(t); }
}

const dayOf = (s) => String(s || '').slice(0, 10);

export function parseLegacy(list) {
  const out = [];
  for (const x of list) {
    const currency = CUR_OF[x.cftc_contract_market_code];
    const report_date = dayOf(x.report_date_as_yyyy_mm_dd);
    if (!currency || !/^\d{4}-\d{2}-\d{2}$/.test(report_date)) continue;
    const L = int(x.noncomm_positions_long_all), S = int(x.noncomm_positions_short_all);
    if (L === null || S === null) continue;
    out.push({
      report_date, currency,
      noncomm_long: L, noncomm_short: S, net: L - S,
      change_week: diff(int(x.change_in_noncomm_long_all), int(x.change_in_noncomm_short_all)),
      open_interest: int(x.open_interest_all),
    });
  }
  return out;
}

export function parseTff(list, fetchedAt) {
  const out = [];
  for (const x of list) {
    const currency = CUR_OF[x.cftc_contract_market_code];
    const report_date = dayOf(x.report_date_as_yyyy_mm_dd);
    if (!currency || !/^\d{4}-\d{2}-\d{2}$/.test(report_date)) continue;
    const lL = int(x.lev_money_positions_long), lS = int(x.lev_money_positions_short);
    const aL = int(x.asset_mgr_positions_long), aS = int(x.asset_mgr_positions_short);
    if (lL === null && aL === null) continue;
    out.push({
      report_date, currency, contract_code: x.cftc_contract_market_code,
      lev_long: lL, lev_short: lS, lev_net: diff(lL, lS),
      lev_change_week: diff(int(x.change_in_lev_money_long), int(x.change_in_lev_money_short)),
      am_long: aL, am_short: aS, am_net: diff(aL, aS),
      am_change_week: diff(int(x.change_in_asset_mgr_long), int(x.change_in_asset_mgr_short)),
      fetched_at: fetchedAt,
    });
  }
  return out;
}

async function upsertChunks(sb, rows) {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await sb.from('cot_reports').upsert(rows.slice(i, i + 500), { onConflict: 'report_date,currency' });
    if (error) throw new Error(error.message);
  }
}

// → { legacy: n, tff: n, latest: 'AAAA-MM-JJ', errors: [] }
export async function runCot({ sb, fetchImpl = fetch, now = new Date() }) {
  const since = new Date(now.getTime());
  since.setUTCFullYear(since.getUTCFullYear() - YEARS);
  since.setUTCDate(since.getUTCDate() - 7);
  const sinceIso = since.toISOString().slice(0, 10);
  const fetchedAt = now.toISOString();
  const errors = [];
  const result = { legacy: 0, tff: 0, latest: null, errors };

  // Les deux rapports sont traités séparément : si l'un échoue, l'autre est
  // quand même écrit, et rien de ce qui est en base n'est effacé.
  try {
    const raw = await fetchJson(fetchImpl, cotUrl(DS_LEGACY,
      ['noncomm_positions_long_all', 'noncomm_positions_short_all', 'change_in_noncomm_long_all', 'change_in_noncomm_short_all', 'open_interest_all'], sinceIso));
    const rows = parseLegacy(raw);
    if (!rows.length) throw new Error('aucune ligne reçue');
    await upsertChunks(sb, rows);
    result.legacy = rows.length;
    result.latest = rows.reduce((m, r) => (r.report_date > m ? r.report_date : m), '');
  } catch (e) { errors.push(`Legacy : ${e.message}`); }

  try {
    const raw = await fetchJson(fetchImpl, cotUrl(DS_TFF,
      ['lev_money_positions_long', 'lev_money_positions_short', 'change_in_lev_money_long', 'change_in_lev_money_short',
       'asset_mgr_positions_long', 'asset_mgr_positions_short', 'change_in_asset_mgr_long', 'change_in_asset_mgr_short'], sinceIso));
    const rows = parseTff(raw, fetchedAt);
    if (!rows.length) throw new Error('aucune ligne reçue');
    await upsertChunks(sb, rows);
    result.tff = rows.length;
    const l = rows.reduce((m, r) => (r.report_date > m ? r.report_date : m), '');
    if (!result.latest || l > result.latest) result.latest = l;
  } catch (e) {
    errors.push(`TFF : ${e.message}` + (/column/i.test(e.message) ? ' (migration 006 exécutée ?)' : ''));
  }
  return result;
}
