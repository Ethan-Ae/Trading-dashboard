// Tests Node de la saisonnalité BCE : node --test tests/seasonality.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseEcbCsv, parseEurofxrefXml, computeSeasonality, crossRate, monthStats, allPairs, prevMonth, ECB_CURS } from '../api/_lib/seasonality.js';

const HEAD = 'KEY,FREQ,CURRENCY,CURRENCY_DENOM,EXR_TYPE,EXR_SUFFIX,TIME_PERIOD,OBS_VALUE';
function csv(rows) { return [HEAD].concat(rows.map(([cur, t, v]) => `EXR.M.${cur}.EUR.SP00.E,M,${cur},EUR,SP00,E,${t},${v}`)).join('\n'); }

// Jeu synthétique : 2023-12 → 2026-11. USD monte de 1 % chaque mois de mars,
// baisse de 2 % chaque mois de mai ; les autres devises restent fixes.
function synthetic() {
  const rows = [];
  const fixed = { GBP: 0.85, JPY: 160, CHF: 0.95, CAD: 1.5, AUD: 1.6, NZD: 1.8 };
  let usd = 1.10;
  for (let y = 2023; y <= 2026; y++) for (let m = 1; m <= 12; m++) {
    const ym = y + '-' + String(m).padStart(2, '0');
    if (ym < '2023-12' || ym > '2026-11') continue;
    if (m === 3) usd *= 1.01;
    if (m === 5) usd *= 0.98;
    rows.push(['USD', ym, usd.toFixed(6)]);
    for (const [c, v] of Object.entries(fixed)) rows.push([c, ym, v]);
  }
  return rows;
}

test('parseEcbCsv lit les colonnes par leur nom et ignore les lignes invalides', () => {
  const t = csv([['USD', '2026-01', '1.1'], ['XXX', '2026-01', '2'], ['GBP', '2026-01', 'NaN'], ['GBP', 'bad', '1']]);
  const p = parseEcbCsv(t);
  assert.deepEqual(p, { USD: { '2026-01': 1.1 } });
  assert.deepEqual(parseEcbCsv(''), {});
  assert.deepEqual(parseEcbCsv('<html>erreur</html>'), {});
});

test('paires : 28, sens de marché, majeures en tête', () => {
  const p = allPairs();
  assert.equal(p.length, 28);
  assert.equal(new Set(p).size, 28);
  assert.equal(p[0], 'EUR/USD');
  assert.ok(p.includes('USD/JPY') && p.includes('GBP/JPY') && p.includes('EUR/CHF') && p.includes('AUD/NZD'));
  assert.ok(!p.includes('JPY/USD'));
});

test('crossRate : GBP/USD = (EUR→USD)/(EUR→GBP), EUR = 1', () => {
  const r = { USD: { k: 1.2 }, GBP: { k: 0.8 } };
  assert.ok(Math.abs(crossRate(r, 'GBP', 'USD', 'k') - 1.5) < 1e-12);
  assert.equal(crossRate(r, 'EUR', 'USD', 'k'), 1.2);
  assert.equal(crossRate(r, 'USD', 'GBP', 'k'), 0.8 / 1.2);
  assert.equal(crossRate(r, 'USD', 'JPY', 'k'), null);
  assert.equal(prevMonth('2026-01'), '2025-12');
});

test('monthStats : moyenne, médiane, % en hausse, meilleure / pire année', () => {
  const s = monthStats([{ y: 2020, v: 1 }, { y: 2021, v: -2 }, { y: 2022, v: 4 }, { y: 2023, v: 0 }]);
  assert.equal(s.n, 4); assert.equal(s.avg, 0.75); assert.equal(s.med, 0.5);
  assert.equal(s.up, 2); assert.equal(s.upPct, 50);
  assert.deepEqual(s.best, { y: 2022, v: 4 }); assert.deepEqual(s.worst, { y: 2021, v: -2 });
  assert.equal(monthStats([]).avg, null);
});

test('computeSeasonality : années terminées seulement, année en cours à part, mois en cours provisoire', () => {
  const monthly = parseEcbCsv(csv(synthetic()));
  const daily = {}; for (const c of ECB_CURS) daily[c] = { '2026-12-15': monthly[c]['2026-11'] };
  daily.USD['2026-12-15'] = monthly.USD['2026-11'] * 1.005;   // +0,5 % en décembre à ce jour
  const r = computeSeasonality(monthly, daily, '2026-12-16');
  assert.equal(r.lastMonth, '2026-11'); assert.equal(r.liveMonth, '2026-12'); assert.equal(r.liveDate, '2026-12-15');
  assert.deepEqual(r.windows.all, [2023, 2025]);
  const eu = r.pairs['EUR/USD'];
  // Mars : +1 % en 2024 et 2025 (2026 exclu des stats)
  assert.equal(eu.stats.all[2].n, 2); assert.equal(eu.stats.all[2].avg, 1); assert.equal(eu.stats.all[2].upPct, 100);
  assert.equal(eu.stats.all[4].avg, -2); assert.equal(eu.stats.all[4].upPct, 0);
  // Janvier 2024 a un mois précédent (2023-12) ; 2023 n'a que décembre
  assert.equal(eu.stats.all[0].n, 2); assert.equal(eu.stats.all[11].n, 2);
  // Année en cours : mars +1, mai −2, décembre provisoire +0,5
  assert.equal(eu.current[2], 1); assert.equal(eu.current[4], -2); assert.equal(eu.current[11], 0.5); assert.equal(eu.current[0], 0);
  // Paire inverse : USD/CHF baisse quand EUR/USD monte (EUR/CHF fixe)
  assert.ok(r.pairs['USD/CHF'].stats.all[2].avg < 0);
  assert.equal(r.pairs['EUR/GBP'].stats.all[2].avg, 0);
});

test('computeSeasonality : sans cours du jour (BCE jour en panne) → pas de mois provisoire', () => {
  const monthly = parseEcbCsv(csv(synthetic()));
  const r = computeSeasonality(monthly, {}, '2026-12-16');
  assert.equal(r.liveMonth, null);
  assert.equal(r.pairs['EUR/USD'].current[11], null);
});

test('computeSeasonality : fichier vide → erreur claire', () => {
  assert.throws(() => computeSeasonality({}, {}, '2026-12-16'), /Aucun cours/);
});

test('parseEurofxrefXml lit le cours du jour des 7 devises', () => {
  const x = "<Cube><Cube time='2026-12-16'><Cube currency='USD' rate='1.0704'/><Cube currency='CZK' rate='24.5'/><Cube currency='JPY' rate='173.42'/></Cube></Cube>";
  assert.deepEqual(parseEurofxrefXml(x), { USD: { '2026-12-16': 1.0704 }, JPY: { '2026-12-16': 173.42 } });
  assert.deepEqual(parseEurofxrefXml('<html>503</html>'), {});
});
