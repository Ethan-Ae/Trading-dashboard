// ════════════════════════════════════════════════════════════════
//  Lecteurs « Macro par pays » — JPY (e-Stat, portail officiel des
//  statistiques japonaises). Même contrat que macro-sources.js :
//  { points, version?, released_at? }, { unchanged }, { skipped } ou { error }.
//  Lecture seule, aucun accès base.
//
//  Licence : contenus e-Stat sous les conditions types du gouvernement
//  japonais (version 2.0, compatibles CC BY 4.0) : usage commercial permis
//  avec citation de la source. L'API impose en plus une mention de crédit
//  (art. 7 des conditions de l'API) : affichée sous le bloc JPY (terminal.js).
//
//  Source unique « estat » en base (valeurs permises par la migration 008) :
//   - séries avec opt.statsDataId → API e-Stat (clé ESTAT_APP_ID, prod) — IPC ;
//   - séries avec opt.id (statInfId) → fichiers Excel publiés sur e-Stat,
//     mis à jour sur place — enquête emploi, METI.
//  Garde-fous : libellé de ligne / poste trouvé EXACTEMENT, dernier point de
//  moins de 6 mois, valeurs récentes dans des bornes plausibles ; sinon
//  erreur (rien n'est écrit, la page garde les dernières données).
// ════════════════════════════════════════════════════════════════
import { createHash } from 'node:crypto';
import { http, num, pad, sortPts, startYear } from './macro-util.js';
import { readXlsx } from './xlsx-lite.js';

const API = 'https://api.e-stat.go.jp/rest/3.0/app/json';
const FILE = 'https://www.e-stat.go.jp/stat-search/file-download';
const MAX_AGE_MONTHS = 6;

// ─── Garde-fous communs ──────────────────────────────────────────────────
export function checkPoints(pts, { min, max }, now = new Date()) {
  if (!pts.length) throw new Error('aucune valeur');
  const last = pts[pts.length - 1].date;
  const age = (now.getUTCFullYear() * 12 + now.getUTCMonth()) - (+last.slice(0, 4) * 12 + +last.slice(5, 7) - 1);
  if (age > MAX_AGE_MONTHS) throw new Error(`dernier point trop ancien (${last})`);
  const since = `${startYear(7)}-01-01`;
  const bad = pts.find((p) => p.date >= since && (p.value < min || p.value > max));
  if (bad) throw new Error(`valeur hors bornes : ${bad.date} = ${bad.value} (attendu ${min} à ${max})`);
  return pts;
}
const norm = (x) => (typeof x === 'string' ? x.replace(/\s+/g, '').trim() : x);

// ═══ Fichiers Excel e-Stat ══════════════════════════════════════════════

/** Enquête emploi, tableau 1-a-1 (lt01-a10.xlsx), feuille « 季節調整値 ».
 *  Colonnes par groupe (en-tête, puis « 男女計 » = les deux sexes) ;
 *  lignes : mois en col. 1 (« 10月 »), année en col. 0 sur la 2e ligne de chaque année. */
export function lfsSeries(rows, group, scale = 1) {
  const hi = rows.findIndex((r) => (r || []).some((x) => norm(x) === norm(group)));
  if (hi < 0) throw new Error(`colonne « ${group} » introuvable`);
  const col = rows[hi].findIndex((x) => norm(x) === norm(group));
  const sub = rows.slice(hi + 1, hi + 4).find((r) => r && norm(r[col]) === '男女計');
  if (!sub) throw new Error(`« 男女計 » introuvable sous « ${group} »`);
  const out = [];
  let y = null;
  for (let i = hi + 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const m = /^(\d{1,2})月$/.exec(norm(r[1]) || '');
    if (!m) continue;
    const mo = +m[1];
    if (typeof r[0] === 'number' && r[0] > 1900) y = r[0];
    else if (mo === 1) { const nx = rows[i + 1]?.[0]; y = typeof nx === 'number' && nx > 1900 ? nx : (y === null ? null : y + 1); }
    if (y === null || mo < 1 || mo > 12) continue;
    const v = num(r[col]);
    if (v !== null) out.push({ date: `${y}-${pad(mo)}-01`, value: Math.round(v * scale * 1000) / 1000 });
  }
  return sortPts(out);
}

