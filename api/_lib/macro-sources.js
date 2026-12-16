// ════════════════════════════════════════════════════════════════
//  Lecteurs des sources officielles « Macro par pays »
//  Chaque lecteur reçoit les séries d'une même source et renvoie, pour
//  chacune, la série BRUTE : { points: [{ date: 'YYYY-MM-01', value,
//  released_at? }], released_at?, version?, unchanged? } ou { error }.
//  Lecture seule : aucun accès à la base ici.
// ════════════════════════════════════════════════════════════════

import { EXT_READERS } from './macro-sources-ext.js';
import { JP_READERS } from './macro-sources-jp.js';

import { http, num, periodDate, startYear, sortPts, MONTHS, pad, torontoIso } from './macro-util.js';
export { http, num, periodDate, startYear, sortPts } from './macro-util.js';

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

// ─── BEA (fichiers NIPA trimestriel et mensuel, sans clé ; téléchargés seulement s'ils ont changé) ─
//  Un fichier par fréquence : une panne du fichier mensuel ne touche que les séries mensuelles.
const BEA_FILES = { Q: 'https://apps.bea.gov/national/Release/TXT/NipaDataQ.txt', M: 'https://apps.bea.gov/national/Release/TXT/NipaDataM.txt' };
export function beaLine(line, y0) {
  const m = /^([^,]+),(\d{4})(?:Q([1-4])|M(0[1-9]|1[0-2])),"?([^"]*)"?/.exec(line);
  if (!m || +m[2] < y0) return null;
  return { code: m[1], date: m[3] ? periodDate(`${m[2]}-Q${m[3]}`) : `${m[2]}-${m[4]}-01`, value: num(m[5]) };
}
async function beaFile(file, list, ctx) {
  const head = await http(file, { method: 'HEAD', as: 'response' });
  const version = head.headers.get('last-modified') || head.headers.get('etag') || null;
  const out = {};
  const fresh = list.filter((s) => !(version && ctx.versions[s.key] === version && ctx.hasData[s.key]));
  for (const s of list) if (!fresh.includes(s)) out[s.key] = { unchanged: true, version };
  if (!fresh.length) return out;
  const r = await http(file, { as: 'response', timeoutMs: 60000 });
  const want = new Map(fresh.map((s) => [s.code, []]));
  const y0 = startYear(7);
  const dec = new TextDecoder();
  let rest = '';
  const take = (line) => {
    const i = line.indexOf(',');
    if (i < 0 || !want.has(line.slice(0, i))) return;
    const p = beaLine(line, y0);
    if (p) want.get(p.code).push({ date: p.date, value: p.value });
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
async function bea(list, ctx) {
  const out = {};
  const byFreq = {};
  for (const s of list) (byFreq[s.freq === 'M' ? 'M' : 'Q'] ||= []).push(s);
  await Promise.all(Object.entries(byFreq).map(async ([f, group]) => {
    try { Object.assign(out, await beaFile(BEA_FILES[f], group, ctx)); }
    catch (e) { group.forEach((s) => { out[s.key] = { error: 'BEA : ' + e.message }; }); }
  }));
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

export const READERS = { bls, fed, bea, census, eurostat, ons, statcan, abs, ...EXT_READERS, ...JP_READERS };
