// Tests « Macro par pays enrichie » : node --test tests/macro-enrichie.test.mjs
//  - nouvelles séries : affichage seulement (DISPLAY_ONLY), score Dynamique macro identique ;
//  - lecteurs : ligne BEA mensuelle, bloc « a/a » d'un tableau Stats NZ ;
//  - collecte : conversion millions → milliards (scale), une source en panne ne bloque pas les autres.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SERIES, DISPLAY_ONLY, ALLOWED_SOURCES, MISSING } from '../api/_lib/macro-catalog.js';
import { runScores } from '../api/_lib/macro-scores.js';
import { runMacro } from '../api/_lib/macro-jobs.js';
import { READERS, beaLine } from '../api/_lib/macro-sources.js';
import { seriesFromColumns } from '../api/_lib/macro-sources-ext.js';

// ─── Faux Supabase (en mémoire, sous-ensemble de PostgREST utilisé ici) ──
function fakeSb(tables) {
  const db = Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.map((r) => ({ ...r }))]));
  let nextId = 1000;
  function q(table) {
    const f = [];
    let orders = [], range = null, op = 'select', payload = null, opts = {};
    const api = {
      select() { return api; },
      not(c, o, v) { f.push((r) => !(o === 'is' && v === null ? r[c] === null || r[c] === undefined : false)); return api; },
      eq(c, v) { f.push((r) => r[c] === v); return api; },
      neq(c, v) { f.push((r) => r[c] !== v); return api; },
      in(c, vs) { f.push((r) => vs.includes(r[c])); return api; },
      gte(c, v) { f.push((r) => r[c] >= v); return api; },
      order(c, o = {}) { orders.push([c, o.ascending !== false]); return api; },
      range(a, b) { range = [a, b]; return api; },
      upsert(rows, o = {}) { op = 'upsert'; payload = [].concat(rows); opts = o; return api; },
      update(v) { op = 'update'; payload = v; return api; },
      maybeSingle() { op = op === 'select' ? 'single' : op; return api; },
      then(res, rej) { return Promise.resolve(run()).then(res, rej); },
    };
    function run() {
      const t = (db[table] ||= []);
      if (op === 'upsert') {
        const keys = String(opts.onConflict || 'id').split(',');
        for (const row of payload) {
          const hit = t.find((r) => keys.every((k) => r[k] === row[k]));
          if (hit) Object.assign(hit, row); else t.push({ id: nextId++, ...row });
        }
        return { data: null, error: null };
      }
      if (op === 'update') { t.filter((r) => f.every((fn) => fn(r))).forEach((r) => Object.assign(r, payload)); return { data: null, error: null }; }
      let rows = t.filter((r) => f.every((fn) => fn(r)));
      for (const [c, asc] of [...orders].reverse()) rows = [...rows].sort((a, b) => (a[c] > b[c] ? 1 : a[c] < b[c] ? -1 : 0) * (asc ? 1 : -1));
      if (op === 'single') return { data: rows[0] || null, error: null };
      if (range) rows = rows.slice(range[0], range[1] + 1);
      return { data: rows.map((r) => ({ ...r })), error: null };
    }
    return api;
  }
  return { from: q, db };
}

// Série mensuelle synthétique sur 6 ans (valeurs déterministes)
function monthly(id, n, base, amp, k) {
  const out = [];
  const end = new Date(Date.UTC(2026, 10, 1));
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - i, 1)).toISOString().slice(0, 10);
    out.push({ series_id: id, period_date: d, value: Math.round((base + amp * Math.sin((n - i) * k)) * 10) / 10,
      released_at: null, first_seen_at: null, fetched_at: '2026-12-01T00:00:00Z' });
  }
  return out;
}
const S = (id, key, cur, cat, extra = {}) => ({ id, series_key: key, currency: cur, category: cat, frequency: 'M', unit: '%',
  transform: 'level', good: cat === 'emploi' ? -1 : 0, higher_is_better: true, active: true, ...extra });

