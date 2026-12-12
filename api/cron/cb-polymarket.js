// ════════════════════════════════════════════════════════════════
//  GET /api/cron/cb-polymarket — Probabilités Polymarket → cb_meeting_probs (+ historique horaire) (1×/heure)
//
//  Appelé par les Cron Jobs Vercel (vercel.json), qui envoient
//  « Authorization: Bearer <CRON_SECRET> ». Le compte admin peut aussi
//  le déclencher à la main (bouton « Lancer la collecte » dans Modifier).
//  Écrit uniquement dans les tables du terminal, jamais de suppression.
// ════════════════════════════════════════════════════════════════
import { supabaseAdmin, isCronRequest, getUserFromReq, logFetch } from '../_lib/server.js';
import { runPolymarket } from '../_lib/cb-jobs.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  if (!isCronRequest(req)) {
    const auth = await getUserFromReq(req);
    if (auth.error) return res.status(auth.status).json({ error: auth.error });
    if (!auth.isAdmin) return res.status(403).json({ error: 'Accès refusé' });
  }

  try {
    const result = await runPolymarket({ sb: supabaseAdmin });
    const n = (result.updated || result.meetings || []).length;
    const status = result.errors.length ? (n ? 'partial' : 'error') : 'ok';
    await logFetch('cb-polymarket', status, n, result.errors.join(' | ') || null);
    console.log('[cron/cb-polymarket]', status, JSON.stringify(result));
    return res.status(status === 'error' ? 502 : 200).json({ ok: status !== 'error', status, ...result });
  } catch (e) {
    console.error('[cron/cb-polymarket] échec', e);
    await logFetch('cb-polymarket', 'error', 0, e.message);
    return res.status(500).json({ ok: false, error: e.message });
  }
}
