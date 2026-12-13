// ════════════════════════════════════════════════════════════════
//  GET /api/cron/macro — Macro par pays → macro_series / macro_observations (1×/heure, :35)
//
//  Appelé par les Cron Jobs Vercel (vercel.json), qui envoient
//  « Authorization: Bearer <CRON_SECRET> ». Le compte admin peut aussi
//  le déclencher à la main (bouton « ⚙️ Admin » de la page Macro par pays) ;
//  ?force=1 ignore le créneau BLS (sans clé BLS : 25 requêtes / jour).
//  Écrit uniquement par upsert, jamais de suppression.
// ════════════════════════════════════════════════════════════════
import { supabaseAdmin, isCronRequest, getUserFromReq, logFetch } from '../_lib/server.js';
import { runMacro } from '../_lib/macro-jobs.js';

export const config = { maxDuration: 60 };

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
    const force = !cron && (req.query?.force === '1');
    const result = await runMacro({ sb: supabaseAdmin, force });
    const done = result.series + result.unchanged;
    const status = result.errors.length ? (done ? 'partial' : 'error') : 'ok';
    await logFetch('macro', status, result.written, result.errors.join(' | ') || null);
    console.log('[cron/macro]', status, JSON.stringify(result));
    return res.status(status === 'error' ? 502 : 200).json({ ok: status !== 'error', status, ...result });
  } catch (e) {
    console.error('[cron/macro] échec', e);
    const hint = /series_key|released_at|first_seen_at|source_check/i.test(e.message) ? ' (migration 008 exécutée ?)' : '';
    await logFetch('macro', 'error', 0, e.message + hint);
    return res.status(500).json({ ok: false, error: e.message + hint });
  }
}
