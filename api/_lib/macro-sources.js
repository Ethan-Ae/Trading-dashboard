// ════════════════════════════════════════════════════════════════
//  Lecteurs des sources officielles « Macro par pays »
//  Chaque lecteur reçoit les séries d'une même source et renvoie, pour
//  chacune, la série BRUTE : { points: [{ date: 'YYYY-MM-01', value,
//  released_at? }], released_at?, version?, unchanged? } ou { error }.
//  Lecture seule : aucun accès à la base ici.
// ════════════════════════════════════════════════════════════════

const UA = 'rates-dashboard/1.0 (macro data; official open-data APIs)';

async function http(url, { method = 'GET', headers = {}, body, timeoutMs = 25000, as = 'json' } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { method, body, signal: ctrl.signal, redirect: 'follow',
      headers: { 'User-Agent': UA, Accept: as === 'json' ? 'application/json' : '*/*', ...headers } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    if (as === 'response') return r;
    if (as === 'text') return await r.text();
    return await r.json();
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('délai dépassé');
    throw e;
  } finally { clearTimeout(t); }
}

const num = (v) => {
  if (v === null || v === undefined) return null;
  const n = Number(String(v).replace(/,/g, '').trim());
  return String(v).trim() === '' || !Number.isFinite(n) ? null : n;
};
const pad = (n) => String(n).padStart(2, '0');
// 'YYYY-MM', 'YYYY-Qn', 'YYYY-MM-DD' → 'YYYY-MM-01'
export function periodDate(p) {
  const s = String(p || '').trim();
  let m = /^(\d{4})-?Q([1-4])$/.exec(s);
  if (m) return `${m[1]}-${pad((+m[2] - 1) * 3 + 1)}-01`;
  m = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(s);
  if (m) return `${m[1]}-${m[2]}-01`;
  return null;
}
const MONTHS = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };

export function startYear(years = 7) { return new Date().getUTCFullYear() - years; }

// Heure locale de Toronto (StatCan « 2026-12-04T08:30 ») → ISO UTC
function torontoIso(local) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(local || '');
  if (!m) return null;
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Toronto', hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(guess));
  const g = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const asLocal = Date.UTC(+g.year, +g.month - 1, +g.day, +g.hour % 24, +g.minute);
  return new Date(guess + (guess - asLocal)).toISOString();
}

const sortPts = (pts) => pts.filter((p) => p.date && p.value !== null).sort((a, b) => a.date.localeCompare(b.date));

