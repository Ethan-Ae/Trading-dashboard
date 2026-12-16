// ════════════════════════════════════════════════════════════════
//  Collecte « Macro par pays »
//   1. Déclare / met à jour les séries du catalogue dans macro_series
//      (upsert sur source + source_code ; jamais de suppression).
//   2. Lit chaque source officielle (macro-sources.js).
//   3. Calcule la valeur affichée (a/a, t/t, écart…) et n'écrit dans
//      macro_observations QUE les points nouveaux ou révisés (upsert).
//  Si une source ne répond pas : rien n'est écrit pour elle, la page garde
//  les dernières données ; l'erreur remonte dans data_fetch_log.
//  Catalogue : source hors liste autorisée ou devise refusée par la base →
//  erreur pour ces séries seulement (non collectées ce passage, données
//  conservées) ; les autres devises passent normalement.
// ════════════════════════════════════════════════════════════════
import { SERIES, RETIRED, ALLOWED_SOURCES, sourceCode } from './macro-catalog.js';
import { READERS, startYear } from './macro-sources.js';

const KEEP_YEARS = 6;           // historique conservé à l'affichage (+ l'année en cours)
const PAGE = 1000;              // taille de page PostgREST
const SOURCE_TIMEOUT_MS = 150000; // une source bloquée ne doit pas bloquer les autres (fonction : 300 s max)

function withTimeout(promise, ms, msg) {
  let t;
  return Promise.race([promise, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(msg)), ms); })])
    .finally(() => clearTimeout(t));
}

