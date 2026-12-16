-- ═════════════════════════════════════════════════════════════════════════════
--  Migration 012 — « Climat de marché » (indicateur maison risk-on / risk-off)
-- ═════════════════════════════════════════════════════════════════════════════
--  À coller dans Supabase → SQL Editor → Run (APRÈS 002 à 011).
--
--  ✅ STRICTEMENT ADDITIVE :
--     - 2 NOUVELLES tables (CREATE TABLE IF NOT EXISTS) : risk_observations
--       (valeurs brutes BCE) et risk_scores (score calculé par jour) ;
--     - RLS activée sur ces 2 tables, SANS policy de lecture : seules l'API
--       /api/risk-sentiment et le cron (service_role) y accèdent ;
--     - 1 réglage risk_sentiment_public = false dans app_settings
--       (ON CONFLICT DO NOTHING : une valeur déjà présente n'est pas écrasée).
--     Aucun DROP / DELETE / TRUNCATE / UPDATE / RENAME / ALTER de table
--     existante. Aucune autre table touchée. Ré-exécutable sans risque.
--
--  ─── MESURE AVANT / APRÈS (règle n°1 — chiffres IDENTIQUES attendus) ────────
--  SELECT
--    (SELECT count(*) FROM public.trades)                                        AS trades_total,
--    (SELECT coalesce(sum(octet_length(screenshots::text)), 0) FROM public.trades) AS captures_octets,
--    (SELECT count(*) FROM public.subscriptions)                                 AS subscriptions_total,
--    (SELECT count(*) FROM public.user_preferences)                              AS user_preferences_total,
--    (SELECT count(*) FROM auth.users)                                           AS comptes_total;
--
--  Lance-la AVANT, note les 5 chiffres, exécute la migration, relance-la APRÈS.
--  S'ils diffèrent : on s'arrête et on regarde ensemble.
--
--  Vérification (après) :
--  SELECT to_regclass('public.risk_observations'), to_regclass('public.risk_scores');
--  SELECT key, value FROM public.app_settings WHERE key = 'risk_sentiment_public';   → false
-- ═════════════════════════════════════════════════════════════════════════════

BEGIN;

-- ─── 1. Valeurs brutes (BCE : cours de référence, indices CISS) ─────────────
--  series_key : 'EXR.JPY', 'EXR.CHF', 'EXR.AUD', 'EXR.NZD', 'EXR.CAD',
--               'CISS.US', 'CISS.U2'  (valeur telle que publiée par la BCE)
CREATE TABLE IF NOT EXISTS public.risk_observations (
  series_key  text        NOT NULL,
  obs_date    date        NOT NULL,
  value       numeric     NOT NULL,
  fetched_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (series_key, obs_date)
);

-- ─── 2. Score calculé (−100 risk-off … +100 risk-on) ─────────────────────────
--  details : { c: { ciss_us: { v, z, s, w, d }, … }, miss: [...] }
CREATE TABLE IF NOT EXISTS public.risk_scores (
  score_date   date        PRIMARY KEY,
  score        numeric,
  details      jsonb,
  computed_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS risk_scores_date_idx ON public.risk_scores (score_date DESC);

-- Sécurité : aucune policy → illisible pour anon / authenticated.
ALTER TABLE public.risk_observations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.risk_scores       ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.risk_observations, public.risk_scores TO service_role;

-- ─── 3. Réservé à l'admin par défaut ────────────────────────────────────────
INSERT INTO public.app_settings (key, value) VALUES ('risk_sentiment_public', 'false'::jsonb)
ON CONFLICT (key) DO NOTHING;

COMMIT;
