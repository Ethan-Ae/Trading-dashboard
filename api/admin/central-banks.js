// ════════════════════════════════════════════════════════════════
//  /api/admin/central-banks
//
//  GET  (Authorization: Bearer <access_token>)
//       → { admin: true|false }  — sert à afficher le bouton « Modifier »
//  POST (Authorization: Bearer <access_token>)
//       Body : { currency, rate, last_change_bps, last_change_date,
//                next_meeting, bias }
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

import { createClient } from '@supabase/supabase-js';

const supabaseAdmin = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } }
);

// Compte autorisé (vérifié uniquement ici, côté serveur)
const ADMIN_EMAIL = 'ethan.aeby08@outlook.com';

// Devises autorisées → nom de la banque enregistré
const BANKS = {
  USD: 'Fed', EUR: 'BCE', GBP: 'BoE', JPY: 'BoJ',
  CHF: 'BNS', CAD: 'BoC', AUD: 'RBA', NZD: 'RBNZ',
};
const BIASES = ['hausse', 'pause', 'baisse'];
const COLS = 'currency, bank, rate, last_change_date, last_change_bps, next_meeting, bias, updated_at';

function bearer(req) {
  const h = req.headers.authorization || req.headers.Authorization || '';
  const m = /^Bearer\s+(.+)$/i.exec(h);
  return m ? m[1].trim() : null;
}

async function getAdminUser(req) {
  const token = bearer(req);
  if (!token) return { status: 401, error: 'Token manquant' };
  const { data, error } = await supabaseAdmin.auth.getUser(token);
  const user = data?.user;
  if (error || !user) return { status: 401, error: 'Token invalide' };
  const isAdmin = (user.email || '').trim().toLowerCase() === ADMIN_EMAIL;
  return { user, isAdmin };
}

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
    const auth = await getAdminUser(req);
    if (auth.error) return res.status(auth.status).json({ error: auth.error });

    // GET : indique seulement si le compte connecté est admin
    if (req.method === 'GET') return res.status(200).json({ admin: auth.isAdmin });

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

    const row = {
      currency,
      bank: BANKS[currency],
      rate: rate.value,
      last_change_bps: bps.value,
      last_change_date: lcd.value,
      next_meeting: next.value,
      bias: bias.value,
      updated_at: new Date().toISOString(),
    };

    // Upsert sur la clé primaire currency : met à jour la ligne de cette
    // banque (ou la crée si elle n'existe pas encore). Aucune autre table touchée.
    const { data, error } = await supabaseAdmin
      .from('central_banks')
      .upsert(row, { onConflict: 'currency' })
      .select(COLS)
      .single();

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