/** METI, indices de production (b2020_gsm1j.xlsx) : une ligne par poste,
 *  en-tête « 付加生産ウエイト » suivi des mois au format AAAAMM (préfixe P = préliminaire). */
export function iipSeries(rows, item) {
  const hi = rows.findIndex((r) => (r || []).some((x) => /ウエイト$/.test(norm(x) || '')));
  if (hi < 0) throw new Error('en-tête des mois introuvable');
  const ri = rows.findIndex((r, i) => i > hi && norm(r?.[1]) === norm(item));
  if (ri < 0) throw new Error(`ligne « ${item} » introuvable`);
  const out = [];
  rows[hi].forEach((h, c) => {
    const m = /^P?(\d{4})(\d{2})$/.exec(String(h ?? '').trim());
    if (!m || +m[2] < 1 || +m[2] > 12) return;
    const v = num(rows[ri][c]);
    if (v !== null) out.push({ date: `${m[1]}-${m[2]}-01`, value: v });
  });
  return sortPts(out);
}

/** METI, commerce (h2slt11j.xlsx), feuille « 前年比（change）(月次M) » :
 *  rapport au même mois de l'année précédente (= 100) → variation en %. */
export function metiYoySeries(rows, column) {
  const hi = rows.findIndex((r) => (r || []).some((x) => norm(x) === norm(column)));
  if (hi < 0) throw new Error(`colonne « ${column} » introuvable`);
  const col = rows[hi].findIndex((x) => norm(x) === norm(column));
  const out = [];
  for (let i = hi + 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const m = /^(\d{4})年(\d{1,2})月$/.exec(norm(r[1]) || '');
    if (!m) continue;
    const v = num(r[col]);
    if (v !== null) out.push({ date: `${m[1]}-${pad(+m[2])}-01`, value: Math.round((v - 100) * 1000) / 1000 });
  }
  return sortPts(out);
}

const FILE_PARSERS = {
  lfs: (wb, o) => lfsSeries(wb.sheet(o.sheet), o.column, o.scale || 1),
  iip: (wb, o) => iipSeries(wb.sheet(o.sheet), o.item),
  metiyoy: (wb, o) => metiYoySeries(wb.sheet(o.sheet), o.column),
};

export function parseEstatFile(wb, s, now) {
  const o = s.opt;
  if (!wb.names.includes(o.sheet)) throw new Error(`feuille « ${o.sheet} » introuvable`);
  return checkPoints(FILE_PARSERS[o.kind](wb, o), o.bounds, now);
}

async function estatfile(list, ctx) {
  const out = {};
  const byFile = {};
  for (const s of list) (byFile[s.opt.id] ||= []).push(s);
  // Une requête à la fois (fichiers de quelques centaines de Ko)
  for (const [id, group] of Object.entries(byFile)) {
    try {
      const r = await http(`${FILE}?statInfId=${id}&fileKind=0`, { as: 'response', timeoutMs: 45000 });
      const buf = Buffer.from(await r.arrayBuffer());
      const version = createHash('sha1').update(buf).digest('hex').slice(0, 16);
      const fresh = group.filter((s) => !(ctx.versions[s.key] === version && ctx.hasData[s.key]));
      for (const s of group) if (!fresh.includes(s)) out[s.key] = { unchanged: true, version };
      if (!fresh.length) continue;
      const wb = readXlsx(buf);
      for (const s of fresh) {
        try { out[s.key] = { points: parseEstatFile(wb, s, ctx.now || new Date()), version }; }
        catch (e) { out[s.key] = { error: `e-Stat ${id} : ${e.message}` }; }
      }
    } catch (e) { group.forEach((s) => { out[s.key] = { error: `e-Stat ${id} : ${e.message}` }; }); }
  }
  return out;
}

// ═══ API e-Stat (IPC) ═══════════════════════════════════════════════════
const arr = (x) => (Array.isArray(x) ? x : x === undefined || x === null ? [] : [x]);
// Libellé sans code de poste en tête (« 0001 総合 » → « 総合 »)
const bare = (n) => norm(String(n || '').replace(/^[0-9A-Za-z]+[\s　_]+(?=\S)/, ''));

