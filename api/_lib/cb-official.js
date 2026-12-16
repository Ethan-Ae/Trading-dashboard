// ════════════════════════════════════════════════════════════════
//  Sources OFFICIELLES des décisions de taux (lues le jour même)
//
//   USD  Fed   flux RSS des communiqués monétaires → communiqué FOMC
//   GBP  BoE   flux RSS des actualités (« Bank Rate increased to 4% »)
//   CHF  BNS   flux RSS des communiqués → page « Monetary policy assessment »
//   CAD  BoC   flux RSS des communiqués (« … policy rate … to 2¾% »)
//   NZD  RBNZ  flux RSS des actualités (« OCR increased … to 3% »)
//   EUR  BCE   API de données officielle (taux de la facilité de dépôt)
//   JPY  BoJ   liste officielle des communiqués de l'année (HTML) → date de la
//              décision + lien. CONFIRMATION SEULE : les communiqués sont en PDF
//              (taux illisible proprement) → le niveau reste celui de la BIS.
//   AUD  RBA   site bloqué aux robots (403 Akamai, flux RSS et CSV compris) → BIS.
//
//  Chaque lecteur renvoie la DERNIÈRE décision publiée :
//    { date: 'AAAA-MM-JJ', rate, rate_upper|null, url, source }
//  (pause comprise : le niveau est toujours lu dans le texte officiel).
//  Exception « confirmation seule » (BoJ) : { date, rate: null, confirm_only: true,
//    decisions: [{ date, url, change }] } — jamais de niveau proposé.
// ════════════════════════════════════════════════════════════════

const UA = 'Mozilla/5.0 (compatible; rates-dashboard/1.0)';

async function fetchText(fetchImpl, url, timeoutMs = 20000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetchImpl(url, { signal: ctrl.signal, headers: { 'User-Agent': UA, Accept: '*/*' } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.text();
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? `délai dépassé (${url})` : `${e.message} (${url})`);
  } finally { clearTimeout(t); }
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const pad = (n) => String(n).padStart(2, '0');

// Date telle qu'écrite par l'émetteur (jour LOCAL de la publication, sans
// conversion en UTC : « Wed, 09 Dec 2026 00:00:00 +1300 » → 2026-12-09)
export function feedDay(s) {
  s = String(s || '').trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?\s+(\d{4})/.exec(s);
  if (m && MONTHS[m[2].toLowerCase()]) return `${m[3]}-${pad(MONTHS[m[2].toLowerCase()])}-${pad(m[1])}`;
  return null;
}

const decode = (s) => String(s || '')
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
  .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ').trim();

// RSS 2.0 et RSS 1.0 (RDF) : titre, lien, date
export function parseFeed(xml) {
  const items = [];
  for (const it of String(xml).match(/<item\b[\s\S]*?<\/item>/g) || []) {
    const tag = (t) => { const m = new RegExp(`<${t}\\b[^>]*>([\\s\\S]*?)</${t}>`).exec(it); return m ? decode(m[1]) : ''; };
    const about = /<item\b[^>]*rdf:about="([^"]+)"/.exec(it);
    const link = tag('link') || (about ? about[1] : '');
    let date = feedDay(tag('pubDate') || tag('dc:date') || tag('date'));
    if (!date) { const m = /(\d{4})-(\d{2})-(\d{2})/.exec(link); if (m) date = `${m[1]}-${m[2]}-${m[3]}`; }
    items.push({ title: tag('title'), link, date, description: tag('description') });
  }
  return items;
}

// Niveau écrit en toutes lettres : « 2¾ », « 4-1/4 », « 3-3/4 », « 1/4 », « 0.25 », « −0.25 »
export function parseLevel(s) {
  s = String(s || '').trim().replace(/[−–]/g, '-');
  const neg = s.startsWith('-'); if (neg) s = s.slice(1).trim();
  const uni = { '¼': 0.25, '½': 0.5, '¾': 0.75 };
  let v = NaN, m;
  if ((m = /^(\d+)?\s*([¼½¾])$/.exec(s))) v = Number(m[1] || 0) + uni[m[2]];
  else if ((m = /^(\d+)-(\d+)\/(\d+)$/.exec(s))) v = Number(m[1]) + Number(m[2]) / Number(m[3]);
  else if ((m = /^(\d+)\/(\d+)$/.exec(s))) v = Number(m[1]) / Number(m[2]);
  else if (/^\d+(\.\d+)?$/.test(s)) v = Number(s);
  if (!Number.isFinite(v)) return null;
  return Math.round((neg ? -v : v) * 10000) / 10000;
}

