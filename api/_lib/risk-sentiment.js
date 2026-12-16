// ════════════════════════════════════════════════════════════════
//  « Climat de marché » — indicateur maison risk-on / risk-off
//
//  Données : BCE uniquement (data-api.ecb.europa.eu), réutilisation
//  commerciale gratuite, source citée, chiffres non modifiés :
//  https://www.ecb.europa.eu/stats/ecb_statistics/governance_and_quality_framework/html/usage_policy.en.html
//    - EXR : cours de référence de l'euro (JPY, CHF, AUD, NZD, CAD), ~16 h CET
//    - CISS : indice composite de stress systémique, États-Unis et zone euro (J-1)
//  Valeurs brutes → risk_observations ; score calculé → risk_scores (upsert,
//  jamais de suppression). N'a AUCUN lien avec la « Dynamique macro ».
//
//  Calcul (même règle pour chaque composante) :
//    1. valeur du jour comparée à l'année écoulée (z = écart à la moyenne
//       sur 260 jours ouvrés / écart-type), plafonnée à ±2,5 ;
//    2. note = z / 2,5 × 100 × sens (+1 : hausse = risk-on ; −1 : hausse = risk-off) ;
//    3. score = moyenne pondérée des notes disponibles (poids réparti si une
//       composante manque ; « indisponible » sous 2 composantes).
// ════════════════════════════════════════════════════════════════

export const ECB_API = 'https://data-api.ecb.europa.eu/service/data/';
export const SERIES = {
  'EXR.JPY': 'EXR/D.JPY.EUR.SP00.A',
  'EXR.CHF': 'EXR/D.CHF.EUR.SP00.A',
  'EXR.AUD': 'EXR/D.AUD.EUR.SP00.A',
  'EXR.NZD': 'EXR/D.NZD.EUR.SP00.A',
  'EXR.CAD': 'EXR/D.CAD.EUR.SP00.A',
  'CISS.US': 'CISS/D.US.Z0Z.4F.EC.SS_CIN.IDX',
  'CISS.U2': 'CISS/D.U2.Z0Z.4F.EC.SS_CIN.IDX',
};
export const RISK_FX = ['AUD', 'NZD', 'CAD'];   // devises « à risque »
export const SAFE_FX = ['JPY', 'CHF'];          // valeurs refuges

// Poids et sens des 4 composantes (sens −1 : une hausse est risk-off)
export const COMPONENTS = {
  ciss_us:  { w: 0.30, dir: -1 },
  ciss_ea:  { w: 0.20, dir: -1 },
  fx_trend: { w: 0.30, dir: +1 },
  fx_vol:   { w: 0.20, dir: -1 },
};
export const WINDOW = 260;       // ~1 an de jours ouvrés
export const MIN_HIST = 120;     // historique minimal pour une note
export const ZCAP = 2.5;
export const STALE_DAYS = 7;     // composante ignorée si sa dernière valeur a plus de 7 jours (≈ 5 jours ouvrés)
export const FX_DAYS = 20;       // tendance et volatilité des changes sur 20 jours ouvrés
export const BACKFILL_FROM = '2017-01-01';
const MIN_COMPONENTS = 2;

const round = (x, n = 2) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** n) / 10 ** n);
const dayDiff = (a, b) => (Date.parse(a) - Date.parse(b)) / 86400000;
export function addDays(date, n) {
  const t = new Date(Date.parse(date + 'T00:00:00Z') + n * 86400000);
  return t.toISOString().slice(0, 10);
}

