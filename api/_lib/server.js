// ════════════════════════════════════════════════════════════════
//  Utilitaires serveur partagés (fichier préfixé « _ » : Vercel ne le
//  déploie PAS comme fonction, il est seulement importé).
// ════════════════════════════════════════════════════════════════
import { createClient } from '@supabase/supabase-js';

// Client admin Supabase — service_role (variable d'env Vercel, jamais
// envoyée au navigateur). Bypasse la RLS : à n'utiliser que côté serveur.
export const supabaseAdmin = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } }
);

// Seul compte admin (vérifié uniquement côté serveur)
export const ADMIN_EMAIL = 'ethan.aeby08@outlook.com';

export function bearer(req) {
  const h = req.headers.authorization || req.headers.Authorization || '';
  const m = /^Bearer\s+(.+)$/i.exec(h);
  return m ? m[1].trim() : null;
}

// Vérifie le token Supabase du navigateur → { user, isAdmin } ou { status, error }
export async function getUserFromReq(req) {
  const token = bearer(req);
  if (!token) return { status: 401, error: 'Token manquant' };
  const { data, error } = await supabaseAdmin.auth.getUser(token);
  const user = data?.user;
  if (error || !user) return { status: 401, error: 'Token invalide' };
  const isAdmin = (user.email || '').trim().toLowerCase() === ADMIN_EMAIL;
  return { user, isAdmin };
}

// Appel par le planificateur Vercel (Authorization: Bearer <CRON_SECRET>)
export function isCronRequest(req) {
  const secret = process.env.CRON_SECRET;
  return !!secret && bearer(req) === secret;
}

// Réglages applicatifs (table app_settings, service role uniquement)
export async function getSetting(key, fallback = null) {
  const { data, error } = await supabaseAdmin
    .from('app_settings').select('value').eq('key', key).maybeSingle();
  if (error || !data) return fallback;
  return data.value;
}

// Journal des collectes (table data_fetch_log). Ne fait jamais échouer l'appelant.
export async function logFetch(job, status, rows, error) {
  try {
    await supabaseAdmin.from('data_fetch_log').insert({
      job, status, rows: rows ?? null, error: error ? String(error).slice(0, 2000) : null,
    });
  } catch (e) {
    console.error('[logFetch] échec', e);
  }
}