const LEVEL = String.raw`[−–-]?\s?(?:\d+(?:\.\d+)?(?:-\d+\/\d+)?|\d*\s?[¼½¾]|\d+\/\d+)`;
const latestFirst = (a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0);

// ── Fed ── « … target range for the federal funds rate … to 4 to 4-1/4 percent »
export function parseFomcStatement(text) {
  const t = decode(String(text).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' '));
  const re = new RegExp(String.raw`target range for the federal funds rate[^.]*?\b(?:at|to)\s+(${LEVEL})\s+to\s+(${LEVEL})\s+percent`, 'i');
  const m = re.exec(t);
  if (!m) return null;
  const lo = parseLevel(m[1]), hi = parseLevel(m[2]);
  if (lo === null || hi === null || Math.abs(hi - lo - 0.25) > 1e-9) return null;   // fourchette de 25 pb attendue
  return { rate: Math.round(((lo + hi) / 2) * 1000) / 1000, rate_upper: hi };
}

async function fed(fetchImpl) {
  const items = parseFeed(await fetchText(fetchImpl, 'https://www.federalreserve.gov/feeds/press_monetary.xml'))
    .filter(i => /issues FOMC statement/i.test(i.title) && i.date && i.link).sort(latestFirst);
  if (!items.length) throw new Error('aucun communiqué FOMC dans le flux');
  const it = items[0];
  const p = parseFomcStatement(await fetchText(fetchImpl, it.link));
  if (!p) throw new Error(`fourchette illisible dans ${it.link}`);
  return { date: it.date, ...p, url: it.link, source: 'fed' };
}

// ── Titres « … to X% » / « … at X% » (BoE, BoC, RBNZ) ──
export function levelFromTitle(title, subject) {
  const re = new RegExp(String.raw`${subject}[^%]*?\b(?:to|at)\s+(${LEVEL})\s?(?:%|per\s?cent)`, 'i');
  const m = re.exec(title || '');
  return m ? parseLevel(m[1]) : null;
}

async function fromFeedTitles(fetchImpl, url, filter, subject, source) {
  const items = parseFeed(await fetchText(fetchImpl, url))
    .filter(i => filter.test(i.title) && i.date && i.link).sort(latestFirst);
  for (const it of items) {
    const rate = levelFromTitle(it.title, subject);
    if (rate !== null) return { date: it.date, rate, rate_upper: null, url: it.link, source };
  }
  throw new Error('aucune décision lisible dans le flux');
}

const boe = (f) => fromFeedTitles(f, 'https://www.bankofengland.co.uk/rss/news',
  /^Bank Rate (?:increased|raised|reduced|cut|lowered|maintained|held|unchanged)/i, 'Bank Rate', 'boe');
const boc = (f) => fromFeedTitles(f, 'https://www.bankofcanada.ca/content_type/press-releases/feed/',
  /^Bank of Canada (?:raises|increases|lowers|cuts|reduces|maintains|holds|keeps)[^%]*policy rate/i, 'policy rate', 'boc');
const rbnz = (f) => fromFeedTitles(f, 'https://www.rbnz.govt.nz/feeds/news',
  /^(?:The )?(?:OCR|Official Cash Rate)\b/i, String.raw`(?:OCR|Official Cash Rate)`, 'rbnz');

// ── BNS ── flux → « Monetary policy assessment of … » → titre de la page :
//    « Swiss National Bank leaves SNB policy rate unchanged at 0% »
export function snbLevel(html) {
  const t = decode(String(html).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' '));
  const m = new RegExp(String.raw`(?:raises|lowers|reduces|cuts|increases|leaves|keeps|maintains)\s+(?:the\s+)?SNB policy rate[^%.]*?\b(?:to|at)\s+(${LEVEL})\s?%`, 'i').exec(t);
  return m ? parseLevel(m[1]) : null;
}

async function snb(fetchImpl) {
  const items = parseFeed(await fetchText(fetchImpl, 'https://www.snb.ch/public/rss/en/pressrel'))
    .filter(i => /Monetary policy assessment of/i.test(i.title) && i.date && i.link).sort(latestFirst);
  if (!items.length) throw new Error('aucune évaluation de politique monétaire dans le flux');
  const it = items[0];
  const rate = snbLevel(await fetchText(fetchImpl, it.link));
  if (rate === null) throw new Error(`taux illisible dans ${it.link}`);
  return { date: it.date, rate, rate_upper: null, url: it.link, source: 'snb' };
}

