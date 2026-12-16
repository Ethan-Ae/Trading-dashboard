// ════════════════════════════════════════════════════════════════
//  « Dynamique macro » — scores par devise (−100 … +100)
//  Lecture : macro_series + macro_observations (valeurs affichées de
//  « Macro par pays » : a/a, t/t, niveaux…). Écriture : macro_scores, par
//  upsert (currency, score_date), jamais de suppression. Table CALCULÉE :
//  recalculée entièrement après chaque collecte macro.
//
//  Méthode, pour chaque série (sur SES propres publications : une série
//  trimestrielle n'avance que lorsqu'un nouveau trimestre est publié, elle
//  n'est jamais rééchantillonnée en mensuel) :
//   1. variation = dernière valeur − moyenne des 3 valeurs précédentes ;
//      séries bruitées (variations d'emplois mensuelles) : lissées d'abord
//      en moyenne sur 3 mois ;
//   2. z = variation / écart-type des variations des 3 dernières années
//      (autour de leur MOYENNE : on mesure les changements de rythme), avec
//      un PLANCHER de 1,5 × la précision de publication (0,1 → 0,15 : un
//      cran d'arrondi n'est pas un signal), borné à [−3, +3] ;
//   3. signe inversé si « plus haut = moins bien » (chômage : good = −1) ;
//   4. série EXCLUE si moins de MIN_VARS variations dans la fenêtre de 3 ans
//      (24 mensuelles / 8 trimestrielles) ou si elle n'est plus publiée ;
//  puis moyenne des z par catégorie — une série ne peut pas peser plus que
//  toutes les autres réunies (50 %), sans descendre sous la moitié de son
//  poids normal — et moyenne pondérée des catégories (WEIGHTS) ramenée de
//  −100 à +100 (z = ±3 ↔ ±100). Une catégorie sans série voit son poids
//  réparti au prorata sur les autres (details.miss).
//  Couverture : toute série active du catalogue compte comme « prévue », même
//  sans aucune donnée (exclue, raison 'nodata'). Le z moyen d'une catégorie
//  est multiplié par sa couverture (séries utilisables / séries prévues).
//  Une catégorie prévue mais vide compte pour 0 en gardant son poids
//  (details.empty) ; seul le poids d'une catégorie SANS série au catalogue
//  est réparti sur les autres (details.miss).
//  Confiance faible (details.conf) : moins de 2 catégories utilisables, une
//  série exclue faute d'historique ou sans données, ou une catégorie qui
//  repose sur une seule série dont l'historique sur 3 ans n'est pas complet.
//
//  Historique quotidien sur 3 ans, « en temps réel » : un jour J ne voit que
//  les valeurs publiées au plus tard ce jour-là (released_at, sinon
//  first_seen_at, sinon estimation : fin de période + délai habituel).
//  Limite : on ne connaît que la dernière version des chiffres (révisions
//  incluses), pas les versions publiées à l'époque.
// ════════════════════════════════════════════════════════════════

// Pondérations des catégories (somme = 1) — modifiable ici
export const WEIGHTS = { inflation: 0.30, emploi: 0.30, croissance: 0.25, sentiment: 0.15 };
export const CATEGORIES = Object.keys(WEIGHTS);
import { SPLICES, DISPLAY_ONLY } from './macro-catalog.js';

export const SCORE_CURRENCIES = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD'];

const HISTORY_YEARS = 3;       // historique des scores quotidiens
const SD_WINDOW_MONTHS = 36;   // écart-type des variations sur 3 ans
const PREV_N = 3;              // moyenne des 3 valeurs précédentes
const Z_CAP = 3;               // borne du z-score
const MIN_VARS = { M: 24, Q: 8 };   // nb minimal de variations (fenêtre de 3 ans) ; sinon série exclue
const FULL_VARS = { M: 36, Q: 12 }; // historique complet sur 3 ans (badge « une seule série »)
const SD_FLOOR_STEPS = 1.5;         // plancher d'écart-type = 1,5 × précision de publication
const MAX_SHARE = 0.5;              // part maximale d'une série dans sa catégorie (si ≥ 2 séries)
const SMOOTH_N = 3;                 // lissage des séries bruitées (moyenne sur 3 publications)
// Séries bruitées : variations mensuelles d'un nombre d'emplois (USD, CAD, AUD…)
const isNoisy = (s, freq) => freq === 'M' && s.unit === 'k' && s.transform === 'diff';
// Une série sans nouvelle valeur depuis trop longtemps sort du calcul (série arrêtée)
const STALE_MONTHS = { M: 4, Q: 8 };
// Délai de publication estimé quand la date réelle est inconnue (reprise d'historique)
const LAG_DAYS = { M: 15, Q: 45 };  // après la FIN de la période
const PAGE = 1000;