// ─── BLS (API v2 avec clé, sinon v1 : 25 requêtes / jour) ────────────────
async function bls(list) {
  const key = process.env.BLS_API_KEY;
  const y0 = startYear(7), y1 = new Date().getUTCFullYear();
  const body = { seriesid: list.map((s) => s.code), startyear: String(y0), endyear: String(y1) };
  if (key) body.registrationkey = key;
  const url = `https://api.bls.gov/publicAPI/${key ? 'v2' : 'v1'}/timeseries/data/`;
  const d = await http(url, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
  if (d.status !== 'REQUEST_SUCCEEDED') throw new Error('BLS : ' + [].concat(d.message || d.status).join(' '));
  const out = {};
  for (const s of list) {
    const ser = (d.Results?.series || []).find((x) => x.seriesID === s.code);
    if (!ser) { out[s.key] = { error: 'série absente de la réponse BLS' }; continue; }
    out[s.key] = { points: sortPts(ser.data.filter((x) => /^M(0[1-9]|1[0-2])$/.test(x.period))
      .map((x) => ({ date: `${x.year}-${x.period.slice(1)}-01`, value: num(x.value) }))) };
  }
  return out;
}

// ─── Fed G.17 (Data Download Program, paquet « IP total ») ──────────────
const FED_PKG = '403cc340ea3a19566b30770b9e4793ab';
async function fed(list) {
  const url = `https://www.federalreserve.gov/datadownload/Output.aspx?rel=G17&series=${FED_PKG}&lastobs=100&from=&to=&filetype=csv&label=include&layout=seriescolumn&type=package`;
  const csv = await http(url, { as: 'text', headers: { 'User-Agent': 'Mozilla/5.0 (compatible; rates-dashboard/1.0)' } });
  const lines = csv.split(/\r\n|\r|\n/);
  const hi = lines.findIndex((l) => /^"?Time Period"?,/.test(l));
  if (hi < 0) throw new Error('Fed : en-tête introuvable');
  const head = lines[hi].split(',').map((x) => x.replace(/"/g, ''));
  const out = {};
  for (const s of list) {
    const col = head.indexOf(s.code);
    if (col < 0) { out[s.key] = { error: `Fed : colonne ${s.code} absente` }; continue; }
    out[s.key] = { points: sortPts(lines.slice(hi + 1).map((l) => l.split(',')).filter((c) => c.length > col)
      .map((c) => ({ date: periodDate(c[0]), value: num(c[col]) }))) };
  }
  return out;
}

// ─── BEA (fichier NIPA trimestriel, sans clé ; téléchargé seulement s'il a changé) ─
const BEA_FILE = 'https://apps.bea.gov/national/Release/TXT/NipaDataQ.txt';
async function bea(list, ctx) {
  const head = await http(BEA_FILE, { method: 'HEAD', as: 'response' });
  const version = head.headers.get('last-modified') || head.headers.get('etag') || null;
  const out = {};
  const fresh = list.filter((s) => !(version && ctx.versions[s.key] === version && ctx.hasData[s.key]));
  for (const s of list) if (!fresh.includes(s)) out[s.key] = { unchanged: true, version };
  if (!fresh.length) return out;
  const r = await http(BEA_FILE, { as: 'response', timeoutMs: 45000 });
  const want = new Map(fresh.map((s) => [s.code, []]));
  const y0 = startYear(7);
  const dec = new TextDecoder();
  let rest = '';
  const take = (line) => {
    const i = line.indexOf(',');
    if (i < 0) return;
    const code = line.slice(0, i);
    const arr = want.get(code);
    if (!arr) return;
    const m = /^[^,]+,(\d{4})Q([1-4]),"?([^"]*)"?/.exec(line);
    if (m && +m[1] >= y0) arr.push({ date: periodDate(`${m[1]}-Q${m[2]}`), value: num(m[3]) });
  };
  for await (const chunk of r.body) {
    rest += dec.decode(chunk, { stream: true });
    const lines = rest.split('\n');
    rest = lines.pop();
    for (const l of lines) take(l);
  }
  if (rest) take(rest);
  for (const s of fresh) {
    const pts = sortPts(want.get(s.code));
    out[s.key] = pts.length ? { points: pts, version } : { error: `BEA : série ${s.code} introuvable` };
  }
  return out;
}

// ─── Census (API EITS — clé gratuite CENSUS_API_KEY requise) ─────────────
async function census(list) {
  const key = process.env.CENSUS_API_KEY;
  const out = {};
  for (const s of list) {
    if (!key) { out[s.key] = { skipped: 'clé CENSUS_API_KEY absente' }; continue; }
    const url = `https://api.census.gov/data/timeseries/eits/marts?get=cell_value,data_type_code,category_code,seasonally_adj` +
      `&category_code=${encodeURIComponent(s.code)}&data_type_code=SM&seasonally_adj=yes&time=from+${startYear(7)}-01&key=${encodeURIComponent(key)}`;
    try {
      const d = await http(url);
      const h = d[0] || [];
      const iv = h.indexOf('cell_value'), it = h.indexOf('time');
      if (iv < 0 || it < 0) throw new Error('réponse Census inattendue');
      out[s.key] = { points: sortPts(d.slice(1).map((row) => ({ date: periodDate(row[it]), value: num(row[iv]) }))) };
    } catch (e) { out[s.key] = { error: 'Census : ' + e.message }; }
  }
  return out;
}

// ─── Eurostat (API JSON-stat, sans clé) ──────────────────────────────────
const ESTAT = 'https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data';
async function eurostat(list) {
  const out = {};
  await Promise.all(list.map(async (s) => {
    try {
      const since = s.freq === 'Q' ? `${startYear(7)}-Q1` : `${startYear(7)}-01`;
      const d = await http(`${ESTAT}/${s.code}&sinceTimePeriod=${since}`);
      if (!d.value || !d.dimension?.time) throw new Error('réponse inattendue');
      const tIdx = d.dimension.time.category.index;
      const nTime = Object.keys(tIdx).length;
      const total = (d.size || []).reduce((a, b) => a * b, 1);
      if (total !== nTime) throw new Error('requête ambiguë (plusieurs séries)');
      const byPos = {};
      for (const [t, i] of Object.entries(tIdx)) byPos[i] = t;
      const pts = sortPts(Object.entries(d.value).map(([i, v]) => ({ date: periodDate(byPos[i]), value: num(v) })));
      if (!pts.length) throw new Error('aucune donnée (code géographique ou série obsolète ?)');
      out[s.key] = { points: pts, released_at: d.updated ? new Date(d.updated).toISOString() : null };
    } catch (e) { out[s.key] = { error: 'Eurostat : ' + e.message }; }
  }));
  return out;
}

// ─── ONS (séries temporelles JSON du site, licence OGL v3) ───────────────
async function onsOne(path, freq) {
  const d = await http(`https://www.ons.gov.uk/${path}/data`);
  const arr = freq === 'Q' ? d.quarters : d.months;
  const pts = sortPts((arr || []).map((x) => {
    let date = null;
    const m = /^(\d{4}) ([A-Z]{3})$/.exec(x.date || '');
    const q = /^(\d{4}) Q([1-4])$/.exec(x.date || '');
    if (m && MONTHS[m[2]]) date = `${m[1]}-${pad(MONTHS[m[2]])}-01`;
    else if (q) date = periodDate(`${q[1]}-Q${q[2]}`);
    return { date, value: num(x.value) };
  }));
  const rel = d.description?.releaseDate ? new Date(d.description.releaseDate).toISOString() : null;
  return { points: pts, released_at: rel };
}
async function ons(list) {
  const out = {};
  await Promise.all(list.map(async (s) => {
    try {
      const all = await Promise.all([s.code, ...(s.alt || [])].map((p) => onsOne(p, s.freq).catch((e) => ({ error: e.message }))));
      const ok = all.filter((r) => !r.error && r.points.length);
      if (!ok.length) throw new Error(all.map((r) => r.error).filter(Boolean).join(' | ') || 'aucune donnée');
      // Publication la plus récente (ex. 1re estimation du PIB vs comptes trimestriels)
      ok.sort((a, b) => String(b.released_at).localeCompare(String(a.released_at)) || b.points.length - a.points.length);
      out[s.key] = ok[0];
    } catch (e) { out[s.key] = { error: 'ONS : ' + e.message }; }
  }));
  return out;
}

// ─── Statistique Canada (WDS, sans clé ; date de diffusion par point) ────
async function statcan(list) {
  const vecs = [...new Set(list.map((s) => s.code))];
  const freqOf = {};
  list.forEach((s) => { freqOf[s.code] = s.freq; });
  const body = vecs.map((v) => ({ vectorId: Number(v), latestN: freqOf[v] === 'Q' ? 32 : 96 }));
  const d = await http('https://www150.statcan.gc.ca/t1/wds/rest/getDataFromVectorsAndLatestNPeriods',
    { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
  const byVec = {};
  for (const r of d || []) if (r.status === 'SUCCESS' && r.object) byVec[String(r.object.vectorId)] = r.object.vectorDataPoint || [];
  const out = {};
  for (const s of list) {
    const pts = byVec[s.code];
    if (!pts) { out[s.key] = { error: `StatCan : vecteur ${s.code} absent` }; continue; }
    out[s.key] = { points: sortPts(pts.map((p) => ({ date: periodDate(p.refPer), value: num(p.value), released_at: torontoIso(p.releaseTime) }))) };
  }
  return out;
}

// ─── ABS (API SDMX, sans clé) ────────────────────────────────────────────
async function absOne(code, freq) {
  const since = freq === 'Q' ? `${startYear(7)}-Q1` : `${startYear(7)}-01`;
  const csv = await http(`https://data.api.abs.gov.au/rest/data/ABS,${code}?startPeriod=${since}`,
    { as: 'text', headers: { Accept: 'application/vnd.sdmx.data+csv' } });
  const lines = csv.split(/\r?\n/).filter(Boolean);
  const head = lines[0].split(',');
  const it = head.indexOf('TIME_PERIOD'), iv = head.indexOf('OBS_VALUE');
  if (it < 0 || iv < 0) throw new Error('réponse ABS inattendue');
  return sortPts(lines.slice(1).map((l) => l.split(',')).map((c) => ({ date: periodDate(c[it]), value: num(c[iv]) })));
}
async function abs(list) {
  const out = {};
  await Promise.all(list.map(async (s) => {
    try {
      const main = await absOne(s.code, s.freq);
      const have = new Set(main.map((p) => p.date));
      let hist = [];
      for (const a of s.alt || []) {
        try { hist = hist.concat((await absOne(a, s.freq)).filter((p) => !have.has(p.date))); } catch (e) { /* historique facultatif */ }
      }
      const pts = sortPts(main.concat(hist));
      if (!pts.length) throw new Error('aucune donnée');
      out[s.key] = { points: pts };
    } catch (e) { out[s.key] = { error: 'ABS : ' + e.message }; }
  }));
  return out;
}

export const READERS = { bls, fed, bea, census, eurostat, ons, statcan, abs };
