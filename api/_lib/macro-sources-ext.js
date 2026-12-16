// ════════════════════════════════════════════════════════════════
//  Lecteurs « Macro par pays » — CHF (OFS), NZD (Stats NZ), JPY (e-Stat…)
//  Même contrat que macro-sources.js : { points, version?, released_at? },
//  { unchanged }, { skipped } ou { error }. Lecture seule, aucun accès base.
// ════════════════════════════════════════════════════════════════
import { http, num, sortPts, startYear } from './macro-util.js';
import { readXlsx, excelDate } from './xlsx-lite.js';

const pad = (n) => String(n).padStart(2, '0');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Lecture du corps d'une réponse bornée dans le temps (un téléchargement bloqué ne doit pas bloquer le passage)
async function bodyBuffer(r, ms) {
  let t;
  const timer = new Promise((_, rej) => { t = setTimeout(() => { try { r.body?.cancel(); } catch (e) { /* déjà fermé */ } rej(new Error('téléchargement trop long')); }, ms); });
  try { return Buffer.from(await Promise.race([r.arrayBuffer(), timer])); } finally { clearTimeout(t); }
}

// ─── Périodes ────────────────────────────────────────────────────────────
const MON = { jan: 1, janv: 1, feb: 2, fév: 2, févr: 2, fevr: 2, mar: 3, mars: 3, apr: 4, avr: 4, may: 5, mai: 5,
  jun: 6, juin: 6, jul: 7, juil: 7, aug: 8, aou: 8, aoû: 8, aout: 8, août: 8, sep: 9, sept: 9,
  oct: 10, nov: 11, dec: 12, déc: 12 };
const ROMAN = { I: 1, II: 2, III: 3, IV: 4 };

/** Cellule d'en-tête → { y, m } (m = mois ; trimestre → son 1er mois) ou null */
export function cellPeriod(c) {
  if (typeof c === 'number') {
    // Numéro de série Excel, 1979–2064
    if (c > 29000 && c < 60000) { const d = excelDate(c); return { y: +d.slice(0, 4), m: +d.slice(5, 7) }; }
    return null;
  }
  if (typeof c !== 'string') return null;
  const s = c.trim();
  let m;
  if ((m = /^(\d{1,2})\.(\d{4})$/.exec(s))) return +m[1] >= 1 && +m[1] <= 12 ? { y: +m[2], m: +m[1] } : null;   // 10.2011
  if ((m = /^(I{1,3}|IV)-(\d{4})/.exec(s))) return { y: +m[2], m: (ROMAN[m[1]] - 1) * 3 + 1, q: true };         // III-2026
  if ((m = /^(\d{4})-(I{1,3}|IV)\b/.exec(s))) return { y: +m[1], m: (ROMAN[m[2]] - 1) * 3 + 1, q: true };       // 2026-III
  if ((m = /^(\d{4})[.-](\d{2})$/.exec(s))) return { y: +m[1], m: +m[2] };                                        // 2026.09
  // jan.10 · févr.10 · juil.261 (renvoi de note collé) · Sep-25
  if ((m = /^([a-zéèûô]+)\.?[-. ]?(\d{2})\d*$/i.exec(s))) {
    const mo = MON[m[1].toLowerCase()];
    return mo ? { y: (+m[2] >= 50 ? 1900 : 2000) + +m[2], m: mo } : null;
  }
  return null;
}
const dateOf = ({ y, m }, freq) => `${y}-${pad(freq === 'Q' ? Math.floor((m - 1) / 3) * 3 + 1 : m)}-01`;
const label = (r, maxCol = 8) => (r || []).slice(0, maxCol).filter((x) => typeof x === 'string').map((x) => x.trim());

/**
 * Extrait une série d'une feuille « en lignes » : une ligne par série, les
 * périodes en colonnes (en-tête : ligne la plus proche au-dessus).
 *  match : texte exact (code ou libellé, espaces ignorés) ou RegExp
 *  after : RegExp — ne chercher qu'après la ligne qui la contient
 */