test('catalogue : les 11 nouvelles séries sont « affichage seulement » et valides', () => {
  assert.equal(DISPLAY_ONLY.length, 11);
  for (const k of DISPLAY_ONLY) {
    const s = SERIES.find((x) => x.key === k);
    assert.ok(s, k);
    assert.ok(ALLOWED_SOURCES.includes(s.source), `${k} : source refusée par la base`);
    assert.ok(['inflation', 'emploi', 'croissance', 'sentiment'].includes(s.category), `${k} : catégorie refusée par la base`);
    assert.ok(s.url.startsWith('https://') && s.cite, k);
  }
  // Clés de série uniques (index unique en base)
  assert.equal(new Set(SERIES.map((s) => s.key)).size, SERIES.length);
  // Codes source uniques par source (upsert macro_series)
  const codes = SERIES.map((s) => s.source + '|' + (s.transform === 'level' ? s.code : s.code + '#' + s.transform));
  assert.equal(new Set(codes).size, codes.length);
  assert.ok(MISSING.CAD.croissance && MISSING.EUR.croissance);
});

test('score Dynamique macro : identique avec ou sans les séries « affichage seulement »', async () => {
  const base = [S(1, 'USD.cpi', 'USD', 'inflation'), S(2, 'USD.unemp', 'USD', 'emploi'), S(3, 'GBP.cpi', 'GBP', 'inflation')];
  const extra = [S(4, 'USD.pce_core', 'USD', 'inflation'), S(5, 'USD.ahe', 'USD', 'emploi'), S(6, 'GBP.trade', 'GBP', 'croissance', { unit: 'bn' })];
  const obs = [...monthly(1, 80, 3, 1.2, 0.4), ...monthly(2, 80, 4.2, 0.5, 0.3), ...monthly(3, 80, 2.5, 1, 0.5)];
  const obsX = [...monthly(4, 80, 2.8, 2, 0.9), ...monthly(5, 80, 4, 3, 1.3), ...monthly(6, 80, -5, 4, 0.7)];
  const now = new Date('2026-12-16T12:00:00Z');
  const a = fakeSb({ macro_series: base, macro_observations: obs, macro_scores: [] });
  const b = fakeSb({ macro_series: base.concat(extra), macro_observations: obs.concat(obsX), macro_scores: [] });
  const ra = await runScores({ sb: a, now });
  const rb = await runScores({ sb: b, now });
  assert.ok(ra.rows > 0);
  assert.deepEqual(rb.currencies, ra.currencies);
  const strip = (rows) => rows.map(({ id, ...r }) => r);
  assert.deepEqual(strip(b.db.macro_scores), strip(a.db.macro_scores));
  // Témoin : sans le filtre, la même série extra changerait bien le score
  const c = fakeSb({ macro_series: base.concat([S(7, 'USD.test', 'USD', 'inflation')]), macro_observations: obs.concat(monthly(7, 80, 2.8, 2, 0.9)), macro_scores: [] });
  await runScores({ sb: c, now });
  assert.notDeepEqual(strip(c.db.macro_scores), strip(a.db.macro_scores));
});

test('BEA : lignes mensuelles et trimestrielles', () => {
  assert.deepEqual(beaLine('DPCCRG,2026M10,"131.312"', 2019), { code: 'DPCCRG', date: '2026-10-01', value: 131.312 });
  assert.deepEqual(beaLine('A191RL,2026Q3,"4.3"', 2019), { code: 'A191RL', date: '2026-07-01', value: 4.3 });
  assert.equal(beaLine('DPCCRG,2010M10,"90"', 2019), null);
  assert.equal(beaLine('DPCCRG,2026M13,"1"', 2019), null);
});

