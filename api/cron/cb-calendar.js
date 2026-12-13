// ════════════════════════════════════════════════════════════════
//  GET /api/cron/cb-calendar — Calendriers officiels des réunions → cb_meetings (1×/mois)
//
//  Appelé par les Cron Jobs Vercel (vercel.json, le 1er du mois à 06:10 UTC),
//  qui envoient « Authorization: Bearer <CRON_SECRET> ». Le compte admin peut
//  aussi le lancer à la main (bouton « ↻ Calendrier » dans Modifier).
//  Insertion seulement : aucune suppression, aucune date écrasée.
//  Alertes (banque sans réunion à venir, date absente) → data_fetch_log.
// ════════════════════════════════════════════════════════════════
import { supabaseAdmin, isCronRequest, getUserFromReq, logFetch } from '../_lib/server.js';
import { runCalendar } from '../_lib/cb-calendar.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  if (!isCronRequest(req)) {
    const auth = await getUserFromReq(req);
    if (auth.error) return res.status(auth.status).json({ error: auth.error });
    if (!auth.isAdmin) return res.status(403).json({ error: 'Accès refusé' });
  }

  try {
    const result = await runCalendar({ sb: supabaseAdmin });
    // NZD bloqué mais annonce RSS lue : attendu, ne rend pas la collecte « partielle »
    const errs = result.errors.filter((e) => !(result.rbnz_rss && e.startsWith('NZD :')));
    const status = errs.length ? (errs.length >= 7 ? 'error' : 'partial') : (result.guard.length || result.missing.length ? 'alert' : 'ok');
    const msg = [...result.alerts, ...result.errors].join(' | ') || null;
    await logFetch('cb-calendar', status, result.meetings.length, msg);
    console.log('[cron/cb-calendar]', status, JSON.stringify(result));
    return res.status(status === 'error' ? 502 : 200).json({ ok: status !== 'error', status, ...result });
  } catch (e) {
    console.error('[cron/cb-calendar] échec', e);
    await logFetch('cb-calendar', 'error', 0, e.message);
    return res.status(500).json({ ok: false, error: e.message });
  }
}
