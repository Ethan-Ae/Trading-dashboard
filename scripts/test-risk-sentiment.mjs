// Tests du « Climat de marché » (api/_lib/risk-sentiment.js)
//   node scripts/test-risk-sentiment.mjs          → tests hors ligne (données synthétiques, faux Supabase)
//   node scripts/test-risk-sentiment.mjs --live   → + historique réel BCE (mars 2020, août 2024, avril 2025)
import assert from 'node:assert/strict';
import { parseEcbCsv, computeScores, runRisk, SERIES, addDays, fetchSeries } from '../api/_lib/risk-sentiment.js';

let n = 0;
const ok = (name) => { n++; console.log('✓', name); };

// ── Données synthétiques : 600 jours ouvrés ─────────────────────
function bdays(count, from = '2020-01-01') {
  const out = []; let d = from;
  while (out.length < count) { const w = new Date(d + 'T00:00:00Z').getUTCDay(); if (w && w < 6) out.push(d); d = addDays(d, 1); }
  return out;
}
const DATES = bdays(600);
function synth({ shockFrom = 560, riskOff = true } = {}) {
  const obs = {}; let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
  const fx = { JPY: 120, CHF: 1.05, AUD: 1.6, NZD: 1.7, CAD: 1.5 };
  for (const c of Object.keys(fx)) obs['EXR.' + c] = [];
  obs['CISS.US'] = []; obs['CISS.U2'] = [];
  DATES.forEach((d, i) => {
    const shock = i >= shockFrom ? (riskOff ? 1 : -1) : 0;
    // choc risk-off : JPY/CHF s'apprécient (moins d'unités pour 1 €), AUD/NZD/CAD baissent (plus d'unités)
    for (const c of ['JPY', 'CHF']) { fx[c] *= 1 + rnd() * 0.004 - shock * 0.004; obs['EXR.' + c].push([d, fx[c]]); }
    for (const c of ['AUD', 'NZD', 'CAD']) { fx[c] *= 1 + rnd() * 0.004 + shock * 0.004 * (1 + rnd()); obs['EXR.' + c].push([d, fx[c]]); }
    obs['CISS.US'].push([d, 0.05 + rnd() * 0.01 + shock * 0.3]);
    obs['CISS.U2'].push([d, 0.06 + rnd() * 0.01 + shock * 0.3]);
  });
  return obs;
}

// 1. CSV BCE : valeurs vides ignorées, tri par date
{
  const csv = 'KEY,FREQ,REF_AREA,CURRENCY,PROVIDER_FM,INSTRUMENT_FM,PROVIDER_FM_ID,DATA_TYPE_FM,TIME_PERIOD,OBS_VALUE\n' +
    'CISS.D.US,D,US,Z0Z,4F,EC,SS_CIN,IDX,2026-12-16,\nCISS.D.US,D,US,Z0Z,4F,EC,SS_CIN,IDX,2026-12-15,0.0197\nCISS.D.US,D,US,Z0Z,4F,EC,SS_CIN,IDX,2026-12-14,0.02\n';
  assert.deepEqual(parseEcbCsv(csv), [['2026-12-14', 0.02], ['2026-12-15', 0.0197]]);
  assert.throws(() => parseEcbCsv('<html>erreur</html>'));
  ok('lecture du CSV BCE (valeur vide ignorée, format inattendu rejeté)');
}

// 2. Choc risk-off → score fortement négatif ; choc risk-on → positif ; échelle ±100
{
  const off = computeScores(synth({ riskOff: true })).at(-1);
  const on = computeScores(synth({ riskOff: false })).at(-1);
  assert.ok(off.score <= -60, 'risk-off attendu, obtenu ' + off.score);
  assert.ok(on.score >= 40, 'risk-on attendu, obtenu ' + on.score);
  for (const s of computeScores(synth())) assert.ok(s.score >= -100 && s.score <= 100);
  const w = Object.values(off.details.c).reduce((a, x) => a + x.w, 0);
  assert.ok(Math.abs(w - 1) < 0.01);
  ok(`sens et échelle (risk-off ${off.score}, risk-on ${on.score}, poids = 100 %)`);
}

// 3. Composante en panne : poids réparti, score toujours calculé
{
  const obs = synth(); delete obs['CISS.US'];
  const last = computeScores(obs).at(-1);
  assert.deepEqual(last.details.miss, ['ciss_us']);
  assert.ok(last.score < -50);
  const w = Object.values(last.details.c).reduce((a, x) => a + x.w, 0);
  assert.ok(Math.abs(w - 1) < 0.01);
  ok('CISS US absent → 3 composantes, poids réparti');
}

