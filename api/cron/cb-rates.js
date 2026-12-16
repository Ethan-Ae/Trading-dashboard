// ════════════════════════════════════════════════════════════════
//  GET /api/cron/cb-rates — Taux directeurs BIS + sources officielles → central_banks
//  (+ historique quotidien BIS → cb_rate_history) (1×/heure)
//
//  Appelé par les Cron Jobs Vercel (vercel.json), qui envoient
//  « Authorization: Bearer <CRON_SECRET> ». Le compte admin peut aussi
//  le déclencher à la main (bouton « Lancer la collecte » dans Modifier).
//  Écrit uniquement dans les tables du terminal, jamais de suppression.
// ════════════════════════════════════════════════════════════════
import { supabaseAdmin, isCronRequest, getUserFromReq, logFetch } from '../_lib/server.js';
import { runRates } from '../_lib/cb-jobs.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  if (!isCronRequest(req)) {
    const auth = await getUserFromReq(req);
    if (auth.error) return res.status(auth.status).json({ error: auth.error });
    if (!auth.isAdmin) return res.status(403).json({ error: 'Accès refusé' });
  }

  try {
    const result = await runRates({ sb: supabaseAdmin });
    const n = (result.updated || result.meetings || []).length;
    const status = result.errors.length ? (n ? 'partial' : 'error') : 'ok';
    // Erreurs d'historique (cb_rate_history) : notées, sans changer le statut
    const msg = [...result.errors, ...(result.history_errors || []).map(e => 'historique ' + e)].join(' | ') || null;
    await logFetch('cb-rates', status, n, msg);
    console.log('[cron/cb-rates]', status, JSON.stringify(result));
    return res.status(status === 'error' ? 502 : 200).json({ ok: status !== 'error', status, ...result });
  } catch (e) {
    console.error('[cron/cb-rates] échec', e);
    await logFetch('cb-rates', 'error', 0, e.message);
    return res.status(500).json({ ok: false, error: e.message });
  }
}