export function seriesFromRows(rows, { match, after, freq, nth = 0 }) {
  let start = 0;
  if (after) {
    const i = rows.findIndex((r) => label(r, 4).some((t) => after.test(t)));
    if (i < 0) throw new Error(`bloc « ${after.source} » introuvable`);
    start = i;
  }
  const hit = (r) => label(r).some((t) => (match instanceof RegExp ? match.test(t) : t === match));
  let ri = -1, seen = 0;
  for (let i = start; i < rows.length; i++) if (hit(rows[i]) && seen++ === nth) { ri = i; break; }
  if (ri < 0) throw new Error(`ligne « ${match} » introuvable`);
  // En-tête : la ligne la plus proche au-dessus qui contient au moins 4 périodes
  for (let h = ri - 1; h >= 0; h--) {
    const row = rows[h] || [];
    const per = row.map(cellPeriod);
    let cols = per.map((p, c) => (p ? c : -1)).filter((c) => c >= 0);
    // Variante « années + mois » (Stats NZ) : mois seuls, année sur une ligne au-dessus
    if (cols.length < 4) {
      const months = row.map((x) => (typeof x === 'string' ? MON[x.trim().toLowerCase()] : null));
      const mc = months.map((m, c) => (m ? c : -1)).filter((c) => c >= 0);
      if (mc.length >= 4) {
        let yr = null;
        const years = [];
        for (let k = h - 1; k >= Math.max(0, h - 4) && !years.length; k--) {
          (rows[k] || []).forEach((x, c) => { const y = Number(x); if (y > 1900 && y < 2200) years.push([c, y]); });
        }
        const out = [];
        for (const c of mc) {
          for (const [yc, y] of years) if (yc <= c) yr = y;
          if (yr) out.push({ date: dateOf({ y: yr, m: months[c] }, freq), value: num(rows[ri][c]) });
        }
        if (out.length >= 4) return sortPts(out);
      }
      continue;
    }
    if (cols.length < 4) continue;
    // Un en-tête a des périodes strictement croissantes (sinon : ligne de données)
    const ds = cols.map((c) => dateOf(per[c], freq));
    if (ds.some((d, i) => i && d <= ds[i - 1])) continue;
    return sortPts(cols.map((c) => ({ date: dateOf(per[c], freq), value: typeof rows[ri][c] === 'number' ? rows[ri][c] : num(rows[ri][c]) })));
  }
  throw new Error(`en-tête de périodes introuvable pour « ${match} »`);
}

/**
 * Feuille « en colonnes » (Stats NZ HLFS) : une ligne « Series ref » donne
 * les codes, puis une ligne par trimestre (année en col. 0, mois en col. 1).
 */
export function seriesFromColumns(rows, { code, freq, block = null }) {
  const ri = rows.findIndex((r) => /Series ref/i.test(String(r?.[0] || '')) && r.some((x) => x === code));
  if (ri < 0) return null;
  const col = rows[ri].indexOf(code);
  // block : titre du sous-tableau voulu (ex. « Percentage change from same quarter of previous year »)
  let start = ri + 1;
  if (block) {
    const bi = rows.findIndex((r, i) => i > ri && block.test(String(r?.[0] || '')));
    const next = rows.findIndex((r, i) => i > ri && /Series ref/i.test(String(r?.[0] || '')));
    if (bi < 0 || (next >= 0 && bi > next)) return null;
    start = bi + 1;
  }
  const out = [];
  let y = null;
  for (let i = start; i < rows.length; i++) {
    const r = rows[i] || [];
    if (/Series ref/i.test(String(r[0] || ''))) break;
    const yy = Number(r[0]);
    if (yy > 1900 && yy < 2200) y = yy;
    const mcell = typeof r[1] === 'string' ? r[1] : (block && typeof r[2] === 'string' ? r[2] : null);
    const mo = mcell ? MON[mcell.trim().toLowerCase()] : null;
    if (!mo || !y) {
      if (out.length && !r.some((x) => x !== null && x !== '')) break;
      // Sous-tableau suivant (titre en texte) : fin du bloc choisi
      if (block && out.length && typeof r[0] === 'string' && !(yy > 1900)) break;
      continue;
    }
    out.push({ date: dateOf({ y, m: mo }, freq), value: num(r[col]) });
  }
  return sortPts(out);
}

