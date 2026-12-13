-- ═════════════════════════════════════════════════════════════════════════════
--  Migration 006 — COT : colonnes TFF (leveraged funds + asset managers)
-- ═════════════════════════════════════════════════════════════════════════════
--  À coller dans Supabase → SQL Editor → Run (APRÈS 002 à 005).
--
--  ✅ STRICTEMENT ADDITIVE : uniquement ADD COLUMN IF NOT EXISTS sur
--     public.cot_reports (colonnes vides au départ, remplies par la collecte
--     /api/cron/cot). Aucun DROP / DELETE / TRUNCATE / ALTER COLUMN / RENAME.
--     Ré-exécutable sans risque. La RLS existante de cot_reports (lecture :
--     utilisateurs connectés ; écriture : service role) couvre ces colonnes.
--
--  ─── CONTRÔLE AVANT / APRÈS (chiffres identiques attendus) ──────────────────
--  SELECT
--    (SELECT count(*) FROM public.trades)        AS trades_total,
--    (SELECT coalesce(sum(pg_column_size(screenshots)),0) FROM public.trades) AS screenshots_octets,
--    (SELECT count(*) FROM public.subscriptions) AS subscriptions_total,
--    (SELECT count(*) FROM public.cot_reports)   AS cot_reports_total;
--
--  Vérification des nouvelles colonnes (après) : 10 lignes attendues
--  SELECT column_name, data_type FROM information_schema.columns
--   WHERE table_schema = 'public' AND table_name = 'cot_reports'
--     AND column_name IN ('contract_code','lev_long','lev_short','lev_net','lev_change_week',
--                         'am_long','am_short','am_net','am_change_week','fetched_at');
-- ═════════════════════════════════════════════════════════════════════════════

BEGIN;

ALTER TABLE public.cot_reports ADD COLUMN IF NOT EXISTS contract_code   text;        -- code CFTC (ex. 099741)
-- TFF « Leveraged funds »
ALTER TABLE public.cot_reports ADD COLUMN IF NOT EXISTS lev_long        bigint;
ALTER TABLE public.cot_reports ADD COLUMN IF NOT EXISTS lev_short       bigint;
ALTER TABLE public.cot_reports ADD COLUMN IF NOT EXISTS lev_net         bigint;
ALTER TABLE public.cot_reports ADD COLUMN IF NOT EXISTS lev_change_week bigint;
-- TFF « Asset managers »
ALTER TABLE public.cot_reports ADD COLUMN IF NOT EXISTS am_long         bigint;
ALTER TABLE public.cot_reports ADD COLUMN IF NOT EXISTS am_short        bigint;
ALTER TABLE public.cot_reports ADD COLUMN IF NOT EXISTS am_net          bigint;
ALTER TABLE public.cot_reports ADD COLUMN IF NOT EXISTS am_change_week  bigint;
-- Horodatage de la dernière collecte de la ligne
ALTER TABLE public.cot_reports ADD COLUMN IF NOT EXISTS fetched_at      timestamptz;

COMMIT;
