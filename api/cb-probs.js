// ════════════════════════════════════════════════════════════════
//  /api/cb-probs — probabilités Polymarket des réunions de banques centrales
//
//  GET  (Authorization: Bearer <access_token>)
//       → { allowed, admin, public, probs: [...], overlay: { USD: {rate,…} } }
//       ?currency=USD&meeting=2027-01-27 → + history: [...] pour cette réunion
//  POST (admin uniquement) Body : { public: true|false }
//       → ouvre / ferme les probabilités aux clients (app_settings)
//
//  Accès aux données : compte admin, OU tout compte connecté si le réglage
//  polymarket_public vaut true (à activer après accord écrit de Polymarket).
//  Les tables de probabilités n'ont aucune policy RLS : elles ne sont
//  lisibles QUE par ce point d'entrée (service role).
// ════════════════════════════════════════════════════════════════
import { supabaseAdmin, getUserFromReq, getSetting } from './_lib/server.js';
import { BANKS, biasFromProbs, isoDay, OVERLAY_KEY } from './_lib/cb-jobs.js';

const PROB_COLS = 'currency, meeting_date, event_slug, p_cut50, p_cut25, p_hold, p_hike25, p_hike50, expected_bps, liquidity, volume, fetched_at';
const HIST_COLS = 'observed_at, p_cut50, p_cut25, p_hold, p_hike25, p_hike50, expected_bps, liquidity';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const auth = await getUserFromReq(req);
    if (auth.error) return res.status(auth.status).json({ error: auth.error });

    // ── POST : réglage d'ouverture aux clients (admin seulement) ──
    if (req.method === 'POST') {
      if (!auth.isAdmin) return res.status(403).json({ error: 'Accès refusé' });
      const pub = (req.body || {}).public;
      if (typeof pub !== 'boolean') return res.status(400).json({ error: 'public (booléen) requis' });
      const { error } = await supabaseAdmin.from('app_settings')
        .upsert({ key: 'polymarket_public', value: pub, updated_at: new Date().toISOString() }, { onConflict: 'key' });
      if (error) return res.status(500).json({ error: 'Écriture impossible', details: error.message });
      console.log('[cb-probs] polymarket_public =', pub, 'par', auth.user.id);
      return res.status(200).json({ ok: true, public: pub });
    }

    // ── GET ──
    const isPublic = (await getSetting('polymarket_public', false)) === true;
    const allowed = auth.isAdmin || isPublic;
    if (!allowed) return res.status(200).json({ allowed: false, admin: false, public: false, probs: [] });

    const from = isoDay(Date.now() - 86400000);
    const { data: probs, error } = await supabaseAdmin.from('cb_meeting_probs')
      .select(PROB_COLS).gte('meeting_date', from).order('meeting_date');
    if (error) return res.status(500).json({ error: 'Lecture impossible', details: error.message });

    const out = {
      allowed: true, admin: auth.isAdmin, public: isPublic,
      probs: (probs || []).map(p => ({ ...p, bias: biasFromProbs(p) })),
      // Taux corrigés par les décisions Polymarket résolues (même règle d'accès)
      overlay: (await getSetting(OVERLAY_KEY, {})) || {},
    };

    // Historique d'une réunion (au clic sur une banque)
    const cur = String(req.query?.currency || '').toUpperCase();
    const meeting = String(req.query?.meeting || '');
    if (cur || meeting) {
      if (!BANKS[cur] || !/^\d{4}-\d{2}-\d{2}$/.test(meeting)) return res.status(400).json({ error: 'currency / meeting invalides' });
      const { data: hist, error: e2 } = await supabaseAdmin.from('cb_meeting_probs_history')
        .select(HIST_COLS).eq('currency', cur).eq('meeting_date', meeting)
        .order('observed_at', { ascending: true }).limit(5000);
      if (e2) return res.status(500).json({ error: 'Lecture impossible', details: e2.message });
      out.history = hist || [];
    }
    return res.status(200).json(out);
  } catch (e) {
    console.error('[cb-probs] erreur', e);
    return res.status(500).json({ error: 'Erreur serveur' });
  }
}
