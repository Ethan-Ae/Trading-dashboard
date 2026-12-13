-- ═════════════════════════════════════════════════════════════════════════════
--  Migration 008 — « Macro par pays » : sources officielles + date de publication
-- ═════════════════════════════════════════════════════════════════════════════
--  À coller dans Supabase → SQL Editor → Run (APRÈS 002 à 007).
--
--  ✅ AUCUNE PERTE DE DONNÉES :
--     - ADD COLUMN IF NOT EXISTS sur macro_series et macro_observations
--       (colonnes vides au départ, remplies par la collecte automatique) ;
--     - CREATE UNIQUE INDEX IF NOT EXISTS (series_key, NULL pour les lignes existantes) ;
--     - SEUL point qui n'est pas un « ADD » : la contrainte CHECK sur
--       macro_series.source (liste des sources autorisées) est remplacée par
--       une liste ÉLARGIE qui contient toujours 'dbnomics' et 'fred'.
--       Aucune ligne n'est modifiée ni supprimée : toute ligne existante
--       respecte encore la nouvelle contrainte.
--     Aucun DROP TABLE / DROP COLUMN / DELETE / TRUNCATE / UPDATE / RENAME.
--     Ré-exécutable sans risque.
--
--  ─── CONTRÔLE AVANT / APRÈS (chiffres identiques attendus) ──────────────────
--  SELECT
--    (SELECT count(*) FROM public.trades)             AS trades_total,
--    (SELECT coalesce(sum(pg_column_size(screenshots)),0) FROM public.trades) AS screenshots_octets,
--    (SELECT count(*) FROM public.subscriptions)      AS subscriptions_total,
--    (SELECT count(*) FROM public.user_preferences)   AS user_preferences_total,
--    (SELECT count(*) FROM public.macro_series)       AS macro_series_total,
--    (SELECT count(*) FROM public.macro_observations) AS macro_observations_total,
--    (SELECT count(*) FROM public.macro_scores)       AS macro_scores_total;
--
--  (Les 7 chiffres doivent être IDENTIQUES avant et après la migration. Les
--   deux compteurs macro_* augmenteront ensuite, à la 1re collecte.)
--
--  Vérifications (après) :
--  SELECT table_name, column_name, data_type FROM information_schema.columns
--   WHERE table_schema = 'public'
--     AND table_name IN ('macro_series', 'macro_observations')
--   ORDER BY table_name, ordinal_position;
--
--  SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint
--   WHERE conrelid = 'public.macro_series'::regclass AND contype = 'c';
-- ═════════════════════════════════════════════════════════════════════════════

BEGIN;

-- ─── 1. Nouvelles colonnes de macro_series (définition des lignes affichées) ─
ALTER TABLE public.macro_series ADD COLUMN IF NOT EXISTS series_key     text;      -- ex. « USD.cpi » (clé stable côté code)
ALTER TABLE public.macro_series ADD COLUMN IF NOT EXISTS name_en        text;      -- libellé anglais (name = français)
ALTER TABLE public.macro_series ADD COLUMN IF NOT EXISTS unit           text;      -- '%', 'pts', 'k', 'idx'
ALTER TABLE public.macro_series ADD COLUMN IF NOT EXISTS transform      text;      -- level, yoy, qoq, diff, diff3
ALTER TABLE public.macro_series ADD COLUMN IF NOT EXISTS good           smallint;  -- 1 hausse favorable, -1 baisse, 0 neutre
ALTER TABLE public.macro_series ADD COLUMN IF NOT EXISTS source_url     text;      -- page officielle (lien « Source »)
ALTER TABLE public.macro_series ADD COLUMN IF NOT EXISTS citation       text;      -- organisme à citer
ALTER TABLE public.macro_series ADD COLUMN IF NOT EXISTS sort_order     integer;
ALTER TABLE public.macro_series ADD COLUMN IF NOT EXISTS active         boolean NOT NULL DEFAULT true;
ALTER TABLE public.macro_series ADD COLUMN IF NOT EXISTS source_version text;      -- version du fichier source (évite de le retélécharger)

CREATE UNIQUE INDEX IF NOT EXISTS macro_series_series_key_uq ON public.macro_series (series_key);

-- ─── 2. Nouvelles colonnes de macro_observations ────────────────────────────
-- released_at   : date/heure de publication officielle quand la source la donne
-- first_seen_at : 1re fois que la collecte a vu la valeur (sinon NULL : reprise d'historique)
ALTER TABLE public.macro_observations ADD COLUMN IF NOT EXISTS released_at   timestamptz;
ALTER TABLE public.macro_observations ADD COLUMN IF NOT EXISTS first_seen_at timestamptz;

-- ─── 3. Sources autorisées : liste élargie (contient toujours dbnomics, fred) ─
DO $$
DECLARE
  c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
     WHERE conrelid = 'public.macro_series'::regclass AND contype = 'c'
       AND pg_get_constraintdef(oid) ILIKE '%source%'
       AND pg_get_constraintdef(oid) NOT ILIKE '%category%'
  LOOP
    EXECUTE format('ALTER TABLE public.macro_series DROP CONSTRAINT %I', c.conname);
  END LOOP;
END
$$;

ALTER TABLE public.macro_series ADD CONSTRAINT macro_series_source_check CHECK (source IN (
  'dbnomics', 'fred',                                   -- valeurs d'origine (conservées)
  'bls', 'bea', 'census', 'fed',                        -- États-Unis
  'eurostat', 'ecfin',                                  -- zone euro
  'ons',                                                -- Royaume-Uni
  'estat', 'esri', 'meti', 'boj', 'cao',                -- Japon
  'bfs', 'seco',                                        -- Suisse
  'statcan',                                            -- Canada
  'abs',                                                -- Australie
  'statsnz', 'rbnz',                                    -- Nouvelle-Zélande
  'oecd'
));

COMMIT;