/** Codes d'une classe par libellé exact, au niveau le plus haut (erreur si absent).
 *  Plusieurs codes = libellé ambigu : départagé plus bas par comparaison des valeurs. */
export function classCodes(obj, want) {
  const hits = arr(obj?.CLASS).filter((c) => bare(c['@name']) === norm(want) || norm(c['@name']) === norm(want));
  if (!hits.length) throw new Error(`« ${want} » introuvable (${obj?.['@id']})`);
  const lvl = Math.min(...hits.map((c) => +(c['@level'] || 1)));
  return hits.filter((c) => +(c['@level'] || 1) === lvl).map((c) => c['@code']).sort();
}
export function classCode(obj, want) {
  const c = classCodes(obj, want);
  if (c.length > 1) throw new Error(`« ${want} » ambigu (${obj['@id']} : ${c.join(', ')})`);
  return c[0];
}

/** Libellé ambigu : accepté seulement si tous les codes donnent les MÊMES valeurs
 *  sur les 24 derniers mois (même total publié dans deux sections du tableau) ;
 *  on garde alors le plus petit code. Sinon : erreur, rien n'est écrit. */
export const SAME_MONTHS = 24;
export function pickSame(item, byCode) {
  const codes = Object.keys(byCode).sort();
  if (codes.length === 1) return { points: byCode[codes[0]], note: null };
  const ref = byCode[codes[0]];
  const last = ref.slice(-SAME_MONTHS);
  if (last.length < SAME_MONTHS) throw new Error(`« ${item} » ambigu (${codes.join(', ')}) : moins de ${SAME_MONTHS} mois pour comparer`);
  for (const c of codes.slice(1)) {
    const m = new Map(byCode[c].map((p) => [p.date, p.value]));
    const diff = last.find((p) => !m.has(p.date) || Math.abs(m.get(p.date) - p.value) > 1e-9);
    if (diff) throw new Error(`« ${item} » ambigu (${codes.join(', ')}) : valeurs différentes (${diff.date} : ${diff.value} contre ${m.has(diff.date) ? m.get(diff.date) : 'absent'})`);
  }
  return { points: ref, note: `« ${item} » : codes ${codes.join(', ')} identiques sur ${SAME_MONTHS} mois, ${codes[0]} retenu` };
}

/** Métadonnées → codes : onglet « variation sur un an » (sinon indice), zone « 全国 », postes */
export function cpiCodes(meta, items) {
  const objs = arr(meta?.GET_META_INFO?.METADATA_INF?.CLASS_INF?.CLASS_OBJ);
  const by = (id) => objs.find((o) => o['@id'] === id);
  const tabs = arr(by('tab')?.CLASS);
  let tab = tabs.find((c) => /前年同月比/.test(c['@name'])), yoy = true;
  if (!tab) { tab = tabs.find((c) => /^指数$/.test(bare(c['@name']))); yoy = false; }
  if (!tab) throw new Error(`onglet « 前年同月比 » ou « 指数 » introuvable (${tabs.map((c) => c['@name']).join(', ')})`);
  const area = classCode(by('area'), '全国');
  // Poste introuvable : erreur pour CETTE série seulement (les autres postes du tableau passent)
  const cat = {}, missing = {};
  for (const it of items) { try { cat[it] = classCodes(by('cat01'), it); } catch (e) { missing[it] = e.message; } }
  if (!Object.keys(cat).length) throw new Error(Object.values(missing).join(' ; '));
  const updated = meta?.GET_META_INFO?.METADATA_INF?.TABLE_INF?.UPDATED_DATE || null;
  return { tab: tab['@code'], yoy, area, cat, missing, updated };
}