const DAY = 86400000;
const utc = (d) => Date.parse(d + 'T00:00:00Z');
const iso = (t) => new Date(t).toISOString().slice(0, 10);
const r2 = (v) => (v === null || !Number.isFinite(v) ? null : Math.round(v * 100) / 100);
const r1 = (v) => (v === null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10);
const r3 = (v) => (v === null || !Number.isFinite(v) ? null : Math.round(v * 1000) / 1000);
function addMonths(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  const t = y * 12 + (m - 1) + n;
  const yy = Math.floor(t / 12), mm = (t % 12) + 1;
  const last = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
  return `${yy}-${String(mm).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}
const freqOf = (s) => (String(s.frequency || 'M').toUpperCase().startsWith('Q') ? 'Q' : 'M');

// Date (ms) à laquelle une valeur était connue du marché
function availableAt(o, freq) {
  if (o.released_at) return Date.parse(o.released_at);
  if (o.first_seen_at) return Date.parse(o.first_seen_at);
  const end = utc(addMonths(o.period_date, freq === 'Q' ? 3 : 1));   // lendemain de la fin de période
  const est = end + LAG_DAYS[freq] * DAY;
  const fetched = o.fetched_at ? Date.parse(o.fetched_at) : Infinity;
  return Math.min(est, fetched);   // déjà en base au moment de la collecte
}

// Précision de publication : plus petit cran (1, 0,1, 0,01, 0,001) qui rend toutes les valeurs entières
function stepOf(vals) {
  for (let d = 0; d <= 3; d++) {
    const f = 10 ** d;
    if (vals.every((v) => Math.abs(v * f - Math.round(v * f)) < 1e-6)) return 1 / f;
  }
  return 0.001;
}

// ─── État d'une série à chacune de ses publications ──────────────────────
//  Renvoie [{ t, period, z|null, reason, nvar, sd, last, mean3 }] où t =
//  moment où la valeur (et toutes les précédentes) étaient connues ;
//  z = null (reason 'short') tant que l'historique est insuffisant.
export function seriesEvents(obs, freq, invert, opts = {}) {
  const raw = obs.filter((o) => o.value !== null && Number.isFinite(Number(o.value)))
    .map((o) => ({ period: o.period_date, v: Number(o.value), a: availableAt(o, freq) }))
    .sort((a, b) => a.period.localeCompare(b.period));
  // Lissage (séries bruitées) : moyenne des SMOOTH_N dernières publications
  const pts = opts.smooth
    ? raw.slice(SMOOTH_N - 1).map((p, j) => ({ ...p, v: raw.slice(j, j + SMOOTH_N).reduce((s, x) => s + x.v, 0) / SMOOTH_N }))
    : raw;
  const vars = [];   // { period, d }
  const out = [];
  let known = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    known = Math.max(known, pts[i].a);   // la valeur i n'est utilisable qu'avec toutes les précédentes
    if (i < PREV_N) { out.push({ t: known, period: pts[i].period, z: null, reason: 'short', nvar: 0 }); continue; }
    const mean = (pts[i - 1].v + pts[i - 2].v + pts[i - 3].v) / PREV_N;
    const d = pts[i].v - mean;
    vars.push({ period: pts[i].period, d });
    const from = addMonths(pts[i].period, -SD_WINDOW_MONTHS);
    const win = vars.filter((x) => x.period > from).map((x) => x.d);
    const base = { t: known, period: pts[i].period, nvar: win.length, last: pts[i].v, mean3: mean };
    if (win.length < MIN_VARS[freq]) { out.push({ ...base, z: null, reason: 'short' }); continue; }
    // Écart-type des variations autour de leur moyenne, avec plancher lié à la précision publiée
    const mu = win.reduce((s, x) => s + x, 0) / win.length;
    const sdRaw = Math.sqrt(win.reduce((s, x) => s + (x - mu) ** 2, 0) / (win.length - 1));
    const rawWin = raw.filter((p) => p.period > from && p.period <= pts[i].period).map((p) => p.v);
    const sd = Math.max(sdRaw, SD_FLOOR_STEPS * stepOf(rawWin) / (opts.smooth ? SMOOTH_N : 1));
    let z = sd > 1e-12 ? d / sd : 0;
    z = Math.max(-Z_CAP, Math.min(Z_CAP, z)) * (invert ? -1 : 1);
    out.push({ ...base, z, reason: null, sd, variation: d });
  }
  return out;
}

// Poids des séries dans une catégorie : égaux, puis une série ne peut pas peser
// plus que toutes les autres réunies (≤ 50 %), sans descendre sous la moitié de
// son poids normal ; renormalisés (somme = 1).
export function seriesWeights(zs) {
  const n = zs.length;
  const w = zs.map(() => 1 / n);
  if (n >= 2) {
    const a = zs.map((z, i) => w[i] * Math.abs(z));
    const tot = a.reduce((s, x) => s + x, 0);
    const i = a.indexOf(Math.max(...a));
    if (tot > 0 && a[i] > MAX_SHARE * tot) {
      const others = tot - a[i];
      w[i] = Math.max(others / Math.abs(zs[i]), w[i] / 2);
      const sw = w.reduce((s, x) => s + x, 0);
      for (let k = 0; k < n; k++) w[k] /= sw;
    }
  }
  return w;
}

// ─── Score d'une devise un jour donné, à partir des z disponibles ─────────
//  catOfKey : catégorie de CHAQUE série prévue (utilisable ou non) ; zByKey : séries utilisables.
export function combine(zByKey, catOfKey, info = {}) {
  const byCat = {}, expected = {};
  for (const [k, c] of Object.entries(catOfKey)) expected[c] = (expected[c] || 0) + 1;
  for (const [k, z] of Object.entries(zByKey)) (byCat[catOfKey[k]] ||= []).push([k, z]);
  const cats = {}, miss = [], empty = [], sw = {}, cov = {};
  for (const c of CATEGORIES) {
    const exp = expected[c] || 0;
    if (!exp) { miss.push(c); continue; }              // aucune série au catalogue : poids réparti
    const l = byCat[c] || [];
    cov[c] = [l.length, exp];
    if (!l.length) { empty.push(c); cats[c] = 0; continue; }   // prévue mais vide : neutre, poids conservé
    const w = seriesWeights(l.map((x) => x[1]));
    cats[c] = l.reduce((s, x, i) => s + w[i] * x[1], 0) * Math.min(1, l.length / exp);
    l.forEach((x, i) => { sw[x[0]] = Math.round(w[i] * 1000) / 1000; });
  }
  const present = CATEGORIES.filter((c) => cats[c] !== undefined);
  const usable = present.filter((c) => !empty.includes(c));
  if (!usable.length) return null;
  const wSum = present.reduce((s, c) => s + WEIGHTS[c], 0);
  const w = {};
  let tot = 0;
  for (const c of present) { w[c] = WEIGHTS[c] / wSum; tot += w[c] * cats[c]; }
  // Confiance
  const why = [];
  const xs = Object.values(info.x || {});
  if (usable.length < 2) why.push('cats');
  if (xs.includes('short')) why.push('short');
  if (xs.includes('nodata')) why.push('nodata');
  // Catégorie à une seule série : signalée seulement si son historique n'est pas complet
  if (usable.some((c) => byCat[c].length === 1 && !(info.full || {})[byCat[c][0][0]])) why.push('single');
  const scale = (z) => (100 * z) / Z_CAP;
  return {
    total: r1(scale(tot)),
    cats: Object.fromEntries(CATEGORIES.map((c) => [c, cats[c] === undefined || empty.includes(c) ? null : r1(scale(cats[c]))])),
    details: {
      z: Object.fromEntries(Object.entries(zByKey).map(([k, z]) => [k, r2(z)])),
      w: Object.fromEntries(Object.entries(w).map(([c, x]) => [c, Math.round(x * 1000) / 1000])),
      sw,                                   // poids de chaque série dans sa catégorie (après plafond)
      cov,                                  // par catégorie : [séries utilisables, séries prévues]
      miss,                                 // catégories sans série au catalogue (poids réparti)
      empty,                                // catégories prévues mais sans série utilisable (comptées 0)
      s: info.s || {},                      // par série : [variations, écart-type, dernière, moy. 3 préc.]
      x: info.x || {},                      // séries exclues : 'short' | 'stale' | 'nodata'
      conf: why.length ? 'low' : 'ok',
      why,
      // séries raccordées ce jour-là : cible → [série d'appoint, décalage de niveau, 1re date de la nouvelle série]
      ...(info.sp && Object.keys(info.sp).length ? { sp: info.sp } : {}),
    },
  };
}

// ─── Lecture ─────────────────────────────────────────────────────────────
async function readAll(q) {
  const out = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await q().range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    out.push(...(data || []));
    if (!data || data.length < PAGE) return out;
  }
}

// Clé canonique pour comparer une ligne calculée à celle en base (jsonb réordonne les clés)
function canon(v) {
  if (v === null || v === undefined) return 'null';
  if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
  if (typeof v === 'object') return '{' + Object.keys(v).sort().map((k) => k + ':' + canon(v[k])).join(',') + '}';
  return typeof v === 'number' ? String(Math.round(v * 1000) / 1000) : JSON.stringify(v);
}
const rowSig = (r) => canon([r.inflation, r.emploi, r.croissance, r.sentiment, r.total, r.details]);
const num = (v) => (v === null || v === undefined ? null : Number(v));

// Raccord : points de l'ancienne série antérieurs à la nouvelle, recalés sur
// le niveau de la nouvelle (écart moyen sur les mois communs), puis la nouvelle
// série. Le z ne dépend que des variations : le recalage évite qu'un écart de
// niveau entre les deux mesures compte comme une hausse au point de jonction.
export function spliceObs(newObs, oldObs) {
  const nv = newObs.filter((o) => o.value !== null && o.value !== undefined);
  const ov = oldObs.filter((o) => o.value !== null && o.value !== undefined);
  if (!nv.length || !ov.length) return null;
  const byDate = new Map(nv.map((o) => [o.period_date, Number(o.value)]));
  const common = ov.filter((o) => byDate.has(o.period_date));
  if (!common.length) return null;
  const shift = common.reduce((s, o) => s + byDate.get(o.period_date) - Number(o.value), 0) / common.length;
  const first = nv[0].period_date;
  const before = ov.filter((o) => o.period_date < first).map((o) => ({ ...o, value: Number(o.value) + shift }));
  if (!before.length) return null;
  return { obs: before.concat(nv), shift, first };
}

// ─── Recalcul complet ────────────────────────────────────────────────────
export async function runScores({ sb, now = new Date() }) {
  const result = { currencies: {}, rows: 0, written: 0, unchanged: 0, missing: [], weights: WEIGHTS };
  const today = iso(now.getTime());
  const start = addMonths(today, -12 * HISTORY_YEARS);
  // Observations nécessaires : 3 ans de scores + 3 ans d'écart-type + 3 valeurs précédentes
  const obsSince = addMonths(start, -(SD_WINDOW_MONTHS + 12));

  let series;
  try {
    series = await readAll(() => sb.from('macro_series')
      .select('id, series_key, currency, category, frequency, unit, transform, good, higher_is_better, active')
      .not('series_key', 'is', null).order('id', { ascending: true }));
  } catch (e) { throw new Error('macro_series (lecture) : ' + e.message); }
  // Séries « affichage seulement » (DISPLAY_ONLY) : ni comptées, ni « prévues » → score inchangé
  series = series.filter((s) => s.active !== false && SCORE_CURRENCIES.includes(s.currency) && WEIGHTS[s.category] !== undefined && !DISPLAY_ONLY.includes(s.series_key));

  const obs = {};
  const ids = series.map((s) => s.id);
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    let rows;
    try {
      rows = await readAll(() => sb.from('macro_observations')
        .select('series_id, period_date, value, released_at, first_seen_at, fetched_at')
        .in('series_id', chunk).gte('period_date', obsSince)
        .order('series_id', { ascending: true }).order('period_date', { ascending: true }));
    } catch (e) { throw new Error('macro_observations (lecture) : ' + e.message); }
    for (const r of rows) (obs[r.series_id] ||= []).push(r);
  }

  // Raccords (ex. AUD.cpi_trim ← ancien indicateur) : la série d'appoint n'est
  // pas comptée seule ; elle prolonge la cible vers le passé.
  const byKey = Object.fromEntries(series.map((s) => [s.series_key, s]));
  const aux = new Set(Object.values(SPLICES));

  // Événements (z à chaque publication) par série
  const perCur = {};
  for (const s of series) {
    if (aux.has(s.series_key)) continue;
    const freq = freqOf(s);
    const invert = s.good === -1 || (s.good === null && s.higher_is_better === false);
    const ev = seriesEvents(obs[s.id] || [], freq, invert, { smooth: isNoisy(s, freq) });
    const entry = { key: s.series_key, cat: s.category, freq, ev };
    const a = byKey[SPLICES[s.series_key]];
    const sp = a ? spliceObs(obs[s.id] || [], obs[a.id] || []) : null;
    if (sp) {
      entry.ev2 = seriesEvents(sp.obs, freq, invert, { smooth: isNoisy(s, freq) });
      entry.sp = [a.series_key, r2(sp.shift), sp.first];
    }
    // Série prévue même sans donnée : comptée dans la couverture (exclue « nodata »)
    (perCur[s.currency] ||= []).push(entry);
  }

  // Scores quotidiens
  const computedAt = now.toISOString();
  const rows = [];
  const t0 = utc(start), t1 = utc(today);
  for (const cur of SCORE_CURRENCIES) {
    const list = perCur[cur] || [];
    if (!list.length) { result.missing.push(cur); continue; }
    const catOf = Object.fromEntries(list.map((x) => [x.key, x.cat]));
    const ptr = list.map(() => -1), ptr2 = list.map(() => -1);
    let n = 0, last = null;
    for (let t = t0; t <= t1; t += DAY) {
      const endOfDay = t + DAY - 1;
      const z = {}, sInfo = {}, xInfo = {}, fullInfo = {}, spInfo = {};
      list.forEach((x, i) => {
        while (ptr[i] + 1 < x.ev.length && x.ev[ptr[i] + 1].t <= endOfDay) ptr[i]++;
        let e = ptr[i] >= 0 ? x.ev[ptr[i]] : null;
        // Raccord tant que la nouvelle série seule n'a pas l'historique minimum
        if (x.ev2) {
          while (ptr2[i] + 1 < x.ev2.length && x.ev2[ptr2[i] + 1].t <= endOfDay) ptr2[i]++;
          if (ptr2[i] >= 0 && !(e && e.nvar >= MIN_VARS[x.freq])) { e = x.ev2[ptr2[i]]; spInfo[x.key] = x.sp; }
        }
        if (!e) { xInfo[x.key] = 'nodata'; return; }
        // Série sans nouvelle valeur depuis trop longtemps : ignorée
        if (addMonths(e.period, STALE_MONTHS[x.freq] + (x.freq === 'Q' ? 3 : 1)) < iso(t)) { xInfo[x.key] = 'stale'; return; }
        sInfo[x.key] = [e.nvar, r3(e.sd ?? null), r3(e.last ?? null), r3(e.mean3 ?? null)];
        if (e.nvar >= FULL_VARS[x.freq]) fullInfo[x.key] = true;
        if (e.z === null) { xInfo[x.key] = e.reason || 'short'; return; }
        z[x.key] = e.z;
      });
      const c = combine(z, catOf, { s: sInfo, x: xInfo, full: fullInfo, sp: spInfo });
      if (!c) continue;
      rows.push({ currency: cur, score_date: iso(t), inflation: c.cats.inflation, emploi: c.cats.emploi,
        croissance: c.cats.croissance, sentiment: c.cats.sentiment, total: c.total, details: c.details, computed_at: computedAt });
      n++; last = c;
    }
    if (!n) result.missing.push(cur);
    result.currencies[cur] = { days: n, total: last ? last.total : null, miss: last ? last.details.miss : null,
      conf: last ? last.details.conf : null, excluded: last ? last.details.x : null };
  }
  result.rows = rows.length;

  // Écriture différentielle : seules les lignes nouvelles ou modifiées
  let existing;
  try {
    existing = await readAll(() => sb.from('macro_scores')
      .select('currency, score_date, inflation, emploi, croissance, sentiment, total, details')
      .gte('score_date', start).order('currency', { ascending: true }).order('score_date', { ascending: true }));
  } catch (e) { throw new Error('macro_scores (lecture) : ' + e.message); }
  const old = new Map(existing.map((r) => [r.currency + '|' + r.score_date, rowSig({
    inflation: num(r.inflation), emploi: num(r.emploi), croissance: num(r.croissance), sentiment: num(r.sentiment),
    total: num(r.total), details: r.details })]));
  const changed = rows.filter((r) => old.get(r.currency + '|' + r.score_date) !== rowSig(r));
  result.unchanged = rows.length - changed.length;
  for (let i = 0; i < changed.length; i += 500) {
    const { error } = await sb.from('macro_scores').upsert(changed.slice(i, i + 500), { onConflict: 'currency,score_date' });
    if (error) throw new Error('macro_scores (écriture) : ' + error.message);
    result.written += Math.min(500, changed.length - i);
  }
  return result;
}
