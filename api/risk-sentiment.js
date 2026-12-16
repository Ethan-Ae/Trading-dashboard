// ════════════════════════════════════════════════════════════════
//  /api/risk-sentiment — « Climat de marché » (indicateur maison, données BCE)
//
//  GET  (Authorization: Bearer <access_token>)
//       → { allowed, admin, public, hist: [{ d, s }], last: { score_date, score, details, computed_at } }
//       ?check=1 → { allowed, admin, public } seulement
//  POST (admin uniquement) Body : { public: true|false }
//       → ouvre / ferme la carte aux clients (app_settings.risk_sentiment_public)
//
//  Accès : compte admin, OU tout compte connecté si risk_sentiment_public
//  vaut true. risk_scores n'a pas de policy de lecture (migration 012) :
//  lisible UNIQUEMENT par ce point d'entrée (service role).
// ════════════════════════════════════════════════════════════════
import { supabaseAdmin, getUserFromReq, getSetting } from './_lib/server.js';

export const PUBLIC_KEY = 'risk_sentiment_public';
const DAYS = 400;   // ~1 an affiché + la variation sur 1 semaine

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const auth = await getUserFromReq(req);
    if (auth.error) return res.status(auth.status).json({ error: auth.error });

    if (req.method === 'POST') {
      if (!auth.isAdmin) return res.status(403).json({ error: 'Accès refusé' });
      const pub = (req.body || {}).public;
      if (typeof pub !== 'boolean') return res.status(400).json({ error: 'public (booléen) requis' });
      const { error } = await supabaseAdmin.from('app_settings')
        .upsert({ key: PUBLIC_KEY, value: pub, updated_at: new Date().toISOString() }, { onConflict: 'key' });
      if (error) return res.status(500).json({ error: 'Écriture impossible', details: error.message });
      console.log('[risk-sentiment]', PUBLIC_KEY, '=', pub, 'par', auth.user.id);
      return res.status(200).json({ ok: true, public: pub });
    }

    const isPublic = (await getSetting(PUBLIC_KEY, false)) === true;
    const allowed = auth.isAdmin || isPublic;
    const head = { allowed, admin: auth.isAdmin, public: isPublic };
    if (!allowed || req.query?.check === '1') return res.status(200).json(head);

    const since = new Date(Date.now() - DAYS * 86400000).toISOString().slice(0, 10);
    const { data: rows, error } = await supabaseAdmin.from('risk_scores')
      .select('score_date, score').gte('score_date', since).order('score_date', { ascending: true }).limit(1000);
    if (error) throw new Error(error.message);
    const { data: last, error: e2 } = await supabaseAdmin.from('risk_scores')
      .select('score_date, score, details, computed_at').order('score_date', { ascending: false }).limit(1).maybeSingle();
    if (e2) throw new Error(e2.message);

    return res.status(200).json({ ...head, hist: (rows || []).map((r) => ({ d: r.score_date, s: Number(r.score) })), last: last || null });
  } catch (e) {
    console.error('[risk-sentiment] échec', e);
    return res.status(500).json({ error: 'Lecture impossible', details: e.message });
  }
}
