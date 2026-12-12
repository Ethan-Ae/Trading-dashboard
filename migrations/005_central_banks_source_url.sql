-- ═════════════════════════════════════════════════════════════════════════════
--  Migration 005 — Lien vers la source officielle du taux directeur
-- ═════════════════════════════════════════════════════════════════════════════
--  À coller dans Supabase → SQL Editor → Run (APRÈS 002, 003 et 004).
--
--  ✅ STRICTEMENT ADDITIVE : une seule instruction, ADD COLUMN IF NOT EXISTS,
--     sur la table central_banks (colonne vide au départ, remplie par la
--     collecte automatique). Aucun DROP / DELETE / TRUNCATE / ALTER COLUMN /
--     RENAME. Ré-exécutable sans risque.
--
--  ─── CONTRÔLE AVANT / APRÈS (chiffres identiques attendus) ──────────────────
--  SELECT
--    (SELECT count(*) FROM public.trades)        AS trades_total,
--    (SELECT coalesce(sum(pg_column_size(screenshots)),0) FROM public.trades) AS screenshots_octets,
--    (SELECT count(*) FROM public.subscriptions) AS subscriptions_total,
--    (SELECT count(*) FROM public.central_banks) AS central_banks_total;
--
--  (Les 4 chiffres doivent être IDENTIQUES avant et après ; central_banks_total : 8.)
--
--  Vérification de la nouvelle colonne (après) :
--  SELECT column_name, data_type FROM information_schema.columns
--   WHERE table_schema = 'public' AND table_name = 'central_banks'
--     AND column_name = 'rate_source_url';
-- ═════════════════════════════════════════════════════════════════════════════

BEGIN;

-- URL de la source du taux affiché (communiqué officiel, données BCE ou BIS).
-- Lisible par les utilisateurs connectés via la policy SELECT existante de
-- central_banks ; écrite uniquement côté serveur (service role).
ALTER TABLE public.central_banks ADD COLUMN IF NOT EXISTS rate_source_url text;

COMMIT;
