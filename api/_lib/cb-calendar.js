// ════════════════════════════════════════════════════════════════
//  Calendrier OFFICIEL des réunions des banques centrales (cron mensuel)
//
//   USD  Fed   fomccalendars.htm           (dates « tentative » jusqu'à la réunion précédente)
//   EUR  BCE   calendrier du Conseil des gouverneurs (« monetary policy meeting … Day 2 »)
//   GBP  BoE   upcoming-mpc-dates          (« YYYY confirmed dates »)
//   JPY  BoJ   mpmsche_minu                (tableau « Date of MPM »)
//   CHF  BNS   event-schedule              (« Monetary policy assessment of … »)
//   CAD  BoC   key-interest-rate           (« Schedule for YYYY »)
//   AUD  RBA   board-meeting-schedules     (tableau « Monetary Policy Board »)
//        (page bloquée aux robots par le pare-feu de la BoC → sinon le flux RSS
//         officiel « Upcoming events » : titres « Interest Rate Announcement… »)
//   NZD  RBNZ  page du calendrier (souvent bloquée aux robots) → sinon le flux
//              RSS officiel signale les annonces de nouvelles dates (alerte admin).
//
//  Règles d'écriture (cb_meetings, cb_meeting_changes, app_settings) :
//   - INSERTION seulement (ON CONFLICT DO NOTHING) : jamais de suppression,
//     une date existante n'est jamais écrasée ;
//   - Fed : passage « tentative » → confirmée (seul ce drapeau change) + trace ;
//   - date officiellement déplacée : l'ancienne ligne est CONSERVÉE et marquée
//     superseded_by = nouvelle date, + trace dans cb_meeting_changes.
//     Uniquement si : même nombre de réunions futures dans l'année (échange
//     1 pour 1), date stockée absente de la source, nouvelle date ≤ 45 jours.
//     Sinon : aucune modification, simple alerte.
// ════════════════════════════════════════════════════════════════

export const CAL_STATE_KEY = 'cb_calendar_state';
const UA = 'Mozilla/5.0 (compatible; rates-dashboard/1.0)';
const DAY = 86400000;
export const GUARD_DAYS = { USD: 60, EUR: 60, GBP: 60, JPY: 60, CHF: 100, CAD: 60, AUD: 60, NZD: 60 };
const MOVE_MAX_DAYS = 45;

export const CAL_URLS = {
  USD: 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm',
  EUR: 'https://www.ecb.europa.eu/press/calendars/mgcgc/html/index.en.html',
  GBP: 'https://www.bankofengland.co.uk/monetary-policy/upcoming-mpc-dates',
  JPY: 'https://www.boj.or.jp/en/mopo/mpmsche_minu/index.htm',
  CHF: 'https://www.snb.ch/en/services-events/digital-services/event-schedule',
  CAD: 'https://www.bankofcanada.ca/core-functions/monetary-policy/key-interest-rate/',
  AUD: 'https://www.rba.gov.au/schedules-events/board-meeting-schedules.html',
  NZD: 'https://www.rbnz.govt.nz/monetary-policy/about-monetary-policy/monetary-policy-decisions-schedule',
};
export const RBNZ_RSS = 'https://www.rbnz.govt.nz/feeds/news';
export const BOC_EVENTS_RSS = 'https://www.bankofcanada.ca/content_type/upcoming-events/feed/';

// ── Utilitaires ─────────────────────────────────────────────────────────────
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const MONTH_RE = '(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';
const pad = (n) => String(n).padStart(2, '0');
const mon = (s) => MONTHS[String(s).slice(0, 3).toLowerCase()];
function iso(y, m, d) {
  y = +y; m = +m; d = +d;
  if (!y || !m || !d) return null;
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;   // date impossible → ignorée
  return `${y}-${pad(m)}-${pad(d)}`;
}
const dayMs = (s) => Date.parse(s + 'T00:00:00Z');
const addDays = (s, n) => new Date(dayMs(s) + n * DAY).toISOString().slice(0, 10);

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', hellip: '…', thinsp: ' ', ensp: ' ', emsp: ' ' };
export function decodeEntities(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) ? String.fromCodePoint(n) : m; }
    return ENT[e.toLowerCase()] ?? m;
  });
}
export function htmlText(html) {
  const s = String(html)
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  return decodeEntities(s).replace(/[   ﻿]/g, ' ').replace(/\s+/g, ' ').trim();
}
const dash = '[-–—]';

