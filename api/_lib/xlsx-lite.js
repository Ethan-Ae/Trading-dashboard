// ════════════════════════════════════════════════════════════════
//  Lecteur Excel minimal (.xlsx) — sans dépendance externe
//  Un .xlsx est une archive ZIP de fichiers XML : on lit le répertoire
//  central du ZIP, on décompresse (zlib natif de Node) les feuilles et
//  les chaînes partagées, puis on renvoie chaque feuille en tableau de
//  lignes. Lecture seule, valeurs brutes (nombres, textes) ; les dates
//  Excel restent des numéros de série (voir excelDate).
//  Ne lit pas l'ancien format .xls (binaire).
// ════════════════════════════════════════════════════════════════
import { inflateRawSync } from 'node:zlib';

function unzip(buf) {
  // Fin du répertoire central (signature 0x06054b50), cherchée depuis la fin
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('fichier Excel illisible (ZIP)');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const files = {};
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('répertoire ZIP corrompu');
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nameLen).toString('utf8');
    const lName = buf.readUInt16LE(local + 26), lExtra = buf.readUInt16LE(local + 28);
    const start = local + 30 + lName + lExtra;
    files[name] = { method, data: buf.slice(start, start + csize) };
    p += 46 + nameLen + extraLen + commLen;
  }
  return (name) => {
    const f = files[name];
    if (!f) return null;
    if (f.method === 0) return f.data.toString('utf8');
    if (f.method === 8) return inflateRawSync(f.data).toString('utf8');
    throw new Error(`compression ZIP non gérée (${f.method})`);
  };
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unesc = (s) => s.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (_, e) => {
  if (e[0] !== '#') return ENT[e.toLowerCase()];
  return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
});
// <rPh> : lecture phonétique (furigana) à ignorer
const texts = (xml) => [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unesc(m[1])).join('');

function colIndex(ref) {
  const letters = /^([A-Z]+)/.exec(ref)?.[1] || 'A';
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/**
 * Lit un classeur .xlsx.
 * @returns {{ names: string[], sheet: (nameOrIndex) => any[][] }}
 */
export function readXlsx(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const get = unzip(buf);
  const shared = [];
  const sst = get('xl/sharedStrings.xml');
  if (sst) for (const m of sst.matchAll(/<si>([\s\S]*?)<\/si>/g)) shared.push(texts(m[1]));

  const wb = get('xl/workbook.xml') || '';
  const rels = get('xl/_rels/workbook.xml.rels') || '';
  const target = {};
  for (const m of rels.matchAll(/<Relationship\b([^>]*)\/?>/g)) {
    const id = /\bId="([^"]+)"/.exec(m[1])?.[1], t = /\bTarget="([^"]+)"/.exec(m[1])?.[1];
    if (id && t) target[id] = t.startsWith('/') ? t.slice(1) : 'xl/' + t.replace(/^\.\//, '');
  }
  const sheets = [...wb.matchAll(/<sheet\b([^>]*)\/?>/g)].map((m) => ({
    name: unesc(/\bname="([^"]*)"/.exec(m[1])?.[1] || ''),
    path: target[/\br:id="([^"]+)"/.exec(m[1])?.[1]],
  }));

  const cache = {};
  function sheet(which) {
    const s = typeof which === 'number' ? sheets[which] : sheets.find((x) => x.name === which);
    if (!s || !s.path) throw new Error(`feuille Excel introuvable : ${which}`);
    if (cache[s.path]) return cache[s.path];
    const xml = get(s.path) || '';
    const rows = [];
    for (const rm of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
      const r = Number(/\br="(\d+)"/.exec(rm[1])?.[1] || rows.length + 1) - 1;
      const row = [];
      for (const cm of rm[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = cm[1], body = cm[2] || '';
        const ref = /\br="([A-Z]+\d+)"/.exec(attrs)?.[1];
        const t = /\bt="([^"]+)"/.exec(attrs)?.[1] || 'n';
        const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
        let val = null;
        if (t === 's') val = v === undefined ? null : shared[Number(v)] ?? null;
        else if (t === 'inlineStr') val = texts(body);
        else if (t === 'str' || t === 'e') val = v === undefined ? null : unesc(v);
        else if (t === 'b') val = v === '1';
        else val = v === undefined || v === '' ? null : Number(v);
        row[ref ? colIndex(ref) : row.length] = val;
      }
      rows[r] = row;
    }
    for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
    return (cache[s.path] = rows);
  }
  return { names: sheets.map((s) => s.name), sheet };
}

// Numéro de série Excel (système 1900) → 'YYYY-MM-DD'
export function excelDate(serial) {
  if (typeof serial !== 'number' || !Number.isFinite(serial)) return null;
  const ms = Math.round((serial - 25569) * 86400000);
  return new Date(ms).toISOString().slice(0, 10);
}
