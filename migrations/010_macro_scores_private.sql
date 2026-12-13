-- ═════════════════════════════════════════════════════════════════════════════
--  Migration 010 — « Dynamique macro » réservée au compte admin par défaut
-- ═════════════════════════════════════════════════════════════════════════════
--  À coller dans Supabase → SQL Editor → Run (APRÈS 002 à 009).
--
--  ✅ AUCUNE PERTE DE DONNÉES :
--     - retire la policy de LECTURE DIRECTE de macro_scores par les comptes
--       connectés (macro_scores_select_authenticated, créée par la 002).
--       Aucune ligne n'est touchée : seul un droit de lecture disparaît.
--       Les scores ne passent plus que par l'API /api/macro-scores, qui
--       vérifie côté serveur le compte admin ou le réglage
--       macro_dynamics_public (même logique que Polymarket / polymarket_public) ;
--     - ajoute le réglage macro_dynamics_public = false dans app_settings
--       (ON CONFLICT DO NOTHING : une valeur déjà présente n'est pas écrasée).
--     Aucun DROP TABLE / DROP COLUMN / DELETE / TRUNCATE / UPDATE.
--     Aucune autre table touchée. Ré-exécutable sans risque.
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
--  (Les 8 chiffres doivent être IDENTIQUES avant et après. Les compteurs
--   macro_* peuvent ensuite augmenter avec la collecte horaire.)
--
--  Vérifications (après) :
--  SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'macro_scores';
--    → aucune ligne
--  SELECT key, value FROM public.app_settings WHERE key = 'macro_dynamics_public';
--    → false
-- ═════════════════════════════════════════════════════════════════════════════

BEGIN;

DROP POLICY IF EXISTS macro_scores_select_authenticated ON public.macro_scores;

INSERT INTO public.app_settings (key, value) VALUES ('macro_dynamics_public', 'false'::jsonb)
ON CONFLICT (key) DO NOTHING;

COMMIT;