// ── Lecture d'un CSV de l'API BCE → [[date, valeur]] (valeurs vides ignorées)
export function parseEcbCsv(csv) {
  const lines = String(csv || '').trim().split(/\r?\n/);
  const head = (lines.shift() || '').split(',');
  const iP = head.indexOf('TIME_PERIOD'), iV = head.indexOf('OBS_VALUE');
  if (iP < 0 || iV < 0) throw new Error('CSV BCE inattendu');
  return lines.map((l) => l.split(','))
    .map((c) => [c[iP], c[iV] === '' ? NaN : Number(c[iV])])
    .filter((o) => /^\d{4}-\d{2}-\d{2}$/.test(o[0]) && Number.isFinite(o[1]))
    .sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

export async function fetchSeries(fetchImpl, key, startPeriod) {
  const url = `${ECB_API}${SERIES[key]}?startPeriod=${startPeriod}&detail=dataonly&format=csvdata`;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 25000);
  try {
    const r = await fetchImpl(url, { headers: { Accept: 'text/csv', 'User-Agent': 'OneRtrade data collector' }, signal: ctl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return parseEcbCsv(await r.text());
  } finally { clearTimeout(timer); }
}

// ── Composantes brutes (une série datée chacune) ─────────────────
//  obs : { 'EXR.JPY': [[date, v], …], … }
export function rawComponents(obs) {
  const out = {};
  const toMap = (arr) => new Map((arr || []).map(([d, v]) => [d, v]));
  if (obs['CISS.US']?.length) out.ciss_us = obs['CISS.US'].map(([d, v]) => [d, v]);
  if (obs['CISS.U2']?.length) out.ciss_ea = obs['CISS.U2'].map(([d, v]) => [d, v]);

  // Panier : log(valeur des devises à risque) − log(valeur des refuges), en euros.
  // Cours BCE = unités de devise pour 1 € → valeur d'une unité = 1 / cours.
  const fx = [...RISK_FX, ...SAFE_FX].map((c) => toMap(obs['EXR.' + c]));
  if (fx.every((m) => m.size)) {
    const dates = [...fx[0].keys()].filter((d) => fx.every((m) => m.has(d))).sort();
    const idx = dates.map((d) => {
      const lv = (c) => -Math.log(fx[[...RISK_FX, ...SAFE_FX].indexOf(c)].get(d));
      const risk = RISK_FX.reduce((s, c) => s + lv(c), 0) / RISK_FX.length;
      const safe = SAFE_FX.reduce((s, c) => s + lv(c), 0) / SAFE_FX.length;
      return [d, risk - safe];
    });
    const trend = [], vol = [];
    for (let i = FX_DAYS; i < idx.length; i++) {
      trend.push([idx[i][0], (idx[i][1] - idx[i - FX_DAYS][1]) * 100]);           // % sur 20 jours
      const ch = [];
      for (let j = i - FX_DAYS + 1; j <= i; j++) ch.push(idx[j][1] - idx[j - 1][1]);
      const m = ch.reduce((s, x) => s + x, 0) / ch.length;
      const sd = Math.sqrt(ch.reduce((s, x) => s + (x - m) ** 2, 0) / (ch.length - 1));
      vol.push([idx[i][0], sd * Math.sqrt(252) * 100]);                             // % annualisé
    }
    if (trend.length) { out.fx_trend = trend; out.fx_vol = vol; }
  }
  return out;
}

// ── Notes −100…+100 de chaque composante, à chaque date ──────────
export function notes(series, dir) {
  const res = [];
  for (let i = 0; i < series.length; i++) {
    const lo = Math.max(0, i - WINDOW + 1);
    const n = i - lo + 1;
    if (n < MIN_HIST) continue;
    let s = 0, s2 = 0;
    for (let j = lo; j <= i; j++) { s += series[j][1]; s2 += series[j][1] ** 2; }
    const m = s / n, sd = Math.sqrt(Math.max(0, s2 / n - m * m));
    if (!(sd > 0)) continue;
    const z = Math.max(-ZCAP, Math.min(ZCAP, (series[i][1] - m) / sd));
    res.push([series[i][0], { v: series[i][1], z, s: (z / ZCAP) * 100 * dir }]);
  }
  return res;
}

// ── Score par date (dates = union des dates des composantes) ─────
//  Retourne [{ score_date, score, details }] trié par date.
export function computeScores(obs) {
  const raw = rawComponents(obs);
  const per = {};
  for (const [k, cfg] of Object.entries(COMPONENTS)) per[k] = raw[k] ? notes(raw[k], cfg.dir) : [];
  const dates = [...new Set(Object.values(per).flatMap((a) => a.map((x) => x[0])))].sort();
  const ptr = Object.fromEntries(Object.keys(COMPONENTS).map((k) => [k, -1]));
  const out = [];
  for (const d of dates) {
    const c = {}, miss = [];
    let sw = 0, acc = 0;
    for (const [k, cfg] of Object.entries(COMPONENTS)) {
      const a = per[k];
      while (ptr[k] + 1 < a.length && a[ptr[k] + 1][0] <= d) ptr[k]++;
      const cur = ptr[k] >= 0 ? a[ptr[k]] : null;
      if (!cur || dayDiff(d, cur[0]) > STALE_DAYS) { miss.push(k); continue; }
      const x = cur[1];
      c[k] = { v: round(x.v, 4), z: round(x.z, 2), s: round(x.s, 1), d: cur[0] };
      sw += cfg.w; acc += cfg.w * x.s;
    }
    if (Object.keys(c).length < MIN_COMPONENTS) continue;
    for (const k of Object.keys(c)) c[k].w = round(COMPONENTS[k].w / sw, 3);
    out.push({ score_date: d, score: round(acc / sw, 1), details: { c, miss } });
  }
  return out;
}

// ── Collecte + calcul (appelé par /api/cron/risk) ────────────────
const PAGE = 1000;
async function readAll(q) {
  const out = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await q().range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    out.push(...(data || []));
    if (!data || data.length < PAGE) return out;
  }
}

export async function runRisk({ sb, fetchImpl = fetch, full = false }) {
  const errors = [];
  let written = 0;

  // 1. Dernière date connue par série → on ne relit que les 30 derniers jours (révisions comprises)
  const { data: lastRows, error: le } = await sb.from('risk_observations')
    .select('series_key, obs_date').order('obs_date', { ascending: false }).limit(200);
  if (le) throw new Error(le.message);
  const lastBy = {};
  for (const r of lastRows || []) if (!lastBy[r.series_key]) lastBy[r.series_key] = r.obs_date;

  // 2. Chaque série indépendamment : une source en panne ne bloque pas les autres
  await Promise.all(Object.keys(SERIES).map(async (key) => {
    try {
      const start = (!full && lastBy[key]) ? addDays(lastBy[key], -30) : BACKFILL_FROM;
      const obs = await fetchSeries(fetchImpl, key, start);
      if (!obs.length) throw new Error('aucune observation');
      const now = new Date().toISOString();
      const rows = obs.map(([d, v]) => ({ series_key: key, obs_date: d, value: v, fetched_at: now }));
      for (let i = 0; i < rows.length; i += 500) {
        const { error } = await sb.from('risk_observations').upsert(rows.slice(i, i + 500), { onConflict: 'series_key,obs_date' });
        if (error) throw new Error(error.message);
      }
      written += rows.length;
    } catch (e) {
      errors.push(`${key} : ${e.message}`);
    }
  }));

  // 3. Recalcul à partir de tout ce qui est en base (même si la collecte a échoué)
  const all = await readAll(() => sb.from('risk_observations')
    .select('series_key, obs_date, value').order('series_key', { ascending: true }).order('obs_date', { ascending: true }));
  const obs = {};
  for (const r of all) (obs[r.series_key] ||= []).push([r.obs_date, Number(r.value)]);
  const scores = computeScores(obs);

  // Écriture : tout l'historique au premier calcul (ou ?full=1), sinon les 60 derniers jours
  const { count } = await sb.from('risk_scores').select('score_date', { count: 'exact', head: true });
  const since = (full || !count) ? '0000' : addDays(new Date().toISOString().slice(0, 10), -60);
  const now = new Date().toISOString();
  const rows = scores.filter((s) => s.score_date >= since).map((s) => ({ ...s, computed_at: now }));
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await sb.from('risk_scores').upsert(rows.slice(i, i + 500), { onConflict: 'score_date' });
    if (error) throw new Error(error.message);
  }
  const last = scores[scores.length - 1] || null;
  return { observations: written, scores: rows.length, last: last && { date: last.score_date, score: last.score, miss: last.details.miss }, errors };
}
