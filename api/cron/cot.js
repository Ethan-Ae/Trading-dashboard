// ════════════════════════════════════════════════════════════════
//  GET /api/cron/cot — Rapports COT de la CFTC → cot_reports (samedi 08:00 UTC)
//
//  Appelé par les Cron Jobs Vercel (vercel.json), qui envoient
//  « Authorization: Bearer <CRON_SECRET> ». Le compte admin peut aussi
//  le déclencher à la main (bouton « ↻ COT » de la page COT).
//  Écrit uniquement dans cot_reports (upsert), jamais de suppression.
//  Si la CFTC ne répond pas : rien n'est écrit, la page garde les
//  dernières données ; l'erreur est journalisée dans data_fetch_log.
// ════════════════════════════════════════════════════════════════
import { supabaseAdmin, isCronRequest, getUserFromReq, logFetch } from '../_lib/server.js';
import { runCot } from '../_lib/cot-jobs.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  if (!isCronRequest(req)) {
    const auth = await getUserFromReq(req);
    if (auth.error) return res.status(auth.status).json({ error: auth.error });
    if (!auth.isAdmin) return res.status(403).json({ error: 'Accès refusé' });
  }

  try {
    const result = await runCot({ sb: supabaseAdmin });
    const n = result.legacy + result.tff;
    const status = result.errors.length ? (n ? 'partial' : 'error') : 'ok';
    await logFetch('cot', status, n, result.errors.join(' | ') || null);
    console.log('[cron/cot]', status, JSON.stringify(result));
    return res.status(status === 'error' ? 502 : 200).json({ ok: status !== 'error', status, ...result });
  } catch (e) {
    console.error('[cron/cot] échec', e);
    await logFetch('cot', 'error', 0, e.message);
    return res.status(500).json({ ok: false, error: e.message });
  }
}
