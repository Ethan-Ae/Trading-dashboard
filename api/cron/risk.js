// ════════════════════════════════════════════════════════════════
//  GET /api/cron/risk — « Climat de marché » (indicateur maison)
//  → risk_observations (valeurs BCE) puis risk_scores (score calculé)
//
//  Appelé par les Cron Jobs Vercel (vercel.json, lun-ven 07:15 et 17:15 UTC),
//  qui envoient « Authorization: Bearer <CRON_SECRET> ». Le compte admin peut
//  aussi le déclencher à la main (bouton « ↻ Recalculer » de la carte) ;
//  ?full=1 (admin) relit tout l'historique BCE depuis 2017.
//  Écrit uniquement par upsert, jamais de suppression. Une série BCE en
//  échec n'empêche ni les autres ni le recalcul (journal 'risk').
//  Méthode : api/_lib/risk-sentiment.js. Aucun lien avec la Dynamique macro.
// ════════════════════════════════════════════════════════════════
import { supabaseAdmin, isCronRequest, getUserFromReq, logFetch } from '../_lib/server.js';
import { runRisk } from '../_lib/risk-sentiment.js';

export const config = { maxDuration: 120 };

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const cron = isCronRequest(req);
  if (!cron) {
    const auth = await getUserFromReq(req);
    if (auth.error) return res.status(auth.status).json({ error: auth.error });
    if (!auth.isAdmin) return res.status(403).json({ error: 'Accès refusé' });
  }

  try {
    const full = !cron && req.query?.full === '1';
    const r = await runRisk({ sb: supabaseAdmin, full });
    const status = r.errors.length ? (r.observations ? 'partial' : 'error') : 'ok';
    await logFetch('risk', status, r.scores, r.errors.join(' | ') || null);
    console.log('[cron/risk]', status, JSON.stringify(r));
    return res.status(status === 'error' && !r.last ? 502 : 200).json({ ok: !!r.last || status !== 'error', status, ...r });
  } catch (e) {
    console.error('[cron/risk] échec', e);
    const hint = /risk_(observations|scores)/i.test(e.message) ? ' (migration 012 exécutée ?)' : '';
    await logFetch('risk', 'error', 0, e.message + hint);
    return res.status(500).json({ ok: false, error: e.message + hint });
  }
}
