// ════════════════════════════════════════════════════════════════
//  /api/seasonality — saisonnalité des paires FX (taux de référence BCE)
//
//  GET  (Authorization: Bearer <access_token>)
//       → { allowed, admin, public, data, stale, fetchedAt }
//       ?check=1 → { allowed, admin, public } seulement (affichage du menu)
//  POST (admin uniquement) Body : { public: true|false }
//       → ouvre / ferme la page aux clients (app_settings.seasonality_public)
//
//  Accès : compte admin, OU tout compte connecté si seasonality_public vaut
//  true (réservé à l'admin par défaut, même si la licence BCE permet l'usage
//  commercial). Aucune table : les cours sont relus à la BCE et le calcul est
//  gardé en mémoire 6 h. Si la BCE ne répond pas, on renvoie la dernière copie
//  en mémoire (stale: true), sinon une erreur 502 — seule cette page est
//  touchée. Seule écriture en base : le réglage ci-dessus (+ data_fetch_log).
// ════════════════════════════════════════════════════════════════
import { supabaseAdmin, getUserFromReq, getSetting, logFetch } from './_lib/server.js';
import {
  ECB_MONTHLY_URL, ECB_DAILY_URL, fetchEcb, parseEcbCsv, parseEurofxrefXml, computeSeasonality,
} from './_lib/seasonality.js';

export const PUBLIC_KEY = 'seasonality_public';
const TTL = 6 * 3600 * 1000;
let cache = null;        // { at, data } — par instance de fonction
let pending = null;      // un seul rechargement à la fois

async function rebuild() {
  // Cours de fin de mois (obligatoire) et cours du jour (facultatif), en parallèle
  const [mRes, dRes] = await Promise.allSettled([
    fetchEcb(ECB_MONTHLY_URL, 25000),
    fetchEcb(ECB_DAILY_URL, 8000),
  ]);
  if (mRes.status !== 'fulfilled') throw new Error('Cours mensuels BCE : ' + (mRes.reason?.message || 'échec'));
  const daily = dRes.status === 'fulfilled' ? parseEurofxrefXml(dRes.value) : {};
  const data = computeSeasonality(parseEcbCsv(mRes.value), daily, new Date().toISOString().slice(0, 10));
  const warn = dRes.status === 'fulfilled' ? null : 'Cours du jour BCE : ' + (dRes.reason?.message || 'échec');
  await logFetch('ecb-fx', warn ? 'partial' : 'ok', Object.keys(data.pairs).length, warn);
  return data;
}

async function getData() {
  if (cache && Date.now() - cache.at < TTL) return { data: cache.data, at: cache.at, stale: false };
  try {
    pending ||= rebuild().finally(() => { pending = null; });
    const data = await pending;
    cache = { at: Date.now(), data };
    return { data, at: cache.at, stale: false };
  } catch (e) {
    console.error('[seasonality] BCE indisponible', e);
    await logFetch('ecb-fx', 'error', 0, e.message);
    if (cache) return { data: cache.data, at: cache.at, stale: true };
    throw e;
  }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const auth = await getUserFromReq(req);
    if (auth.error) return res.status(auth.status).json({ error: auth.error });

    // ── POST : ouverture aux clients (admin seulement) ──
    if (req.method === 'POST') {
      if (!auth.isAdmin) return res.status(403).json({ error: 'Accès refusé' });
      const pub = (req.body || {}).public;
      if (typeof pub !== 'boolean') return res.status(400).json({ error: 'public (booléen) requis' });
      const { error } = await supabaseAdmin.from('app_settings')
        .upsert({ key: PUBLIC_KEY, value: pub, updated_at: new Date().toISOString() }, { onConflict: 'key' });
      if (error) return res.status(500).json({ error: 'Écriture impossible', details: error.message });
      console.log('[seasonality]', PUBLIC_KEY, '=', pub, 'par', auth.user.id);
      return res.status(200).json({ ok: true, public: pub });
    }

    // ── GET ──
    const isPublic = (await getSetting(PUBLIC_KEY, false)) === true;
    const allowed = auth.isAdmin || isPublic;
    const head = { allowed, admin: auth.isAdmin, public: isPublic };
    if (!allowed || req.query?.check === '1') return res.status(200).json(head);

    try {
      const r = await getData();
      return res.status(200).json({ ...head, data: r.data, stale: r.stale, fetchedAt: new Date(r.at).toISOString() });
    } catch (e) {
      return res.status(502).json({ ...head, error: 'Source BCE momentanément indisponible' });
    }
  } catch (e) {
    console.error('[seasonality] échec', e);
    return res.status(500).json({ error: 'Erreur serveur' });
  }
}