// ── BCE ── API de données : taux de la facilité de dépôt (date d'effet)
const ECB_RATES_PAGE = 'https://www.ecb.europa.eu/stats/policy_and_exchange_rates/key_ecb_interest_rates/html/index.en.html';
async function ecb(fetchImpl) {
  const csv = await fetchText(fetchImpl,
    'https://data-api.ecb.europa.eu/service/data/FM/D.U2.EUR.4F.KR.DFR.LEV?lastNObservations=900&detail=dataonly&format=csvdata');
  const lines = csv.trim().split(/\r?\n/); const head = lines.shift().split(',');
  const iP = head.indexOf('TIME_PERIOD'), iV = head.indexOf('OBS_VALUE');
  if (iP < 0 || iV < 0) throw new Error('CSV BCE inattendu');
  const obs = lines.map(l => l.split(',')).map(c => [c[iP], parseFloat(c[iV])])
    .filter(o => /^\d{4}-\d{2}-\d{2}$/.test(o[0]) && Number.isFinite(o[1])).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  if (!obs.length) throw new Error('aucune observation BCE');
  const rate = obs[obs.length - 1][1];
  let date = obs[0][0];
  for (let i = obs.length - 1; i > 0; i--) if (obs[i][1] !== obs[i - 1][1]) { date = obs[i][0]; break; }
  return { date, rate, rate_upper: null, url: ECB_RATES_PAGE, source: 'ecb' };
}

// ── BoJ ── « Statements on Monetary Policy » de l'année (page HTML) :
//    lignes <td>Sept. 18, 2026</td><td><a href="…">Change in the Guideline …</a></td>
//    Décisions = « Statement on Monetary Policy » (pause) ou « Change in the
//    Guideline for Money Market Operations » (changement) ; « (Reference) » ignoré.
const BOJ_BASE = 'https://www.boj.or.jp';
const bojListUrl = (y) => `${BOJ_BASE}/en/mopo/mpmdeci/state_${y}/index.htm`;

export function parseBojStatements(html) {
  const out = [];
  for (const tr of String(html).match(/<tr\b[\s\S]*?<\/tr>/gi) || []) {
    const tds = [...tr.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((x) => x[1]);
    if (tds.length < 2) continue;
    const d = /^([A-Za-z]{3,9})\.?\s+(\d{1,2}),\s*(\d{4})$/.exec(decode(tds[0].replace(/<[^>]+>/g, ' ')));
    const a = /<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(tds[1]);
    if (!d || !a || !MONTHS[d[1].slice(0, 3).toLowerCase()]) continue;
    const title = decode(a[2].replace(/<[^>]+>/g, ' ')).replace(/\s*\[(?:PDF|HTML)[^\]]*\]\s*$/i, '');
    if (/^\(Reference\)/i.test(title)) continue;
    const change = /^Change in the Guideline for Money Market Operations$/i.test(title);
    if (!change && !/^Statement on Monetary Policy$/i.test(title)) continue;
    const href = a[1].startsWith('http') ? a[1].replace(/^http:/, 'https:') : BOJ_BASE + (a[1].startsWith('/') ? '' : '/') + a[1];
    out.push({ date: `${d[3]}-${pad(MONTHS[d[1].slice(0, 3).toLowerCase()])}-${pad(d[2])}`, url: href, change, title });
  }
  return out.sort(latestFirst);
}

async function boj(fetchImpl, now = new Date()) {
  const y = now.getUTCFullYear();
  const cur = parseBojStatements(await fetchText(fetchImpl, bojListUrl(y)));   // année en cours : requise
  let prev = [];
  try { prev = parseBojStatements(await fetchText(fetchImpl, bojListUrl(y - 1))); } catch { /* année précédente : facultative */ }
  const decisions = [...cur, ...prev].sort(latestFirst);
  if (!decisions.length) throw new Error('aucune décision lisible dans la liste des communiqués');
  const last = decisions[0];
  return { date: last.date, rate: null, rate_upper: null, url: last.url, source: 'boj', confirm_only: true, decisions };
}

export const OFFICIAL = { USD: fed, GBP: boe, CHF: snb, CAD: boc, NZD: rbnz, EUR: ecb, JPY: boj };
export const OFFICIAL_SOURCES = ['fed', 'boe', 'snb', 'boc', 'rbnz', 'ecb'];   // sources pouvant fixer le taux (BoJ : confirmation seule)

export async function fetchOfficial(cur, fetchImpl = fetch, now = new Date()) {
  const fn = OFFICIAL[cur];
  return fn ? fn(fetchImpl, now) : null;
}
