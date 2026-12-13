// Outils communs aux lecteurs « Macro par pays » (HTTP, nombres, périodes)

const UA = 'rates-dashboard/1.0 (macro data; official open-data APIs)';

export async function http(url, { method = 'GET', headers = {}, body, timeoutMs = 25000, as = 'json' } = {}) {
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

export const num = (v) => {
  if (v === null || v === undefined) return null;
  const n = Number(String(v).replace(/,/g, '').trim());
  return String(v).trim() === '' || !Number.isFinite(n) ? null : n;
};
export const pad = (n) => String(n).padStart(2, '0');
// 'YYYY-MM', 'YYYY-Qn', 'YYYY-MM-DD' → 'YYYY-MM-01'
export function periodDate(p) {
  const s = String(p || '').trim();
  let m = /^(\d{4})-?Q([1-4])$/.exec(s);
  if (m) return `${m[1]}-${pad((+m[2] - 1) * 3 + 1)}-01`;
  m = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(s);
  if (m) return `${m[1]}-${m[2]}-01`;
  return null;
}
export const MONTHS = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };

export function startYear(years = 7) { return new Date().getUTCFullYear() - years; }

// Heure locale de Toronto (StatCan « 2026-12-04T08:30 ») → ISO UTC
export function torontoIso(local) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(local || '');
  if (!m) return null;
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Toronto', hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(guess));
  const g = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const asLocal = Date.UTC(+g.year, +g.month - 1, +g.day, +g.hour % 24, +g.minute);
  return new Date(guess + (guess - asLocal)).toISOString();
}

export const sortPts = (pts) => pts.filter((p) => p.date && p.value !== null).sort((a, b) => a.date.localeCompare(b.date));
