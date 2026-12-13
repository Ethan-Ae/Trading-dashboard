// ════════════════════════════════════════════════════════════════
//  /api/macro-scores — scores « Dynamique macro » (macro_scores)
//
//  GET  (Authorization: Bearer <access_token>)
//       → { allowed, admin, public, hist, details, names }
//       ?check=1 → { allowed, admin, public } seulement (affichage du menu)
//  POST (admin uniquement) Body : { public: true|false }
//       → ouvre / ferme la page aux clients (app_settings.macro_dynamics_public)
//
//  Accès : compte admin, OU tout compte connecté si macro_dynamics_public
//  vaut true. macro_scores n'a plus de policy de lecture (migration 010) :
//  les scores ne sont lisibles QUE par ce point d'entrée (service role).
//  Lecture seule sur les données ; seule écriture : le réglage ci-dessus.
// ════════════════════════════════════════════════════════════════
import { supabaseAdmin, getUserFromReq, getSetting } from './_lib/server.js';

export const PUBLIC_KEY = 'macro_dynamics_public';
const MONTHS = 13;   // 12 mois affichés + la variation sur 1 mois du premier point
const PAGE = 1000;

function addMonths(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  const t = y * 12 + (m - 1) + n;
  const yy = Math.floor(t / 12), mm = (t % 12) + 1;
  const last = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
  return `${yy}-${String(mm).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

async function readAll(q) {
  const out = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await q().range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    out.push(...(data || []));
    if (!data || data.length < PAGE) return out;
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
      console.log('[macro-scores]', PUBLIC_KEY, '=', pub, 'par', auth.user.id);
      return res.status(200).json({ ok: true, public: pub });
    }

    // ── GET ──
    const isPublic = (await getSetting(PUBLIC_KEY, false)) === true;
    const allowed = auth.isAdmin || isPublic;
    const head = { allowed, admin: auth.isAdmin, public: isPublic };
    if (!allowed || req.query?.check === '1') return res.status(200).json(head);

    const since = addMonths(new Date().toISOString().slice(0, 10), -MONTHS);
    const hist = await readAll(() => supabaseAdmin.from('macro_scores')
      .select('currency, score_date, inflation, emploi, croissance, sentiment, total')
      .gte('score_date', since).order('currency', { ascending: true }).order('score_date', { ascending: true }));

    // Détail (z par série, poids) : dernière date de chaque devise et ~1 mois avant
    const byCur = {};
    for (const r of hist) (byCur[r.currency] ||= []).push(r);
    const dates = new Set();
    for (const rows of Object.values(byCur)) {
      const last = rows[rows.length - 1].score_date;
      dates.add(last);
      const target = addMonths(last, -1);
      for (let i = rows.length - 1; i >= 0; i--) if (rows[i].score_date <= target) { dates.add(rows[i].score_date); break; }
    }
    let details = [];
    if (dates.size) {
      const { data, error } = await supabaseAdmin.from('macro_scores')
        .select('currency, score_date, details').in('score_date', [...dates]);
      if (!error) details = data || [];   // colonne absente (migration 009) : page sans détail par série
    }
    const { data: names } = await supabaseAdmin.from('macro_series')
      .select('series_key, name, name_en, category, currency').not('series_key', 'is', null);

    return res.status(200).json({ ...head, hist, details, names: names || [] });
  } catch (e) {
    console.error('[macro-scores] échec', e);
    return res.status(500).json({ error: 'Lecture impossible', details: e.message });
  }
}
