-- ═════════════════════════════════════════════════════════════════════════════
--  Migration 009 — « Dynamique macro » : détail des scores dans macro_scores
-- ═════════════════════════════════════════════════════════════════════════════
--  À coller dans Supabase → SQL Editor → Run (APRÈS 002 à 008).
--
--  ✅ AUCUNE PERTE DE DONNÉES — migration 100 % additive :
--     - 2 colonnes ajoutées (ADD COLUMN IF NOT EXISTS, nullables, sans défaut)
--       à macro_scores, table créée par la migration 002 (déjà protégée par la
--       RLS : lecture par les utilisateurs connectés, écriture service_role) ;
--     - 1 index (CREATE INDEX IF NOT EXISTS).
--     Aucun DROP / DELETE / TRUNCATE / UPDATE / RENAME / ALTER de contrainte.
--     Aucune autre table touchée. Ré-exécutable sans risque.
--
--  macro_scores reste une table CALCULÉE : la collecte /api/cron/macro la
--  remplit par upsert (currency, score_date), sans jamais supprimer de ligne.
--
--  ─── CONTRÔLE AVANT / APRÈS (chiffres identiques attendus) ──────────────────
--  SELECT
--    (SELECT count(*) FROM public.trades)             AS trades_total,
--    (SELECT coalesce(sum(pg_column_size(screenshots)),0) FROM public.trades) AS screenshots_octets,
--    (SELECT count(*) FROM public.subscriptions)      AS subscriptions_total,
--    (SELECT count(*) FROM public.user_preferences)   AS user_preferences_total,
--    (SELECT count(*) FROM auth.users)                AS comptes_total,
--    (SELECT count(*) FROM public.macro_series)       AS macro_series_total,
--    (SELECT count(*) FROM public.macro_observations) AS macro_observations_total,
--    (SELECT count(*) FROM public.macro_scores)       AS macro_scores_total;
--
--  (Les 8 chiffres doivent être IDENTIQUES avant et après la migration.
--   macro_scores_total augmentera ensuite, au 1er calcul : ~8 700 lignes =
--   7 devises × 3 ans de scores quotidiens ; macro_observations continue de
--   croître avec la collecte horaire.)
--
--  Vérification (après) :
--  SELECT column_name, data_type FROM information_schema.columns
--   WHERE table_schema = 'public' AND table_name = 'macro_scores'
--   ORDER BY ordinal_position;
-- ═════════════════════════════════════════════════════════════════════════════

BEGIN;

-- details : { z: { "USD.cpi": 1.23, … },          z-score de chaque série (−3…+3, signe déjà inversé pour le chômage)
--             w: { inflation: 0.3, … },           poids réellement appliqués (somme = 1)
--             miss: ["sentiment"] }               catégories absentes (poids réparti sur les autres)
ALTER TABLE public.macro_scores ADD COLUMN IF NOT EXISTS details     jsonb;
ALTER TABLE public.macro_scores ADD COLUMN IF NOT EXISTS computed_at timestamptz;

CREATE INDEX IF NOT EXISTS macro_scores_currency_date_idx ON public.macro_scores (currency, score_date DESC);

COMMIT;
