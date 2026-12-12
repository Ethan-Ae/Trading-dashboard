// ════════════════════════════════════════════════════════════════
//  /api/admin/central-banks
//
//  GET  (Authorization: Bearer <access_token>)
//       → { admin: true|false }  — sert à afficher le bouton « Modifier »
//       (admin : + sources, l'état de chaque source lors de la dernière collecte)
//  POST (Authorization: Bearer <access_token>)
//       Body : { currency, rate, last_change_bps, last_change_date,
//                next_meeting, bias, manual_override }
//       → { ok: true, row }
//
//  Sécurité :
//   1) Le token Supabase est vérifié CÔTÉ SERVEUR (auth.getUser).
//   2) L'email du compte doit être celui de l'admin — sinon 403.
//   3) L'écriture se fait avec la service_role key (variable d'env Vercel
//      SUPABASE_SERVICE_ROLE_KEY, jamais envoyée au navigateur).
//   4) N'écrit QUE dans la table central_banks, uniquement pour les 8
//      devises connues, avec validation de chaque champ.
// ════════════════════════════════════════════════════════════════

import { supabaseAdmin, getUserFromReq, getSetting } from '../_lib/server.js';
import { SOURCES_KEY } from '../_lib/cb-jobs.js';

// Devises autorisées → nom de la banque enregistré
const BANKS = {
  USD: 'Fed', EUR: 'BCE', GBP: 'BoE', JPY: 'BoJ',
  CHF: 'BNS', CAD: 'BoC', AUD: 'RBA', NZD: 'RBNZ',
};
const BIASES = ['hausse', 'pause', 'baisse'];
const COLS = 'currency, bank, rate, rate_upper, rate_as_of, rate_source, rate_source_url, last_change_date, last_change_bps, next_meeting, bias, manual_override, updated_at';
const COLS_NO_URL = COLS.replace(' rate_source_url,', '');   // tant que la migration 005 n'est pas passée

// Validation : renvoie { value } ou { error }
function numOrNull(v, { min, max, integer }) {
  if (v === null || v === undefined || v === '') return { value: null };
  const n = Number(v);
  if (!Number.isFinite(n)) return { error: 'nombre invalide' };
  if (integer && !Number.isInteger(n)) return { error: 'entier attendu' };
  if (n < min || n > max) return { error: `hors limites (${min} à ${max})` };
  return { value: n };
}
function dateOrNull(v) {
  if (v === null || v === undefined || v === '') return { value: null };
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return { error: 'date invalide (AAAA-MM-JJ)' };
  const d = new Date(v + 'T00:00:00Z');
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) return { error: 'date invalide' };
  return { value: v };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const auth = await getUserFromReq(req);
    if (auth.error) return res.status(auth.status).json({ error: auth.error });

    // GET : indique seulement si le compte connecté est admin
    if (req.method === 'GET') {
      if (!auth.isAdmin) return res.status(200).json({ admin: false });
      return res.status(200).json({ admin: true, sources: (await getSetting(SOURCES_KEY, {})) || {} });
    }

    if (!auth.isAdmin) return res.status(403).json({ error: 'Accès refusé' });

    const body = req.body || {};
    const currency = String(body.currency || '').toUpperCase();
    if (!BANKS[currency]) return res.status(400).json({ error: 'Devise inconnue' });

    const rate  = numOrNull(body.rate,            { min: -10,   max: 100,  integer: false });
    const bps   = numOrNull(body.last_change_bps, { min: -2000, max: 2000, integer: true  });
    const lcd   = dateOrNull(body.last_change_date);
    const next  = dateOrNull(body.next_meeting);
    const bias  = (body.bias === null || body.bias === undefined || body.bias === '')
      ? { value: null }
      : (BIASES.includes(body.bias) ? { value: body.bias } : { error: 'biais invalide' });

    const errs = { rate, last_change_bps: bps, last_change_date: lcd, next_meeting: next, bias };
    for (const [k, r] of Object.entries(errs)) {
      if (r.error) return res.status(400).json({ error: `${k} : ${r.error}` });
    }

    // manual_override : true = les collectes automatiques ne touchent plus cette banque
    const mo = body.manual_override;
    if (mo !== undefined && typeof mo !== 'boolean') return res.status(400).json({ error: 'manual_override : booléen attendu' });

    const row = {
      currency,
      bank: BANKS[currency],
      rate: rate.value,
      rate_upper: null,                                   // saisie manuelle : taux unique
      rate_as_of: new Date().toISOString().slice(0, 10),
      rate_source: 'manual',
      rate_source_url: null,
      manual_override: mo === true,
      last_change_bps: bps.value,
      last_change_date: lcd.value,
      next_meeting: next.value,
      bias: bias.value,
      updated_at: new Date().toISOString(),
    };

    // Upsert sur la clé primaire currency : met à jour la ligne de cette
    // banque (ou la crée si elle n'existe pas encore). Aucune autre table touchée.
    let { data, error } = await supabaseAdmin
      .from('central_banks')
      .upsert(row, { onConflict: 'currency' })
      .select(COLS)
      .single();
    if (error && /rate_source_url/.test(error.message || '')) {
      const { rate_source_url, ...rest } = row;
      ({ data, error } = await supabaseAdmin
        .from('central_banks').upsert(rest, { onConflict: 'currency' }).select(COLS_NO_URL).single());
    }

    if (error) {
      console.error('[admin/central-banks] upsert échec', error);
      return res.status(500).json({ error: 'Écriture impossible', details: error.message });
    }
    console.log('[admin/central-banks] mis à jour', currency, 'par', auth.user.id);
    return res.status(200).json({ ok: true, row: data });
  } catch (e) {
    console.error('[admin/central-banks] erreur', e);
    return res.status(500).json({ error: 'Erreur serveur' });
  }
}
