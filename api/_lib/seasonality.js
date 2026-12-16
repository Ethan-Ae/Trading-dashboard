// ════════════════════════════════════════════════════════════════
//  Saisonnalité des paires FX — taux de change de référence de la BCE
//
//  Source : ECB Data Portal, API SDMX, série EXR (domaine public de la BCE,
//  réutilisation libre y compris commerciale : citer la BCE, signaler que
//  les données sont gratuites sur ecb.europa.eu et que les chiffres affichés
//  sont des calculs — voir www.ecb.europa.eu/services/disclaimer).
//   - M.<cur>.EUR.SP00.E : cours de FIN DE MOIS (depuis janvier 1999)
//   - eurofxref-daily.xml : dernier cours de référence du jour (mois en cours),
//     fichier statique officiel de la BCE, bien plus rapide que l'API SDMX
//  Les paires croisées se déduisent : BASE/QUOTE = (EUR→QUOTE) / (EUR→BASE).
//
//  Fonctions pures (aucun accès réseau ni base ici, sauf fetchEcb) :
//  testées par tests/seasonality.test.mjs.
// ════════════════════════════════════════════════════════════════

export const ECB_CURS = ['USD', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD'];
// Ordre de cotation de marché : la devise la plus haute est la devise de base
export const PRIORITY = ['EUR', 'GBP', 'AUD', 'NZD', 'USD', 'CAD', 'CHF', 'JPY'];
export const MAJORS = ['EUR/USD', 'GBP/USD', 'USD/JPY', 'USD/CHF', 'USD/CAD', 'AUD/USD', 'NZD/USD'];

const API = 'https://data-api.ecb.europa.eu/service/data/EXR/';
export const ECB_MONTHLY_URL = API + 'M.' + ECB_CURS.join('+') + '.EUR.SP00.E?format=csvdata&detail=dataonly';
export const ECB_DAILY_URL   = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml';

// Les 28 paires entre les 8 devises, cotées dans le sens du marché
export function allPairs() {
  const out = [];
  for (let i = 0; i < PRIORITY.length; i++)
    for (let j = i + 1; j < PRIORITY.length; j++) out.push(PRIORITY[i] + '/' + PRIORITY[j]);
  // majeures d'abord, puis le reste dans l'ordre
  return MAJORS.concat(out.filter((p) => !MAJORS.includes(p)));
}

// CSV SDMX « csvdata » → { USD: { '1999-01': 1.16, ... }, ... }
// Colonnes repérées par leur nom (CURRENCY, TIME_PERIOD, OBS_VALUE).
export function parseEcbCsv(text) {
  const out = {};
  const lines = String(text || '').split(/\r?\n/).filter((l) => l.trim() !== '');
  if (lines.length < 2) return out;
  const head = lines[0].split(',').map((s) => s.trim().replace(/^"|"$/g, ''));
  const iCur = head.indexOf('CURRENCY'), iT = head.indexOf('TIME_PERIOD'), iV = head.indexOf('OBS_VALUE');
  if (iCur < 0 || iT < 0 || iV < 0) return out;
  for (let k = 1; k < lines.length; k++) {
    const c = lines[k].split(',').map((s) => s.trim().replace(/^"|"$/g, ''));
    const cur = c[iCur], t = c[iT], v = Number(c[iV]);
    if (!ECB_CURS.includes(cur) || !/^\d{4}-\d{2}(-\d{2})?$/.test(t || '') || !(v > 0) || !Number.isFinite(v)) continue;
    (out[cur] ||= {})[t] = v;
  }
  return out;
}

// eurofxref-daily.xml → { USD: { '2026-12-16': 1.0704 }, ... } (même forme que parseEcbCsv)
export function parseEurofxrefXml(text) {
  const out = {};
  const t = /<Cube\s+time=['"](\d{4}-\d{2}-\d{2})['"]/.exec(String(text || ''));
  if (!t) return out;
  const re = /<Cube\s+currency=['"]([A-Z]{3})['"]\s+rate=['"]([0-9.]+)['"]/g;
  let m;
  while ((m = re.exec(text))) {
    const v = Number(m[2]);
    if (ECB_CURS.includes(m[1]) && v > 0 && Number.isFinite(v)) (out[m[1]] ||= {})[t[1]] = v;
  }
  return out;
}

export function prevMonth(ym) {
  let [y, m] = ym.split('-').map(Number);
  m -= 1; if (m === 0) { m = 12; y -= 1; }
  return y + '-' + String(m).padStart(2, '0');
}

// Cours BASE/QUOTE à partir des cours « devise par euro » (EUR = 1)
export function crossRate(rates, base, quote, key) {
  const x = (cur) => (cur === 'EUR' ? 1 : (rates[cur] ? rates[cur][key] : undefined));
  const b = x(base), q = x(quote);
  return (b > 0 && q > 0) ? q / b : null;
}

function median(a) {
  const s = a.slice().sort((x, y) => x - y), n = s.length;
  if (!n) return null;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
}
const r2 = (v) => (v === null || v === undefined) ? null : Math.round(v * 100) / 100;   // % à 2 décimales

// Statistiques d'un mois (variations en %) sur une liste [{ y, v }]
export function monthStats(list) {
  const n = list.length;
  if (!n) return { n: 0, avg: null, med: null, up: 0, upPct: null, best: null, worst: null };
  const vals = list.map((x) => x.v);
  let best = list[0], worst = list[0];
  for (const x of list) { if (x.v > best.v) best = x; if (x.v < worst.v) worst = x; }
  const up = list.filter((x) => x.v > 0).length;
  return {
    n,
    avg: r2(vals.reduce((s, v) => s + v, 0) / n),
    med: r2(median(vals)),
    up,
    upPct: Math.round((up / n) * 100),
    best: { y: best.y, v: r2(best.v) },
    worst: { y: worst.y, v: r2(worst.v) },
  };
}

// Calcule la saisonnalité de toutes les paires.
//   monthly : parseEcbCsv(fin de mois) ; daily : parseEcbCsv(dernier cours du jour) ou {}
//   today   : 'AAAA-MM-JJ' (date du calcul)
// Les statistiques n'utilisent que les années civiles TERMINÉES (année < année
// en cours) ; l'année en cours est donnée à part (current), le mois en cours
// étant provisoire (dernier cours du jour connu).
export function computeSeasonality(monthly, daily, today) {
  const year = Number(String(today).slice(0, 4));
  // Mois disponibles pour TOUTES les devises
  let months = null;
  for (const cur of ECB_CURS) {
    const keys = Object.keys(monthly[cur] || {});
    months = months === null ? new Set(keys) : new Set(keys.filter((k) => months.has(k)));
  }
  months = [...(months || [])].sort();
  if (!months.length) throw new Error('Aucun cours mensuel BCE exploitable');
  const lastMonth = months[months.length - 1];

  // Dernier cours du jour commun aux 7 devises → mois en cours (provisoire)
  let liveDate = null;
  for (const cur of ECB_CURS) {
    const d = Object.keys(daily?.[cur] || {}).sort().pop();
    if (!d) { liveDate = null; break; }
    if (liveDate === null) liveDate = d;
    else if (d !== liveDate) { liveDate = null; break; }
  }
  const liveMonth = liveDate && liveDate.slice(0, 7) > lastMonth ? liveDate.slice(0, 7) : null;
  const liveRates = {};
  if (liveMonth) for (const cur of ECB_CURS) liveRates[cur] = { [liveMonth]: daily[cur][liveDate] };

  const firstYear = Number(months[0].slice(0, 4));
  const lastFullYear = year - 1;
  const windows = { all: firstYear, y10: lastFullYear - 9 };

  const pairs = {};
  for (const pair of allPairs()) {
    const [base, quote] = pair.split('/');
    const rets = {};   // 'AAAA-MM' → variation %
    for (const ym of months) {
      const pm = prevMonth(ym);
      const a = crossRate(monthly, base, quote, pm), b = crossRate(monthly, base, quote, ym);
      if (a && b) rets[ym] = (b / a - 1) * 100;
    }
    let live = null;
    if (liveMonth) {
      const a = crossRate(monthly, base, quote, prevMonth(liveMonth));
      const b = crossRate(liveRates, base, quote, liveMonth);
      if (a && b) live = { month: liveMonth, v: (b / a - 1) * 100 };
    }

    const stats = {};
    for (const [w, from] of Object.entries(windows)) {
      stats[w] = [];
      for (let m = 1; m <= 12; m++) {
        const list = [];
        for (let y = from; y <= lastFullYear; y++) {
          const k = y + '-' + String(m).padStart(2, '0');
          if (rets[k] !== undefined) list.push({ y, v: rets[k] });
        }
        stats[w].push(monthStats(list));
      }
    }

    const cur = [];
    for (let m = 1; m <= 12; m++) {
      const k = year + '-' + String(m).padStart(2, '0');
      if (rets[k] !== undefined) cur.push(r2(rets[k]));
      else if (live && live.month === k) cur.push(r2(live.v));
      else cur.push(null);
    }
    pairs[pair] = {
      stats,
      current: cur,
      last: crossRate(liveMonth ? liveRates : monthly, base, quote, liveMonth || lastMonth),
    };
  }

  return {
    source: 'ECB',
    year,
    firstMonth: months[0],
    lastMonth,                        // dernier mois clôturé (cours de fin de mois)
    liveDate: liveMonth ? liveDate : null,   // dernier cours du jour utilisé pour le mois en cours
    liveMonth,
    windows: { all: [windows.all, lastFullYear], y10: [windows.y10, lastFullYear] },
    pairs,
    order: allPairs(),
    majors: MAJORS,
  };
}

// Récupère un fichier BCE (délai max en ms)
export async function fetchEcb(url, timeoutMs = 20000, fetchImpl = fetch) {
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error('BCE HTTP ' + res.status);
  return res.text();
}