// Nom de feuille : texte exact ou RegExp (les noms OFS contiennent les années couvertes)
function sheetOf(wb, want) {
  const name = want instanceof RegExp ? wb.names.find((n) => want.test(n)) : want;
  if (!name || !wb.names.includes(name)) throw new Error(`feuille « ${want} » introuvable`);
  return wb.sheet(name);
}

// Calcul « dans le fichier » (séries Stats NZ publiées sur quelques trimestres)
function calc(points, how, freq) {
  if (!how) return points;
  const step = freq === 'Q' ? 3 : 1;
  const lag = { diff: step, qoq: step, yoy: 12 }[how];
  const by = new Map(points.map((p) => [p.date, p.value]));
  const back = (d, n) => { const [y, m] = d.split('-').map(Number); const t = y * 12 + m - 1 - n; return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}-01`; };
  const out = [];
  for (const p of points) {
    const prev = by.get(back(p.date, lag));
    if (prev === undefined || prev === null || p.value === null) continue;
    const v = how === 'diff' ? p.value - prev : (prev === 0 ? null : (p.value / prev - 1) * 100);
    if (v !== null && Number.isFinite(v)) out.push({ date: p.date, value: Math.round(v * 1000) / 1000 });
  }
  return out;
}

// ═══ CHF — Office fédéral de la statistique (DAM API, fichiers Excel) ════
//  Chaque fichier est identifié par son numéro de commande (orderNr) ; l'OFS
//  publie un nouvel « asset » (damId) à chaque mise à jour → on ne
//  retélécharge que si le damId a changé. Licence : les conditions
//  d'utilisation de l'OFS (bfs.admin.ch/fr/conditions-dutilisation) placent
//  ses données sous « OPEN BY » (usage commercial permis, source obligatoire).
//  Un fichier qui déclare une autre licence dans ses métadonnées est refusé.
const DAM = 'https://dam-api.bfs.admin.ch/hub/api/dam/assets';
const OPEN_TERMS = ['OPEN', 'OPEN-BY'];

async function bfs(list, ctx) {
  const out = {};
  const byOrder = {};
  for (const s of list) (byOrder[s.opt.order] ||= []).push(s);
  await Promise.all(Object.entries(byOrder).map(async ([order, group]) => {
    try {
      const meta = await http(`${DAM}?language=fr&orderNr=${encodeURIComponent(order)}`);
      const assets = (meta.data || []).filter((a) => a.shop?.orderNr === order);
      if (!assets.length) throw new Error(`fichier ${order} introuvable`);
      assets.sort((a, b) => String(b.bfs?.embargo).localeCompare(String(a.bfs?.embargo)));
      const a = assets[0];
      const terms = (a.description?.categorization?.termsOfUse || []).map((t) => t.code);
      if (terms.length && !terms.some((t) => OPEN_TERMS.includes(t))) throw new Error(`licence ${terms.join(',') || 'inconnue'} (usage commercial non garanti)`);
      const version = String(a.ids.damId);
      const released = a.bfs?.embargo ? new Date(a.bfs.embargo).toISOString() : null;
      const fresh = group.filter((s) => !(ctx.versions[s.key] === version && ctx.hasData[s.key]));
      for (const s of group) if (!fresh.includes(s)) out[s.key] = { unchanged: true, version };
      if (!fresh.length) return;
      const master = (a.links || []).find((l) => l.rel === 'master');
      if (!master || master.format !== 'xlsx') throw new Error(`fichier ${order} : format ${master?.format || 'absent'}`);
      const r = await http(master.href, { as: 'response', timeoutMs: 45000 });
      const wb = readXlsx(await bodyBuffer(r, 40000));
      for (const s of fresh) {
        try {
          const pts = seriesFromRows(sheetOf(wb, s.opt.sheet), { match: s.opt.match, after: s.opt.after, freq: s.freq, nth: s.opt.nth || 0 });
          if (!pts.length) throw new Error('aucune valeur');
          out[s.key] = { points: pts, version, released_at: released };
        } catch (e) { out[s.key] = { error: `OFS ${order} : ${e.message}` }; }
      }
    } catch (e) { group.forEach((s) => { out[s.key] = { error: `OFS : ${e.message}` }; }); }
  }));
  return out;
}

// ═══ NZD — Stats NZ (fichiers des publications officielles) ══════════════
//  L'API Aotearoa Data Explorer ne contient ni le CPI, ni l'enquête emploi,
//  ni le PIB : on lit les fichiers « Download data » de chaque publication
//  (licence CC BY 4.0). robots.txt demande 10 s entre deux requêtes : les
//  requêtes vers stats.govt.nz sont faites une par une, espacées de 10 s,
//  dans un budget de temps par passage (le reste attend le passage suivant).
//  Les fichiers Excel ne couvrent que les derniers trimestres : l'historique
//  (6 ans) est complété au fil des passages en relisant les publications
//  plus anciennes, une à la fois.
const NZ = 'https://www.stats.govt.nz';
const NZ_MONTHS = ['march', 'june', 'september', 'december'];
// Budget par passage : 90 s (≈ 8 requêtes espacées de 10 s) ; la fonction dispose de 300 s.
const NZ_DELAY = 10000, NZ_BUDGET = 90000;

function nzQuarter(y, q) { return { y, q, slugPart: `${NZ_MONTHS[q - 1]}-${y}-quarter`, date: `${y}-${pad((q - 1) * 3 + 1)}-01` }; }
function nzShift({ y, q }, n) { const t = y * 4 + (q - 1) + n; return nzQuarter(Math.floor(t / 4), (t % 4) + 1); }
// Une publication trimestrielle ne sort pas avant ~5 semaines après la fin du trimestre
const NZ_MIN_LAG_DAYS = 30;
function nzDue(qt, now) {
  const end = nzShift(qt, 1).date;                       // 1er jour du trimestre suivant
  return Date.parse(end) + NZ_MIN_LAG_DAYS * 86400000 <= now.getTime();
}
function nzFromDate(d) { const [y, m] = d.split('-').map(Number); return nzQuarter(y, Math.floor((m - 1) / 3) + 1); }

function nzClient() {
  const t0 = Date.now();
  let last = 0;
  return {
    left: () => NZ_BUDGET - (Date.now() - t0),
    // big = gros fichier (CSV du PIB, ~20 Mo) : délai propre, non raccourci par le budget restant
    async get(url, as = 'text', timeoutMs = 25000, big = false) {
      if (!big) timeoutMs = Math.min(timeoutMs, Math.max(8000, NZ_BUDGET - (Date.now() - t0) + 12000));
      const wait = last ? last + NZ_DELAY - Date.now() : 0;
      if (wait > 0) await sleep(wait);
      if (Date.now() - t0 > NZ_BUDGET) { const e = new Error('budget'); e.budget = true; throw e; }
      last = Date.now();
      try { return await http(url, { as, timeoutMs, headers: { Accept: '*/*' } }); }
      finally { last = Date.now(); }
    },
  };
}

// Page d'une publication → liens des fichiers (mémorisée pendant le passage)
async function nzRelease(client, prefix, qt) {
  const k = `${prefix}-${qt.slugPart}`;
  if (!(k in (client.pages ||= {}))) client.pages[k] = await nzReleaseFetch(client, prefix, qt);
  return client.pages[k];
}
async function nzReleaseFetch(client, prefix, qt) {
  try {
    const html = await client.get(`${NZ}/information-releases/${prefix}-${qt.slugPart}/`);
    const x = html.replace(/\\\//g, '/').replace(/&quot;/g, '"');
    return [...new Set(x.match(/\/assets\/Uploads\/[^"'\s<>]+?\.(?:csv|xlsx)/g) || [])];
  } catch (e) {
    if (/HTTP 404/.test(e.message)) return null;
    throw e;
  }
}

// Points d'une série dans un fichier (CSV long Stats NZ ou Excel)
async function nzFilePoints(client, asset, group, cache) {
  if (!cache[asset]) {
    if (asset.endsWith('.csv')) {
      // CSV long : Series_reference,Period,Data_value,… — filtré en flux (le PIB pèse ~20 Mo)
      const want = new Set(group.map((s) => s.opt.code));
      const found = {};
      const r = await client.get(NZ + asset, 'response', 90000, true);
      const dec = new TextDecoder();
      let rest = '';
      const take = (line) => {
        const m = /^"?([A-Z0-9.]+)"?,"?(\d{4}\.\d{2})"?,"?(-?[\d.eE+-]+)"?/.exec(line);
        if (m && want.has(m[1])) (found[m[1]] ||= []).push([m[2], Number(m[3])]);
      };
      const reader = r.body.getReader();
      let timedOut = false;
      const timer = setTimeout(() => { timedOut = true; reader.cancel().catch(() => {}); }, 75000);
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          rest += dec.decode(value, { stream: true });
          const lines = rest.split('\n');
          rest = lines.pop();
          for (const l of lines) take(l);
        }
      } finally { clearTimeout(timer); }
      if (timedOut) throw new Error('téléchargement trop long');
      if (rest) take(rest);
      cache[asset] = { csv: found };
    } else {
      const r = await client.get(NZ + asset, 'response', 45000);
      cache[asset] = { wb: readXlsx(await bodyBuffer(r, 30000)) };
    }
  }
  return (s) => {
    const c = cache[asset];
    let pts;
    if (c.csv) {
      pts = sortPts((c.csv[s.opt.code] || []).map(([p, v]) => {
        const [y, m] = p.split('.').map(Number);
        return { date: dateOf({ y, m }, s.freq), value: v };
      }));
    } else {
      const sheets = s.opt.sheet ? [s.opt.sheet] : c.wb.names;
      for (const n of sheets) {
        const rows = sheetOf(c.wb, n);
        pts = seriesFromColumns(rows, { code: s.opt.code, freq: s.freq, block: s.opt.block || null });
        if (!pts) { try { pts = seriesFromRows(rows, { match: s.opt.code, freq: s.freq }); } catch (e) { pts = null; } }
        if (pts && pts.length) break;
      }
    }
    if (!pts || !pts.length) throw new Error(`série ${s.opt.code} absente de ${asset.split('/').pop()}`);
    return calc(pts, s.opt.calc, s.freq);
  };
}

async function statsnz(list, ctx) {
  const out = {};
  const client = nzClient();
  const groups = {};
  for (const s of list) (groups[s.opt.release] ||= []).push(s);
  // Ordre : d'abord les publications dont une série n'a encore AUCUNE donnée,
  // puis ordre tournant (si le budget manque, ce ne sont pas toujours les mêmes qui attendent)
  const names = Object.keys(groups).sort();
  const rot = ctx.now.getUTCHours() % Math.max(1, names.length);
  const turn = names.slice(rot).concat(names.slice(0, rot));
  const empty = (p) => groups[p].some((s) => !ctx.hasData[s.key]);
  const order = turn.filter(empty).concat(turn.filter((p) => !empty(p)));
  const cache = {};
  const now = nzFromDate(ctx.now.toISOString().slice(0, 7) + '-01');

  for (const prefix of order) {
    const group = groups[prefix];
    try {
      // 1. Dernière publication : on part de la version connue (on ne teste que
      //    le trimestre suivant), sinon on remonte depuis le trimestre en cours.
      const known = group.map((s) => ctx.versions[s.key]).filter(Boolean).sort().pop();
      const allData = group.every((s) => ctx.hasData[s.key]);
      let latest = null, assets = null;
      const knownQ = known && /(\w+)-(\d{4})-quarter$/.exec(known);
      if (knownQ && allData) {
        const kq = nzQuarter(+knownQ[2], NZ_MONTHS.indexOf(knownQ[1]) + 1);
        const nq = nzShift(kq, 1);
        if (nzDue(nq, ctx.now)) assets = await nzRelease(client, prefix, nq);
        if (assets) latest = nq;
      } else {
        for (let k = 0; k <= 4 && !assets; k++) {
          const qt = nzShift(now, -k);
          if (!nzDue(qt, ctx.now)) continue;
          assets = await nzRelease(client, prefix, qt);
          if (assets) latest = qt;
        }
        if (!assets) throw new Error(`aucune publication « ${prefix} » trouvée`);
      }
      const version = latest ? `${prefix}-${latest.slugPart}` : known;

      // 2. Nouvelle publication → lecture du fichier de chaque série
      if (latest) {
        for (const s of group) {
          const asset = assets.find((a) => s.opt.file.test(a.split('/').pop()));
          if (!asset) { out[s.key] = { error: `Stats NZ : fichier ${s.opt.file.source} absent de ${version}` }; continue; }
          const get = await nzFilePoints(client, asset, group, cache);
          try { out[s.key] = { points: get(s), version }; } catch (e) { out[s.key] = { error: 'Stats NZ : ' + e.message }; }
        }
      }

      // 3. Historique : séries « courtes » (Excel) plus récentes que 6 ans → publications
      //    plus anciennes, une par passage et par trimestre manquant (fichier partagé
      //    entre les séries qui ont besoin du même trimestre).
      const target = `${startYear(6)}-01-01`;
      const need = {};
      for (const s of group.filter((x) => x.opt.backfill)) {
        const have = (out[s.key]?.points || []).map((p) => p.date).concat(ctx.oldest[s.key] ? [ctx.oldest[s.key]] : []);
        const oldest = have.sort()[0];
        if (!oldest || oldest <= target) continue;
        const qt = nzShift(nzFromDate(oldest), -1);
        (need[qt.slugPart] ||= { qt, series: [] }).series.push([s, oldest]);
      }
      for (const { qt, series } of Object.values(need).sort((x, y) => y.qt.date.localeCompare(x.qt.date))) {
        if (client.left() < NZ_DELAY * 2) break;
        try {
          const olderAssets = await nzRelease(client, prefix, qt);
          if (!olderAssets) continue;
          for (const [s, oldest] of series) {
            const asset = olderAssets.find((a) => s.opt.file.test(a.split('/').pop()));
            if (!asset) continue;
            const get = await nzFilePoints(client, asset, group, cache);
            let older = [];
            try { older = get(s); } catch (e) { console.warn('[statsnz] historique', s.key, e.message); continue; }
            const cur = out[s.key] && !out[s.key].error ? out[s.key] : {};
            const have2 = new Set((cur.points || []).map((p) => p.date));
            // Seulement des dates plus anciennes : les valeurs récentes ne sont pas réécrites
            const merged = sortPts((cur.points || []).concat(older.filter((p) => !have2.has(p.date) && p.date < oldest)));
            if (!older.some((p) => p.date < oldest)) continue;
            const { unchanged, ...rest } = cur;   // des dates anciennes à écrire : la série n'est plus « inchangée »
            out[s.key] = { ...rest, points: merged, version: cur.version || known };
          }
        } catch (e) {
          if (e.budget) break;
          console.warn('[statsnz] historique', prefix, qt.slugPart, e.message);
        }
      }
      for (const s of group) if (!out[s.key]) out[s.key] = { unchanged: true, version: known };
    } catch (e) {
      for (const s of group) {
        if (out[s.key]) continue;
        out[s.key] = e.budget ? { skipped: 'Stats NZ : 10 s entre requêtes, suite au prochain passage' } : { error: 'Stats NZ : ' + e.message };
      }
    }
  }
  return out;
}

export const EXT_READERS = { bfs, statsnz };