test('Stats NZ : bloc « a/a » d’une feuille à plusieurs sous-tableaux (mois en colonne 2)', () => {
  const N = null;
  const rows = [
    ['Table 1'], [N],
    ['Series ref: LCIQ', N, N, 'SG11Z9', N, 'SG51Z9', N],
    ['Index of salary and ordinary time wage rates'], ['Quarter'],
    ['2025', N, 'Sep', 1484, N, 1436, N], [N, N, 'Dec', 1501, N, 1442, N],
    ['Percentage change from previous quarter'], ['Quarter'],
    ['2025', N, 'Sep', 1, N, 0.5, N], [N, N, 'Dec', 1.1, N, 0.4, N],
    ['Percentage change from same quarter of previous year'], ['Quarter'],
    ['2025', N, 'Sep', 3.1, N, 2.2, N], [N, N, 'Dec', 2.5, N, 2, N], ['2026', N, 'Mar', 2.6, N, 2, N],
    ['Series ref: LCIQ', N, N, 'SG12Z9', N, 'SG52Z9', N],
    ['Index of overtime wage rates'], ['Quarter'], ['2025', N, 'Sep', 1615, N, 1491, N],
  ];
  const pts = seriesFromColumns(rows, { code: 'SG51Z9', freq: 'Q', block: /same quarter of previous year/i });
  assert.deepEqual(pts.map((p) => [p.date, p.value]), [['2025-07-01', 2.2], ['2025-10-01', 2], ['2026-01-01', 2]]);
  assert.equal(seriesFromColumns(rows, { code: 'SG51Z9', freq: 'Q', block: /absent/ }), null);
});

test('collecte : millions → milliards, et une source en panne ne bloque pas les autres', async () => {
  const series = SERIES.filter((s) => ['GBP.trade', 'AUD.trade', 'NZD.lci'].includes(s.key));
  const sb = fakeSb({ macro_series: [], macro_observations: [], app_settings: [] });
  const saved = { ons: READERS.ons, abs: READERS.abs, statsnz: READERS.statsnz };
  READERS.ons = async (list) => Object.fromEntries(list.map((s) => [s.key, { points: [{ date: '2026-09-01', value: -5134 }, { date: '2026-10-01', value: -5427 }] }]));
  READERS.abs = async () => { throw new Error('HTTP 503'); };
  READERS.statsnz = async (list) => Object.fromEntries(list.map((s) => [s.key, { points: [{ date: '2026-07-01', value: 2 }], version: 'v1' }]));
  try {
    const r = await runMacro({ sb, series, force: true, now: new Date('2026-12-16T12:00:00Z') });
    const id = (k) => sb.db.macro_series.find((x) => x.series_key === k).id;
    const vals = (k) => sb.db.macro_observations.filter((o) => o.series_id === id(k)).map((o) => o.value);
    assert.deepEqual(vals('GBP.trade'), [-5.134, -5.427]);
    assert.deepEqual(vals('NZD.lci'), [2]);
    assert.deepEqual(vals('AUD.trade'), []);
    assert.match(r.failed['AUD.trade'], /503/);
    const state = sb.db.app_settings.find((x) => x.key === 'macro_sources_state').value;
    assert.ok(state.abs.error && !state.ons.error);
    assert.equal(sb.db.macro_series.find((x) => x.series_key === 'GBP.trade').unit, 'bn');
  } finally { Object.assign(READERS, saved); }
});

test('e-Stat : un poste introuvable n’empêche pas les autres postes du même tableau', async () => {
  const { cpiCodes } = await import('../api/_lib/macro-sources-jp.js');
  const meta = { GET_META_INFO: { METADATA_INF: { TABLE_INF: { UPDATED_DATE: '2026-12-01' }, CLASS_INF: { CLASS_OBJ: [
    { '@id': 'tab', CLASS: [{ '@code': '3', '@name': '前年同月比' }] },
    { '@id': 'area', CLASS: [{ '@code': '00000', '@name': '全国' }] },
    { '@id': 'cat01', CLASS: [{ '@code': '0001', '@name': '0001 総合', '@level': '1' }, { '@code': '0161', '@name': '0161 生鮮食品を除く総合', '@level': '1' }] },
  ] } } } };
  const c = cpiCodes(meta, ['総合', '生鮮食品を除く総合', '生鮮食品及びエネルギーを除く総合']);
  assert.deepEqual(c.cat['総合'], ['0001']);
  assert.ok(c.missing['生鮮食品及びエネルギーを除く総合']);
  assert.throws(() => cpiCodes(meta, ['absent']));
});