// ─── Calcul de la valeur affichée ────────────────────────────────────────
function addMonths(date, n) {
  const [y, m] = date.split('-').map(Number);
  const t = (y * 12 + (m - 1)) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}-01`;
}
const round = (v, d = 3) => (v === null || !Number.isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d);

export function transformPoints(points, transform, freq) {
  const step = freq === 'Q' ? 3 : 1;
  const byDate = new Map(points.map((p) => [p.date, p]));
  const lag = { yoy: 12, qoq: step, diff: step, diff3: 3 * step }[transform] || 0;
  const out = [];
  for (const p of points) {
    let v = p.value;
    if (transform !== 'level') {
      const prev = byDate.get(addMonths(p.date, -lag));
      if (!prev || prev.value === null) continue;
      v = (transform === 'yoy' || transform === 'qoq')
        ? (prev.value === 0 ? null : (p.value / prev.value - 1) * 100)
        : p.value - prev.value;
    }
    v = round(v);
    if (v !== null) out.push({ date: p.date, value: v, released_at: p.released_at || null });
  }
  return out;
}

// ─── 1. Séries du catalogue → macro_series ───────────────────────────────
export const CATALOG_STATE = '_catalogue';   // entrée de macro_sources_state pour les erreurs de catalogue

async function syncSeries(sb, series = SERIES) {
  const rejected = {};   // series_key → message (série ni enregistrée ni collectée ce passage)
  const ok = [];
  for (const s of series) {
    if (!ALLOWED_SOURCES.includes(s.source)) {
      rejected[s.key] = `source « ${s.source} » non autorisée par macro_series_source_check (migration 008)`;
    } else ok.push(s);
  }
  const rows = ok.map((s) => ({
    currency: s.currency, category: s.category, name: s.fr, name_en: s.en,
    source: s.source, source_code: sourceCode(s), frequency: s.freq,
    higher_is_better: s.good !== -1, good: s.good, unit: s.unit, transform: s.transform,
    source_url: s.url, citation: s.cite, sort_order: series.indexOf(s), active: true, series_key: s.key,
  }));
  // Clé stable = series_key (index unique de la migration 008) : un changement
  // de code source met la ligne à jour au lieu d'en créer une seconde.
  // Un envoi par devise : une ligne refusée ne bloque que sa devise.
  const byCur = {};
  for (const r of rows) (byCur[r.currency] ||= []).push(r);
  for (const [cur, list] of Object.entries(byCur)) {
    const { error } = await sb.from('macro_series').upsert(list, { onConflict: 'series_key' });
    if (error) list.forEach((r) => { rejected[r.series_key] = `macro_series (${cur}) refusée par la base : ${error.message}`; });
  }
  // Séries retirées : seulement le drapeau « active » (observations conservées)
  if (RETIRED.length) {
    const { error: eR } = await sb.from('macro_series').update({ active: false }).in('series_key', RETIRED).neq('active', false);
    if (eR) throw new Error('macro_series (séries retirées) : ' + eR.message);
  }
  const { data, error: e2 } = await sb.from('macro_series').select('id, series_key, source_version').not('series_key', 'is', null);
  if (e2) throw new Error('macro_series (lecture) : ' + e2.message);
  return { meta: Object.fromEntries((data || []).map((r) => [r.series_key, r])), rejected };
}

async function existingObs(sb, seriesId) {
  const out = new Map();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await sb.from('macro_observations').select('period_date, value')
      .eq('series_id', seriesId).order('period_date', { ascending: true }).range(from, from + PAGE - 1);
    if (error) throw new Error('macro_observations (lecture) : ' + error.message);
    for (const r of data || []) out.set(r.period_date, r.value === null ? null : Number(r.value));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

// BLS sans clé : 25 requêtes / jour → seulement autour des publications
// (08:30 heure de New York = 12:30 / 13:30 UTC) et une fois la nuit.
function blsAllowed(now, force) {
  if (force || process.env.BLS_API_KEY) return true;
  const h = now.getUTCHours();
  return h === 2 || h === 12 || h === 13 || h === 14;
}

// ─── Collecte complète ───────────────────────────────────────────────────
export async function runMacro({ sb, only = null, force = false, now = new Date(), ...opts }) {
  const result = { series: 0, written: 0, unchanged: 0, skipped: [], errors: [], latest: {}, failed: {} };
  const { meta, rejected } = await syncSeries(sb, opts.series || SERIES);
  result.catalog = {};
  const list = (opts.series || SERIES).filter((s) => !only || only.includes(s.currency) || only.includes(s.key))
    .filter((s) => {
      if (!rejected[s.key]) return true;
      result.errors.push(`${s.key} : ${rejected[s.key]}`); result.failed[s.key] = rejected[s.key]; result.catalog[s.key] = rejected[s.key];
      return false;
    });
  const minDate = `${startYear(KEEP_YEARS)}-01-01`;
  const nowIso = now.toISOString();

  // Contexte pour les sources « fichier » (ne retélécharger que si la version a changé)
  const ctx = { versions: {}, hasData: {}, oldest: {}, now };
  for (const s of list) {
    const m = meta[s.key];
    ctx.versions[s.key] = m ? m.source_version : null;
  }

  // Regroupement par source (une requête groupée quand l'API le permet)
  const bySource = {};
  for (const s of list) {
    if (s.source === 'bls' && !blsAllowed(now, force)) { result.skipped.push(`${s.key} (BLS : hors créneau sans clé)`); continue; }
    (bySource[s.source] ||= []).push(s);
  }

  // Séries déjà en base (pour les sources « fichier » et l'écriture différentielle)
  const existing = {};
  await Promise.all(list.map(async (s) => {
    const m = meta[s.key];
    if (!m) return;
    existing[s.key] = await existingObs(sb, m.id);
    ctx.hasData[s.key] = existing[s.key].size > 0;
    ctx.oldest[s.key] = existing[s.key].size ? [...existing[s.key].keys()].reduce((a, b) => (b < a ? b : a)) : null;   // plus ancienne date connue
  }));

  await Promise.all(Object.entries(bySource).map(async ([src, group]) => {
    let raw;
    try { raw = await withTimeout(READERS[src](group, ctx), SOURCE_TIMEOUT_MS, `${src} : délai dépassé`); }
    catch (e) { group.forEach((s) => { result.errors.push(`${s.key} : ${e.message}`); result.failed[s.key] = e.message; }); return; }

    for (const s of group) {
      const r = raw[s.key] || { error: 'pas de réponse' };
      const m = meta[s.key];
      if (r.skipped) { result.skipped.push(`${s.key} (${r.skipped})`); continue; }
      if (r.error) { result.errors.push(`${s.key} : ${r.error}`); result.failed[s.key] = r.error; continue; }
      if (r.unchanged) { result.unchanged++; continue; }
      if (!m) { result.errors.push(`${s.key} : série absente de macro_series`); continue; }
      result.series++;

      // scale : unité publiée → unité affichée (ex. millions → milliards)
      const rawPts = s.scale ? r.points.map((p) => ({ ...p, value: p.value === null ? null : p.value * s.scale })) : r.points;
      const pts = transformPoints(rawPts, s.transform, s.freq).filter((p) => p.date >= minDate);
      if (!pts.length) { result.errors.push(`${s.key} : aucune valeur calculable`); result.failed[s.key] = 'aucune valeur calculable'; continue; }
      const last = pts[pts.length - 1];
      // Date de publication « globale » (ex. ONS, Eurostat) : seulement pour le dernier point
      if (!last.released_at && r.released_at) last.released_at = r.released_at;
      result.latest[s.key] = last.date;

      const old = existing[s.key] || new Map();
      const initial = old.size === 0;
      const firstOld = initial ? '' : [...old.keys()].reduce((a, b) => (b < a ? b : a));
      const inserts = [], updates = [];
      for (const p of pts) {
        if (!old.has(p.date)) {
          inserts.push({ series_id: m.id, period_date: p.date, value: p.value, fetched_at: nowIso,
            // Historique ajouté après coup (plus ancien que l'existant) : pas une nouvelle publication
            released_at: p.released_at, first_seen_at: (initial || p.date < firstOld) ? null : nowIso });
        } else if (old.get(p.date) === null || Math.abs(old.get(p.date) - p.value) > 1e-9) {
          // Révision officielle : nouvelle valeur, la date de 1re publication est conservée
          updates.push({ series_id: m.id, period_date: p.date, value: p.value, fetched_at: nowIso });
        }
      }
      for (const batch of [inserts, updates]) {
        for (let i = 0; i < batch.length; i += 500) {
          const { error } = await sb.from('macro_observations')
            .upsert(batch.slice(i, i + 500), { onConflict: 'series_id,period_date', defaultToNull: false });
          if (error) { result.errors.push(`${s.key} : écriture — ${error.message}`); result.failed[s.key] = 'écriture — ' + error.message; break; }
          result.written += Math.min(500, batch.length - i);
        }
      }
      if (r.version && r.version !== m.source_version) {
        await sb.from('macro_series').update({ source_version: r.version }).eq('id', m.id);
      }
    }
  }));
  await saveSourceState(sb, list, result, bySource, nowIso).catch((e) => console.error('[macro] état des sources', e));
  return result;
}

// ─── État par source (alerte admin si une source casse) ─────────────────
//  app_settings['macro_sources_state'] = { [source]: { error, series[], since, ok_at } }
//  « since » = début de la panne (conservé tant qu'elle dure) ; une source
//  dont toutes les séries lues répondent repasse à l'état normal. Les séries
//  reportées (budget, créneau, clé absente) ne changent rien.
export const SOURCES_STATE_KEY = 'macro_sources_state';
async function saveSourceState(sb, list, result, bySource, nowIso) {
  const { data } = await sb.from('app_settings').select('value').eq('key', SOURCES_STATE_KEY).maybeSingle();
  const state = (data && data.value) || {};
  for (const [src, group] of Object.entries(bySource)) {
    const failed = group.filter((s) => result.failed[s.key]);
    const read = group.filter((s) => !result.skipped.some((x) => x.startsWith(s.key + ' ')));
    const prev = state[src] || {};
    if (failed.length) {
      state[src] = { error: String(result.failed[failed[0].key]).slice(0, 300), series: failed.map((s) => s.key),
        since: prev.error ? prev.since : nowIso, ok_at: prev.ok_at || null };
    } else if (read.length) {
      state[src] = { error: null, series: [], since: null, ok_at: nowIso };
    }
  }
  // Erreurs de catalogue : entrée dédiée, effacée dès un passage sans erreur
  const cat = Object.keys(result.catalog || {});
  const prevCat = state[CATALOG_STATE] || {};
  state[CATALOG_STATE] = cat.length
    ? { error: String(result.catalog[cat[0]]).slice(0, 300), series: cat, since: prevCat.error ? prevCat.since : nowIso, ok_at: prevCat.ok_at || null }
    : { error: null, series: [], since: null, ok_at: nowIso };
  await sb.from('app_settings').upsert({ key: SOURCES_STATE_KEY, value: state, updated_at: nowIso }, { onConflict: 'key' });
}