// 4. Une seule devise manquante = les 2 composantes de change absentes ; CISS seuls suffisent (2 composantes)
{
  const obs = synth(); delete obs['EXR.NZD'];
  const last = computeScores(obs).at(-1);
  assert.deepEqual(last.details.miss.sort(), ['fx_trend', 'fx_vol']);
  assert.equal(Object.keys(last.details.c).length, 2);
  ok('changes absents → score sur les 2 indices de stress');
}

// 5. Moins de 2 composantes → pas de score (indisponible)
{
  const obs = synth(); for (const k of Object.keys(obs)) if (k !== 'CISS.US') delete obs[k];
  assert.equal(computeScores(obs).length, 0);
  ok('une seule composante → aucun score (indisponible)');
}

// 6. Composante figée depuis plus de 7 jours → ignorée
{
  const obs = synth(); obs['CISS.U2'] = obs['CISS.U2'].slice(0, -10);
  const last = computeScores(obs).at(-1);
  assert.ok(last.details.miss.includes('ciss_ea'));
  ok('valeur trop ancienne (> 7 jours) → composante ignorée');
}

// 7. runRisk : une série BCE en panne ne bloque ni les autres ni le calcul ; upsert uniquement
{
  const data = synth();
  const store = { risk_observations: [], risk_scores: [] };
  const calls = [];
  const fakeSb = {
    from(table) {
      const q = {
        _t: table,
        select() { return q; }, order() { return q; }, limit() { return Promise.resolve({ data: [], error: null }); },
        range(a, b) { return Promise.resolve({ data: store[table].slice(a, b + 1), error: null }); },
        upsert(rows, opt) { calls.push([table, 'upsert', opt.onConflict]);
          for (const r of rows) {
            const keyF = table === 'risk_scores' ? (x) => x.score_date : (x) => x.series_key + x.obs_date;
            const i = store[table].findIndex((x) => keyF(x) === keyF(r));
            if (i >= 0) store[table][i] = r; else store[table].push(r);
          }
          return Promise.resolve({ error: null }); },
        delete() { throw new Error('delete interdit'); },
      };
      q.select = (cols, opts) => (opts && opts.head ? Promise.resolve({ count: store[table].length, error: null }) : q);
      return q;
    },
  };
  const fakeFetch = async (url) => {
    const key = Object.keys(SERIES).find((k) => url.includes(SERIES[k]));
    if (key === 'EXR.CHF') return { ok: false, status: 503, text: async () => '' };
    const csv = 'TIME_PERIOD,OBS_VALUE\n' + data[key].map(([d, v]) => `${d},${v}`).join('\n');
    return { ok: true, status: 200, text: async () => csv };
  };
  const r = await runRisk({ sb: fakeSb, fetchImpl: fakeFetch });
  assert.equal(r.errors.length, 1); assert.match(r.errors[0], /EXR\.CHF/);
  assert.ok(r.observations > 0 && r.scores > 0 && r.last);
  assert.ok(r.last.miss.includes('fx_trend'));
  assert.ok(calls.every((c) => c[1] === 'upsert'));
  const before = store.risk_observations.length;
  await runRisk({ sb: fakeSb, fetchImpl: fakeFetch });                       // relance : aucun doublon
  assert.equal(store.risk_observations.length, before);
  ok(`collecte : CHF en panne → ${r.observations} valeurs écrites, score calculé quand même, upsert seulement, sans doublon`);
}

// 8. Historique réel BCE (optionnel, réseau)
if (process.argv.includes('--live')) {
  const obs = {};
  for (const k of Object.keys(SERIES)) obs[k] = await fetchSeries(fetch, k, '2017-01-01');
  const sc = computeScores(obs);
  const at = (d) => sc.filter((s) => s.score_date <= d).at(-1);
  for (const [d, max] of [['2020-03-18', -60], ['2024-08-05', -60], ['2025-04-08', -50], ['2018-12-24', -50]]) {
    const s = at(d); assert.ok(s.score <= max, `${d} : ${s.score}`);
    console.log(`  ${d} → ${s.score}`);
  }
  const last = sc.at(-1);
  console.log(`  dernier : ${last.score_date} → ${last.score}`, JSON.stringify(last.details));
  ok('historique BCE réel : épisodes de stress connus nettement risk-off');
}

console.log(`\n${n} tests OK`);