async function fetchText(fetchImpl, url, timeoutMs = 20000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetchImpl(url, { signal: ctrl.signal, headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' } });
    if (!r.ok) { const e = new Error(`HTTP ${r.status}`); e.status = r.status; throw e; }
    return await r.text();
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('délai dépassé');
    throw e;
  } finally { clearTimeout(t); }
}

function uniq(list) {
  const seen = new Map();
  for (const m of list) if (m && m.date && !seen.has(m.date)) seen.set(m.date, m);
  return [...seen.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

// ── Analyseurs : HTML → [{ date, start|null, tentative }] (date = jour de l'annonce)
export function parseFed(html) {
  const t = htmlText(html);
  const out = [];
  const reYear = /(\d{4}) FOMC Meetings/g;
  const heads = [...t.matchAll(reYear)];
  heads.forEach((h, i) => {
    const year = +h[1];
    let end = i + 1 < heads.length ? heads[i + 1].index : t.length;
    for (const stop of ['Note:', 'Last Update', 'Back to Top']) { const k = t.indexOf(stop, h.index); if (k > 0 && k < end) end = k; }
    const block = t.slice(h.index, end);
    // « January 26-27 », « April 30-May 1 », « Jan/Feb 31-1 » (ancien format)
    const re = new RegExp(`${MONTH_RE}(?:\\/${MONTH_RE})?\\s+(\\d{1,2})\\s*${dash}\\s*(?:${MONTH_RE}\\s+)?(\\d{1,2})\\b`, 'g');
    for (const m of block.matchAll(re)) {
      const m1 = mon(m[1]), m2 = m[2] ? mon(m[2]) : (m[4] ? mon(m[4]) : m1);
      const d1 = +m[3], d2 = +m[5];
      if (d2 < d1 && m2 === m1) continue;                 // incohérent
      out.push({ date: iso(year, m2, d2), start: iso(year, m1, d1), tentative: true });
    }
  });
  // « A two-day meeting is scheduled for January 25-26, 2028. »
  for (const m of t.matchAll(new RegExp(`scheduled for ${MONTH_RE}\\s+(\\d{1,2})\\s*${dash}\\s*(?:${MONTH_RE}\\s+)?(\\d{1,2}),\\s*(\\d{4})`, 'g'))) {
    const m1 = mon(m[1]), m2 = m[3] ? mon(m[3]) : m1;
    out.push({ date: iso(m[5], m2, m[4]), start: iso(m[5], m1, m[2]), tentative: true });
  }
  return uniq(out.filter((x) => x.date && x.start));
}

export function parseEcb(html) {
  const t = htmlText(html);
  const out = [], starts = {};
  for (const m of t.matchAll(/(\d{2})\/(\d{2})\/(\d{4}) Governing Council of the ECB: monetary policy meeting[^()]{0,80}\(Day 1\)/g)) {
    const d = iso(m[3], m[2], m[1]); if (d) starts[d] = true;
  }
  for (const m of t.matchAll(/(\d{2})\/(\d{2})\/(\d{4}) Governing Council of the ECB: monetary policy meeting[^()]{0,80}\(Day 2\)/g)) {
    const d = iso(m[3], m[2], m[1]); if (!d) continue;
    const prev = addDays(d, -1);
    out.push({ date: d, start: starts[prev] ? prev : null, tentative: false });
  }
  return uniq(out);
}

export function parseBoe(html) {
  const t = htmlText(html);
  const out = [];
  const heads = [...t.matchAll(/(\d{4}) confirmed dates/g)];
  heads.forEach((h, i) => {
    const year = +h[1];
    let end = i + 1 < heads.length ? heads[i + 1].index : t.length;
    for (const stop of ['Current Bank Rate', 'provisional dates']) { const k = t.indexOf(stop, h.index); if (k > 0 && k < end) end = k; }
    const block = t.slice(h.index, end);
    for (const m of block.matchAll(new RegExp(`(?:Monday|Tuesday|Wednesday|Thursday|Friday)\\s+(\\d{1,2})\\s+${MONTH_RE}\\b`, 'g'))) {
      out.push({ date: iso(year, mon(m[2]), m[1]), start: null, tentative: false });
    }
  });
  return uniq(out);
}

export function parseBoj(html) {
  const t = htmlText(html);
  const out = [];
  const heads = [...t.matchAll(/(\d{4}) Table : \d{4} Date of MPM/g)];
  const wd = '\\((?:Mon|Tues?|Wed|Thurs?|Fri|Sat|Sun)\\.?\\)';
  heads.forEach((h, i) => {
    const year = +h[1];
    let end = i + 1 < heads.length ? heads[i + 1].index : t.length;
    const k = t.indexOf('Note:', h.index); if (k > 0 && k < end) end = k;
    const block = t.slice(h.index, end);
    // « Jan. 21 (Thurs.), 22 (Fri.) » ou « Apr. 30 (Thurs.), May 1 (Fri.) »
    const re = new RegExp(`${MONTH_RE}\\.?\\s+(\\d{1,2})\\s*${wd},\\s*(?:${MONTH_RE}\\.?\\s+)?(\\d{1,2})\\s*${wd}`, 'g');
    for (const m of block.matchAll(re)) {
      const m1 = mon(m[1]), m2 = m[3] ? mon(m[3]) : m1;
      out.push({ date: iso(year, m2, m[4]), start: iso(year, m1, m[2]), tentative: false });
    }
  });
  return uniq(out);
}

export function parseSnb(html) {
  const t = htmlText(html);
  const out = [];
  for (const m of t.matchAll(new RegExp(`Monetary policy assessment of (\\d{1,2}) ${MONTH_RE} (\\d{4})`, 'g'))) {
    out.push({ date: iso(m[3], mon(m[2]), m[1]), start: null, tentative: false });
  }
  return uniq(out);
}

export function parseBoc(html) {
  const t = htmlText(html);
  const out = [];
  const heads = [...t.matchAll(/Schedule for (\d{4})/g)];
  heads.forEach((h, i) => {
    const year = +h[1];
    const block = t.slice(h.index, i + 1 < heads.length ? heads[i + 1].index : Math.min(t.length, h.index + 2000));
    for (const m of block.matchAll(new RegExp(`${MONTH_RE}\\s+(\\d{1,2})\\s+Interest rate announcement`, 'g'))) {
      out.push({ date: iso(year, mon(m[1]), m[2]), start: null, tentative: false });
    }
  });
  return uniq(out);
}

export function parseRba(html) {
  const out = [];
  for (const tb of String(html).matchAll(/<table[\s\S]*?<\/table>/gi)) {
    const cap = /Board meeting schedule\s+(\d{4})/i.exec(htmlText((/<caption[\s\S]*?<\/caption>/i.exec(tb[0]) || [''])[0]));
    if (!cap) continue;
    const year = +cap[1];
    for (const tr of tb[0].matchAll(/<tr[\s\S]*?<\/tr>/gi)) {
      const tds = [...tr[0].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((x) => htmlText(x[1]));
      const cell = tds[0];                                  // 1re colonne = Monetary Policy Board
      if (!cell) continue;
      // « 8–9 February », « 31 July–1 August », « 30 March »
      let m = new RegExp(`^(\\d{1,2})(?:\\s+${MONTH_RE})?\\s*${dash}\\s*(\\d{1,2})\\s+${MONTH_RE}$`).exec(cell);
      if (m) {
        const m2 = mon(m[4]), m1 = m[2] ? mon(m[2]) : m2;
        const y1 = m1 > m2 ? year - 1 : year;
        out.push({ date: iso(year, m2, m[3]), start: iso(y1, m1, m[1]), tentative: false });
        continue;
      }
      m = new RegExp(`^(\\d{1,2})\\s+${MONTH_RE}$`).exec(cell);
      if (m) out.push({ date: iso(year, mon(m[2]), m[1]), start: null, tentative: false });
    }
  }
  return uniq(out);
}

// RBNZ (format non vérifiable d'ici : page bloquée) → analyse prudente :
// une date n'est retenue que si « Monetary Policy Statement/Review » la suit de près.
export function parseRbnz(html) {
  const t = htmlText(html);
  const out = [];
  const re = new RegExp(`(?:Monday|Tuesday|Wednesday|Thursday|Friday)?\\s*(\\d{1,2})\\s+${MONTH_RE}\\s+(\\d{4})\\s*[|:–-]?\\s*(?:Monetary Policy (?:Statement|Review)|OCR|Official Cash Rate)`, 'g');
  for (const m of t.matchAll(re)) out.push({ date: iso(m[3], mon(m[2]), m[1]), start: null, tentative: false });
  return uniq(out);
}

export const PARSERS = { USD: parseFed, EUR: parseEcb, GBP: parseBoe, JPY: parseBoj, CHF: parseSnb, CAD: parseBoc, AUD: parseRba, NZD: parseRbnz };

// Flux RSS RBNZ : dernière annonce de dates de politique monétaire
export function parseRbnzRss(xml) {
  const items = [];
  for (const it of String(xml).matchAll(/<item>([\s\S]*?)<\/item>/gi)) {
    const g = (tag) => { const m = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i').exec(it[1]); return m ? decodeEntities(m[1].replace(/<!\[CDATA\[|\]\]>/g, '')).trim() : ''; };
    const title = g('title');
    if (!/\bdates\b/i.test(title) || !/(monetary policy|\bOCR\b)/i.test(title)) continue;
    const pub = Date.parse(g('pubDate'));
    items.push({ title, url: g('link'), date: Number.isFinite(pub) ? new Date(pub).toISOString() : null });
  }
  items.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return items[0] || null;
}

// Flux RSS BoC « Upcoming events » (~10 prochains événements) : annonces de taux
// seulement, date officielle lue dans <cb:occurrenceDate> (sinon <dc:date>).
export function parseBocEvents(xml) {
  const out = [];
  for (const it of String(xml).matchAll(/<item\b[\s\S]*?<\/item>/gi)) {
    const g = (tag) => { const m = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i').exec(it[0]); return m ? decodeEntities(m[1].replace(/<!\[CDATA\[|\]\]>/g, '')).trim() : ''; };
    if (!/^Interest Rate Announcement\b/i.test(g('title'))) continue;
    const d = /^(\d{4})-(\d{2})-(\d{2})/.exec(g('cb:occurrenceDate') || g('dc:date'));
    if (d) out.push({ date: iso(d[1], d[2], d[3]), start: null, tentative: false });
  }
  return uniq(out);
}

// ── Lecture de cb_meetings (tolère l'absence de la migration 007) ───────────
export async function readMeetings(sb, sinceIso) {
  let r = await sb.from('cb_meetings').select('currency, meeting_date, meeting_start, tentative, superseded_by, created_at')
    .gte('meeting_date', sinceIso).order('meeting_date');
  if (r.error && /superseded_by|column/i.test(r.error.message || '')) {
    r = await sb.from('cb_meetings').select('currency, meeting_date, meeting_start, tentative, created_at').gte('meeting_date', sinceIso).order('meeting_date');
    if (!r.error) return { rows: r.data || [], has007: false };
  }
  if (r.error) throw new Error('lecture cb_meetings : ' + r.error.message);
  return { rows: r.data || [], has007: true };
}
export const active = (rows) => rows.filter((m) => !m.superseded_by);

// Garde-fou : banques sans réunion connue dans les N prochains jours
export function guardAlerts(rows, todayIso) {
  const out = [];
  for (const cur of Object.keys(GUARD_DAYS)) {
    const lim = addDays(todayIso, GUARD_DAYS[cur]);
    const next = active(rows).find((m) => m.currency === cur && m.meeting_date >= todayIso);
    if (!next || next.meeting_date > lim) out.push({ currency: cur, days: GUARD_DAYS[cur], next: next ? next.meeting_date : null });
  }
  return out;
}

// ── Collecte ────────────────────────────────────────────────────────────────
export async function runCalendar({ sb, fetchImpl = fetch, now = new Date() }) {
  const today = now.toISOString().slice(0, 10);
  const nowIso = now.toISOString();
  const errors = [], added = [], confirmed = [], moved = [], missing = [];
  const banks = {};

  const { rows: stored, has007 } = await readMeetings(sb, addDays(today, -1));
  const storedBy = {};
  for (const m of stored) (storedBy[m.currency] ||= []).push(m);

  for (const cur of Object.keys(PARSERS)) {
    let url = CAL_URLS[cur];
    const st = { checked_at: nowIso, url };
    banks[cur] = st;
    let parsed = [], pageErr = null, fromFeed = false;
    try {
      parsed = PARSERS[cur](await fetchText(fetchImpl, url));
    } catch (e) { pageErr = e; }

    // BoC : page bloquée aux robots / illisible → flux RSS officiel « Upcoming events »
    if (cur === 'CAD' && (pageErr || !parsed.some((m) => m.date >= today))) {
      try {
        const ev = parseBocEvents(await fetchText(fetchImpl, BOC_EVENTS_RSS));
        if (ev.some((m) => m.date >= today)) {
          st.page_error = pageErr ? pageErr.message : 'aucune date lue';
          if (pageErr && pageErr.status) st.page_http = pageErr.status;
          url = BOC_EVENTS_RSS; st.url = url; st.source = 'rss';
          parsed = ev; pageErr = null; fromFeed = true;
        } else st.rss_error = 'aucune annonce de taux dans le flux';
      } catch (e) { st.rss_error = e.message; }
    }
    const rssNote = st.rss_error ? ` ; flux RSS : ${st.rss_error}` : '';

    if (pageErr) {
      st.error = pageErr.message + rssNote; if (pageErr.status) st.http = pageErr.status;
      st.blocked = pageErr.status === 403 || pageErr.status === 401 || pageErr.status === 429;
      errors.push(`${cur} : ${st.error}`);
      continue;
    }
    const future = parsed.filter((m) => m.date >= today);
    st.found = future.length;
    if (!future.length) { st.error = 'aucune date lue (page modifiée ?)' + rssNote; errors.push(`${cur} : aucune date lue${rssNote}`); continue; }

    // Fed : seule la prochaine réunion est confirmée (« tentative until confirmed at the meeting immediately preceding it »)
    if (cur === 'USD') future.forEach((m, i) => { m.tentative = i > 0; });

    const mine = active(storedBy[cur] || []).filter((m) => m.meeting_date >= today);
    const have = new Set((storedBy[cur] || []).map((m) => m.meeting_date));
    const officialSet = new Set(future.map((m) => m.date));

    // 1) Insertion des nouvelles dates (jamais d'écrasement)
    const fresh = future.filter((m) => !have.has(m.date)).map((m) => ({
      currency: cur, meeting_date: m.date, meeting_start: m.start, tentative: !!m.tentative, source_url: url,
      ...(has007 ? { last_seen_at: nowIso } : {}),
    }));
    if (fresh.length) {
      const { error } = await sb.from('cb_meetings').upsert(fresh, { onConflict: 'currency,meeting_date', ignoreDuplicates: true });
      if (error) { st.error = 'écriture : ' + error.message; errors.push(`${cur} : écriture ${error.message}`); continue; }
      fresh.forEach((f) => added.push(`${cur} ${f.meeting_date}`));
    }
    st.added = fresh.map((f) => f.meeting_date);

    if (has007) {
      // 2) Trace « vue dans la source officielle »
      const seen = mine.filter((m) => officialSet.has(m.meeting_date)).map((m) => m.meeting_date);
      if (seen.length) await sb.from('cb_meetings').update({ last_seen_at: nowIso }).eq('currency', cur).in('meeting_date', seen);

      // 3) Fed : tentative → confirmée (seul ce drapeau change) + trace
      if (cur === 'USD') {
        for (const m of mine) {
          const off = future.find((x) => x.date === m.meeting_date);
          if (m.tentative && off && !off.tentative) {
            const { error } = await sb.from('cb_meetings').update({ tentative: false }).eq('currency', cur).eq('meeting_date', m.meeting_date).eq('tentative', true);
            if (!error) {
              confirmed.push(`${cur} ${m.meeting_date}`);
              await sb.from('cb_meeting_changes').insert({ currency: cur, old_date: m.meeting_date, new_date: m.meeting_date, change: 'confirmed', source_url: url });
            }
          }
        }
      }

      // 4) Dates stockées absentes de la source officielle
      // (flux RSS BoC : fenêtre limitée aux dates qu'il couvre, l'annonce du jour peut en sortir)
      const gone = mine.filter((m) => !officialSet.has(m.meeting_date) && m.meeting_date <= future[future.length - 1].date
        && (!fromFeed || m.meeting_date >= future[0].date));
      const newOnes = future.filter((m) => !have.has(m.date));
      for (const g of gone) {
        const y = g.meeting_date.slice(0, 4);
        const storedYear = mine.filter((m) => m.meeting_date.slice(0, 4) === y).length;
        const officialYear = future.filter((m) => m.date.slice(0, 4) === y).length;
        const cand = newOnes
          .filter((n) => n.date.slice(0, 4) === y && Math.abs(dayMs(n.date) - dayMs(g.meeting_date)) <= MOVE_MAX_DAYS * DAY)
          .sort((a, b) => Math.abs(dayMs(a.date) - dayMs(g.meeting_date)) - Math.abs(dayMs(b.date) - dayMs(g.meeting_date)))[0];
        const stillFree = cand && !moved.some((x) => x.currency === cur && x.new_date === cand.date);
        // Échange 1 pour 1 : l'année compte autant de réunions avant et après
        if (cand && stillFree && storedYear === officialYear) {
          const { error } = await sb.from('cb_meetings').update({ superseded_by: cand.date, superseded_at: nowIso })
            .eq('currency', cur).eq('meeting_date', g.meeting_date).is('superseded_by', null);
          if (!error) {
            await sb.from('cb_meeting_changes').insert({ currency: cur, old_date: g.meeting_date, new_date: cand.date, change: 'moved', source_url: url });
            moved.push({ currency: cur, old_date: g.meeting_date, new_date: cand.date });
          }
        } else {
          missing.push({ currency: cur, date: g.meeting_date });
        }
      }
    }
  }

  // RBNZ : page bloquée / illisible → dernière annonce du flux RSS officiel
  let rbnzRss = null;
  if (banks.NZD && (banks.NZD.error)) {
    try { rbnzRss = parseRbnzRss(await fetchText(fetchImpl, RBNZ_RSS)); }
    catch (e) { errors.push(`NZD RSS : ${e.message}`); }
    banks.NZD.rss = rbnzRss;
  }

  // Garde-fou (après insertions)
  const { rows: after } = await readMeetings(sb, today);
  const guard = guardAlerts(after, today);

  const state = { checked_at: nowIso, banks, added, confirmed, moved, missing, guard, rbnz_rss: rbnzRss, has007 };
  await sb.from('app_settings').upsert({ key: CAL_STATE_KEY, value: state, updated_at: nowIso }, { onConflict: 'key' });

  const alerts = [
    ...guard.map((g) => `ALERTE ${g.currency} : aucune réunion connue dans les ${g.days} prochains jours`),
    ...missing.map((m) => `ALERTE ${m.currency} : ${m.date} absente de la source officielle`),
    ...moved.map((m) => `${m.currency} : ${m.old_date} déplacée au ${m.new_date}`),
  ];
  return { meetings: added, confirmed, moved, missing, guard, errors, alerts, rbnz_rss: rbnzRss };
}
