// ════════════════════════════════════════════════════════════════
//  GET /api/admin/alerts  (Authorization: Bearer <access_token>)
//   → { admin: false }  ou  { admin: true, alerts: [{ id, level, fr, en, url? }] }
//
//  Alertes calculées à la volée (lecture seule, aucune écriture) :
//   - banque sans réunion connue dans les 60 prochains jours (BNS : 100) ;
//   - RBNZ : page du calendrier bloquée + annonce RSS de nouvelles dates
//     plus récente que la dernière date NZD ajoutée ;
//   - calendrier illisible pour une banque, date absente de la source ;
//   - date de réunion officiellement déplacée (60 derniers jours) ;
//   - collecte en échec (dernier passage en erreur et aucune réussite
//     depuis 24 h — 7 jours pour le COT, 35 jours pour le calendrier ;
//     24 h pour la macro par pays) ;
//   - macro par pays : une source officielle en échec depuis plus de 3 h
//     (format changé, fichier déplacé, licence modifiée…), même si les
//     autres sources fonctionnent ;
//   - macro par pays : série refusée au catalogue (source non autorisée,
//     ligne refusée par la base) : immédiat, c'est une erreur de configuration.
//  Une alerte disparaît d'elle-même quand la cause est résolue.
// ════════════════════════════════════════════════════════════════
import { supabaseAdmin, getUserFromReq, getSetting } from '../_lib/server.js';
import { CAL_STATE_KEY, readMeetings, guardAlerts, active } from '../_lib/cb-calendar.js';
import { SOURCES_STATE_KEY, CATALOG_STATE } from '../_lib/macro-jobs.js';

const BANK = { USD: ['Fed', 'Fed'], EUR: ['BCE', 'ECB'], GBP: ['BoE', 'BoE'], JPY: ['BoJ', 'BoJ'], CHF: ['BNS', 'SNB'], CAD: ['BoC', 'BoC'], AUD: ['RBA', 'RBA'], NZD: ['RBNZ', 'RBNZ'] };
const JOBS = {
  'cb-rates':      { h: 24,      fr: 'Taux directeurs',       en: 'Policy rates' },
  'cb-polymarket': { h: 24,      fr: 'Probabilités Polymarket', en: 'Polymarket odds' },
  'cot':           { h: 24 * 7,  fr: 'COT (CFTC)',            en: 'COT (CFTC)' },
  'cb-calendar':   { h: 24 * 35, fr: 'Calendrier des réunions', en: 'Meeting calendar' },
  'macro':         { h: 24,      fr: 'Macro par pays',        en: 'Macro by country' },
  'macro-scores':  { h: 24,      fr: 'Dynamique macro (scores)', en: 'Macro dynamics (scores)' },
};
const OK = ['ok', 'partial', 'alert'];
const MACRO_SRC = { bls: 'BLS', bea: 'BEA', census: 'Census', fed: 'Fed (G.17)', eurostat: 'Eurostat', ons: 'ONS',
  statcan: 'Statistique Canada', abs: 'ABS', bfs: 'OFS', statsnz: 'Stats NZ', estat: 'e-Stat' };
const MACRO_GRACE_H = 3;

function fmtFr(d) { const [y, m, j] = d.split('-'); return `${j}/${m}/${y}`; }

