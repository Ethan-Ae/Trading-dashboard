-- ═════════════════════════════════════════════════════════════════════════════
--  Migration 002 — Terminal « Marchés » (tables macro / COT / banques centrales)
-- ═════════════════════════════════════════════════════════════════════════════
--  À coller dans Supabase → SQL Editor → Run.
--
--  ✅ STRICTEMENT ADDITIVE : uniquement CREATE TABLE IF NOT EXISTS,
--     ADD COLUMN IF NOT EXISTS (colonnes nullables, sans défaut → aucune
--     réécriture des lignes existantes), CREATE INDEX IF NOT EXISTS, RLS et
--     policies sur les NOUVELLES tables. Aucun DROP / DELETE / TRUNCATE /
--     ALTER COLUMN / RENAME. Ré-exécutable sans risque (idempotente).
--
--  ─── CONTRÔLE AVANT / APRÈS ──────────────────────────────────────────────────
--  Lance cette requête AVANT la migration, note les 4 chiffres, puis relance-la
--  APRÈS : ils doivent être IDENTIQUES.
--
--  SELECT
--    (SELECT count(*) FROM public.trades)                                   AS trades_total,
--    (SELECT count(*) FROM public.trades t
--       WHERE t.screenshots IS NOT NULL
--         AND jsonb_typeof(t.screenshots::jsonb) = 'object'
--         AND EXISTS (SELECT 1 FROM jsonb_each(t.screenshots::jsonb) e
--                     WHERE e.value NOT IN ('null'::jsonb, '[]'::jsonb, '""'::jsonb, '{}'::jsonb))
--    )                                                                      AS trades_avec_screenshots,
--    (SELECT coalesce(sum(pg_column_size(screenshots)), 0) FROM public.trades) AS screenshots_octets,
--    (SELECT count(*) FROM public.subscriptions)                            AS subscriptions_total;
--
--  (trades_avec_screenshots = trades dont au moins une étape — prelevel, mgmt,
--   close… — contient une image ; screenshots_octets = poids total des images.)
-- ═════════════════════════════════════════════════════════════════════════════

BEGIN;

-- ─── 1. Séries macro (définition des indicateurs suivis) ─────────────────────
CREATE TABLE IF NOT EXISTS public.macro_series (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  currency         text        NOT NULL,                       -- ex. USD, EUR, JPY
  category         text        NOT NULL
                   CHECK (category IN ('inflation', 'emploi', 'croissance', 'sentiment')),
  name             text        NOT NULL,                       -- ex. « CPI a/a »
  source           text        NOT NULL
                   CHECK (source IN ('dbnomics', 'fred')),
  source_code      text        NOT NULL,                       -- code de la série chez la source
  frequency        text,                                       -- ex. M, Q, W
  higher_is_better boolean     NOT NULL DEFAULT true,
  weight           numeric     NOT NULL DEFAULT 1,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source, source_code)                                 -- évite les doublons de séries
);

-- ─── 2. Observations (valeurs datées de chaque série) ────────────────────────
CREATE TABLE IF NOT EXISTS public.macro_observations (
  series_id   bigint      NOT NULL REFERENCES public.macro_series (id),  -- pas de cascade
  period_date date        NOT NULL,
  value       numeric,
  fetched_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (series_id, period_date)                         -- unique (series_id, period_date)
);

-- ─── 3. Scores macro par devise ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.macro_scores (
  currency    text    NOT NULL,
  score_date  date    NOT NULL,
  inflation   numeric,
  emploi      numeric,
  croissance  numeric,
  sentiment   numeric,
  total       numeric,
  PRIMARY KEY (currency, score_date)                           -- unique (currency, score_date)
);

-- ─── 4. Rapports COT (positionnement non-commercial) ─────────────────────────
CREATE TABLE IF NOT EXISTS public.cot_reports (
  report_date    date   NOT NULL,
  currency       text   NOT NULL,
  noncomm_long   bigint,
  noncomm_short  bigint,
  net            bigint,
  change_week    bigint,
  open_interest  bigint,
  PRIMARY KEY (report_date, currency)                          -- unique (report_date, currency)
);

-- ─── 5. Banques centrales ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.central_banks (
  currency          text PRIMARY KEY,                          -- unique
  bank              text NOT NULL,                             -- ex. Fed, BCE, BNS
  rate              numeric,                                   -- taux directeur en %
  last_change_date  date,
  last_change_bps   integer,                                   -- ex. -25, +50
  next_meeting      date,
  bias              text CHECK (bias IN ('hausse', 'pause', 'baisse')),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

-- ─── 6. Journal des collectes de données ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.data_fetch_log (
  id      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  job     text        NOT NULL,                                -- ex. 'cot', 'fred', 'dbnomics'
  ran_at  timestamptz NOT NULL DEFAULT now(),
  status  text,                                                -- ex. 'ok', 'error'
  rows    integer,                                             -- lignes écrites
  error   text
);

-- ─── 7. Index (lectures fréquentes) ──────────────────────────────────────────
CREATE INDEX IF NOT EXISTS macro_series_currency_idx      ON public.macro_series (currency, category);
CREATE INDEX IF NOT EXISTS macro_scores_date_idx          ON public.macro_scores (score_date DESC);
CREATE INDEX IF NOT EXISTS cot_reports_currency_date_idx  ON public.cot_reports (currency, report_date DESC);
CREATE INDEX IF NOT EXISTS data_fetch_log_job_ran_idx     ON public.data_fetch_log (job, ran_at DESC);

-- ─── 8. Colonnes ajoutées aux tables existantes (nullables, sans défaut) ─────
ALTER TABLE public.trades        ADD COLUMN IF NOT EXISTS macro_snapshot jsonb;
ALTER TABLE public.subscriptions ADD COLUMN IF NOT EXISTS plan text;

-- ─── 9. Sécurité : RLS sur les 6 nouvelles tables ────────────────────────────
--  Lecture : utilisateurs connectés uniquement (rôle « authenticated »).
--  Écriture : AUCUNE policy → interdite à anon / authenticated ;
--             seule la service_role (qui bypasse la RLS) peut écrire.
ALTER TABLE public.macro_series       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.macro_observations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.macro_scores       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cot_reports        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.central_banks      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.data_fetch_log     ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON public.macro_series, public.macro_observations, public.macro_scores,
                public.cot_reports, public.central_banks, public.data_fetch_log
  TO authenticated;
GRANT ALL ON public.macro_series, public.macro_observations, public.macro_scores,
             public.cot_reports, public.central_banks, public.data_fetch_log
  TO service_role;

-- CREATE POLICY n'a pas de « IF NOT EXISTS » : on vérifie d'abord dans pg_policies
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['macro_series', 'macro_observations', 'macro_scores',
                             'cot_reports', 'central_banks', 'data_fetch_log']
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = tbl
        AND policyname = tbl || '_select_authenticated'
    ) THEN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (true)',
        tbl || '_select_authenticated', tbl
      );
    END IF;
  END LOOP;
END
$$;

COMMIT;
