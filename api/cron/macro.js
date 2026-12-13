// ════════════════════════════════════════════════════════════════
//  GET /api/cron/macro — Macro par pays → macro_series / macro_observations (1×/heure, :35)
//
//  Appelé par les Cron Jobs Vercel (vercel.json), qui envoient
//  « Authorization: Bearer <CRON_SECRET> ». Le compte admin peut aussi
//  le déclencher à la main (bouton « ⚙️ Admin » de la page Macro par pays) ;
//  ?force=1 ignore le créneau BLS (sans clé BLS : 25 requêtes / jour).
//  Sources : BLS, BEA, Census, Fed, Eurostat, ONS, StatCan, ABS, OFS (CHF,
//  fichiers Excel), Stats NZ (fichiers des publications, 10 s entre requêtes).
//  L'état de chaque source est gardé dans app_settings (alerte admin si une
//  source est en échec depuis plus de 3 h).
//  Écrit uniquement par upsert, jamais de suppression.
//  Après chaque collecte : recalcul complet des scores « Dynamique macro »
//  (macro_scores, journal 'macro-scores'). ?scores=1 (admin) : recalcul seul.
// ════════════════════════════════════════════════════════════════
import { supabaseAdmin, isCronRequest, getUserFromReq, logFetch } from '../_lib/server.js';
import { runMacro } from '../_lib/macro-jobs.js';
import { runScores } from '../_lib/macro-scores.js';
import { PENDING } from '../_lib/macro-catalog.js';

// Recalcul des scores : ne fait jamais échouer la collecte macro elle-même
async function scores() {
  try {
    const r = await runScores({ sb: supabaseAdmin });
    const miss = r.missing.filter((c) => !PENDING[c]);   // JPY : collecte pas encore branchée (attendu)
    await logFetch('macro-scores', miss.length ? 'partial' : 'ok', r.written,
      miss.length ? 'Sans données : ' + miss.join(', ') : null);
    return { ok: true, ...r };
  } catch (e) {
    console.error('[cron/macro] scores — échec', e);
    const hint = /details|computed_at/i.test(e.message) ? ' (migration 009 exécutée ?)' : '';
    await logFetch('macro-scores', 'error', 0, e.message + hint);
    return { ok: false, error: e.message + hint };
  }
}

// Durée max : 300 s (plan Pro), aussi déclarée dans vercel.json. Une collecte
// complète (8 devises, sources en parallèle) prend ~40 s ; Stats NZ est bornée à ~30 s.
export const config = { maxDuration: 300 };

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const cron = isCronRequest(req);
  if (!cron) {
    const auth = await getUserFromReq(req);
    if (auth.error) return res.status(auth.status).json({ error: auth.error });
    if (!auth.isAdmin) return res.status(403).json({ error: 'Accès refusé' });
  }

  if (!cron && req.query?.scores === '1') {
    const sc = await scores();
    return res.status(sc.ok ? 200 : 500).json(sc);
  }

  try {
    const force = !cron && (req.query?.force === '1');
    const result = await runMacro({ sb: supabaseAdmin, force });
    const done = result.series + result.unchanged;
    const status = result.errors.length ? (done ? 'partial' : 'error') : 'ok';
    await logFetch('macro', status, result.written, result.errors.join(' | ') || null);
    console.log('[cron/macro]', status, JSON.stringify(result));
    const sc = await scores();
    console.log('[cron/macro] scores', JSON.stringify(sc));
    return res.status(status === 'error' ? 502 : 200).json({ ok: status !== 'error', status, ...result, scores: sc });
  } catch (e) {
    console.error('[cron/macro] échec', e);
    const hint = /series_key|released_at|first_seen_at|source_check/i.test(e.message) ? ' (migration 008 exécutée ?)' : '';
    await logFetch('macro', 'error', 0, e.message + hint);
    // Les scores restent recalculables à partir des données déjà en base
    const sc = await scores();
    return res.status(500).json({ ok: false, error: e.message + hint, scores: sc });
  }
}