export async function buildAlerts(sb, now = new Date()) {
  const today = now.toISOString().slice(0, 10);
  const alerts = [];

  // 1) Garde-fou calendrier (en direct)
  const { rows, has007 } = await readMeetings(sb, today);
  for (const g of guardAlerts(rows, today)) {
    const [bf, be] = BANK[g.currency];
    alerts.push({ id: `guard:${g.currency}:${g.next || 'none'}`, level: 'error',
      fr: `${bf} (${g.currency}) : aucune réunion connue dans les ${g.days} prochains jours` + (g.next ? ` (prochaine connue : ${fmtFr(g.next)})` : ''),
      en: `${be} (${g.currency}): no known meeting in the next ${g.days} days` + (g.next ? ` (next known: ${g.next})` : '') });
  }

  // 2) État du dernier passage du calendrier
  const st = (await getSetting(CAL_STATE_KEY, null)) || null;
  if (st && st.banks) {
    for (const [cur, b] of Object.entries(st.banks)) {
      if (!b.error) continue;
      const [bf, be] = BANK[cur] || [cur, cur];
      if (cur === 'NZD' && b.rss) {
        // Annonce RSS plus récente que la dernière date NZD ajoutée → nouvelles dates à reprendre
        const lastAdd = (rows || []).filter((m) => m.currency === 'NZD').reduce((mx, m) => (m.created_at > mx ? m.created_at : mx), '');
        if (b.rss.date && b.rss.date > lastAdd) {
          alerts.push({ id: `rbnz:${b.rss.date}`, level: 'warn', url: b.rss.url,
            fr: `RBNZ : nouvelles dates annoncées (« ${b.rss.title} ») — page du calendrier inaccessible aux robots`,
            en: `RBNZ: new dates announced ("${b.rss.title}") — calendar page blocks robots` });
        }
        continue;
      }
      alerts.push({ id: `cal:${cur}:${b.error}`, level: 'warn', url: b.url,
        fr: `Calendrier ${bf} illisible : ${b.error}`, en: `${be} calendar unreadable: ${b.error}` });
    }
    const act = new Set(active(rows).map((m) => `${m.currency}|${m.meeting_date}`));
    for (const m of st.missing || []) {
      if (!act.has(`${m.currency}|${m.date}`)) continue;            // résolu (passée ou remplacée)
      const [bf, be] = BANK[m.currency] || [m.currency, m.currency];
      alerts.push({ id: `missing:${m.currency}:${m.date}`, level: 'warn', url: (st.banks[m.currency] || {}).url,
        fr: `${bf} : la réunion du ${fmtFr(m.date)} n'apparaît plus dans le calendrier officiel (à vérifier)`,
        en: `${be}: the ${m.date} meeting no longer appears in the official calendar (please check)` });
    }
  }

  // 3) Dates déplacées (60 derniers jours)
  if (has007) {
    const since = new Date(now.getTime() - 60 * 86400000).toISOString();
    const { data } = await sb.from('cb_meeting_changes').select('currency, old_date, new_date, detected_at, source_url')
      .eq('change', 'moved').gte('detected_at', since).order('detected_at', { ascending: false });
    for (const c of data || []) {
      const [bf, be] = BANK[c.currency] || [c.currency, c.currency];
      alerts.push({ id: `moved:${c.currency}:${c.old_date}:${c.new_date}`, level: 'info', url: c.source_url,
        fr: `${bf} : réunion du ${fmtFr(c.old_date)} déplacée au ${fmtFr(c.new_date)} (source officielle)`,
        en: `${be}: ${c.old_date} meeting moved to ${c.new_date} (official source)` });
    }
  }

  // 4) Collectes en échec
  for (const [job, j] of Object.entries(JOBS)) {
    const [last, ok] = await Promise.all([
      sb.from('data_fetch_log').select('ran_at, status, error').eq('job', job).order('ran_at', { ascending: false }).limit(1),
      sb.from('data_fetch_log').select('ran_at').eq('job', job).in('status', OK).order('ran_at', { ascending: false }).limit(1),
    ]);
    const l = last.data && last.data[0];
    if (!l || l.status !== 'error') continue;
    const okAt = ok.data && ok.data[0] ? ok.data[0].ran_at : null;
    if (okAt && now - Date.parse(okAt) < j.h * 3600000) continue;
    alerts.push({ id: `job:${job}:${okAt || 'never'}`, level: 'error',
      fr: `Collecte « ${j.fr} » en échec depuis ${okAt ? 'le ' + new Date(okAt).toLocaleString('fr-FR', { timeZone: 'UTC' }) + ' UTC' : 'toujours'}` + (l.error ? ` : ${String(l.error).slice(0, 160)}` : ''),
      en: `"${j.en}" collection failing since ${okAt ? okAt.slice(0, 16).replace('T', ' ') + ' UTC' : 'always'}` + (l.error ? `: ${String(l.error).slice(0, 160)}` : '') });
  }
  // 5) Macro par pays : source en échec
  const ms = (await getSetting(SOURCES_STATE_KEY, null)) || {};
  for (const [src, st] of Object.entries(ms)) {
    if (!st || !st.error || !st.since) continue;
    if (src === CATALOG_STATE) {
      alerts.push({ id: `macro:${src}:${st.since}`, level: 'error',
        fr: `Macro par pays : séries refusées au catalogue, non collectées (${(st.series || []).join(', ')}) : ${String(st.error).slice(0, 160)}`,
        en: `Macro by country: series rejected by the catalog, not collected (${(st.series || []).join(', ')}): ${String(st.error).slice(0, 160)}` });
      continue;
    }
    if (now - Date.parse(st.since) < MACRO_GRACE_H * 3600000) continue;
    const name = MACRO_SRC[src] || src;
    const series = (st.series || []).join(', ');
    const since = new Date(st.since);
    alerts.push({ id: `macro:${src}:${st.since}`, level: 'error',
      fr: `Macro par pays : source ${name} en échec depuis le ${since.toLocaleString('fr-FR', { timeZone: 'UTC' })} UTC (${series}) : ${String(st.error).slice(0, 160)}`,
      en: `Macro by country: ${name} source failing since ${st.since.slice(0, 16).replace('T', ' ')} UTC (${series}): ${String(st.error).slice(0, 160)}` });
  }
  return alerts;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const auth = await getUserFromReq(req);
    if (auth.error) return res.status(auth.status).json({ error: auth.error });
    if (!auth.isAdmin) return res.status(200).json({ admin: false });
    const alerts = await buildAlerts(supabaseAdmin);
    return res.status(200).json({ admin: true, alerts });
  } catch (e) {
    console.error('[admin/alerts] erreur', e);
    return res.status(500).json({ error: 'Erreur serveur' });
  }
}