/** Réponse getStatsData → points par code de poste (mois seulement : AAAA00MMMM) */
export function cpiPoints(data, codes, yoy) {
  const vals = arr(data?.GET_STATS_DATA?.STATISTICAL_DATA?.DATA_INF?.VALUE);
  const out = {};
  for (const code of codes) {
    const pts = [];
    for (const v of vals) {
      if (v['@cat01'] !== code) continue;
      const m = /^(\d{4})00(\d{2})(\d{2})$/.exec(String(v['@time']));
      if (!m || m[2] !== m[3] || +m[2] < 1 || +m[2] > 12) continue;
      const x = num(v.$);
      if (x !== null) pts.push({ date: `${m[1]}-${m[2]}-01`, value: x });
    }
    let s = sortPts(pts);
    if (!yoy) {   // repli : variation sur un an calculée à partir de l'indice
      const by = new Map(s.map((p) => [p.date, p.value]));
      s = s.map((p) => { const [y, mo] = p.date.split('-'); const prev = by.get(`${+y - 1}-${mo}-01`);
        return prev ? { date: p.date, value: Math.round((p.value / prev - 1) * 100000) / 1000 } : null; }).filter(Boolean);
    }
    out[code] = s;
  }
  return out;
}

async function estatApi(list, ctx) {
  const out = {};
  const key = process.env.ESTAT_APP_ID;
  if (!key) { list.forEach((s) => { out[s.key] = { skipped: 'clé ESTAT_APP_ID absente' }; }); return out; }
  const byTable = {};
  for (const s of list) (byTable[s.opt.statsDataId] ||= []).push(s);
  for (const [sid, group] of Object.entries(byTable)) {
    try {
      const status = (d, root) => { const r = d?.[root]?.RESULT; if (!r || +r.STATUS >= 100) throw new Error(`API ${+r?.STATUS || '?'} ${r?.ERROR_MSG || ''}`.trim()); };
      const meta = await http(`${API}/getMetaInfo?appId=${encodeURIComponent(key)}&statsDataId=${sid}&lang=J`, { timeoutMs: 30000 });
      status(meta, 'GET_META_INFO');
      const codes = cpiCodes(meta, group.map((s) => s.opt.item));
      const version = codes.updated ? String(codes.updated) : null;
      for (const s of group) if (codes.missing[s.opt.item]) out[s.key] = { error: `e-Stat ${sid} : ${codes.missing[s.opt.item]}` };
      const fresh = group.filter((s) => !out[s.key] && !(version && ctx.versions[s.key] === version && ctx.hasData[s.key]));
      for (const s of group) if (!out[s.key] && !fresh.includes(s)) out[s.key] = { unchanged: true, version };
      if (!fresh.length) continue;
      const from = `${startYear(8)}000101`;
      const allCodes = [...new Set(fresh.flatMap((s) => codes.cat[s.opt.item]))];
      const url = `${API}/getStatsData?appId=${encodeURIComponent(key)}&statsDataId=${sid}&lang=J&metaGetFlg=N&cntGetFlg=N` +
        `&cdTab=${codes.tab}&cdArea=${codes.area}&cdCat01=${allCodes.join(',')}&cdTimeFrom=${from}&limit=100000`;
      const data = await http(url, { timeoutMs: 45000 });
      status(data, 'GET_STATS_DATA');
      const pts = cpiPoints(data, allCodes, codes.yoy);
      for (const s of fresh) {
        try {
          const { points, note } = pickSame(s.opt.item, Object.fromEntries(codes.cat[s.opt.item].map((c) => [c, pts[c] || []])));
          if (note) console.log('[macro/estat]', s.key, note);
          out[s.key] = { points: checkPoints(points, s.opt.bounds, ctx.now || new Date()), version, note };
        } catch (e) { out[s.key] = { error: `e-Stat ${sid} : ${e.message}` }; }
      }
    } catch (e) {
      // La clé n'apparaît jamais dans les messages
      const msg = String(e.message).split(key).join('***');
      group.forEach((s) => { if (!out[s.key]) out[s.key] = { error: `e-Stat API : ${msg}` }; });
    }
  }
  return out;
}

async function estat(list, ctx) {
  const api = list.filter((s) => s.opt.statsDataId), files = list.filter((s) => !s.opt.statsDataId);
  const [a, f] = await Promise.all([api.length ? estatApi(api, ctx) : {}, files.length ? estatfile(files, ctx) : {}]);
  return { ...a, ...f };
}

export const JP_READERS = { estat };
