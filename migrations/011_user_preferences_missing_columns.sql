-- ════════════════════════════════════════════════════════════════════════════
--  011 — user_preferences : colonnes attendues par le code mais absentes en base
--
--  Constat (prod, 13/12/2026) : le chargement des préférences échoue
--  (42703 « column user_preferences.checklist_required does not exist »)
--  → langue du compte non appliquée, sauvegardes des préférences bloquées
--  (anti-écrasement), notes mensuelles uniquement en local.
--
--  ✅ STRICTEMENT ADDITIVE : uniquement ADD COLUMN IF NOT EXISTS.
--     Aucun DROP / DELETE / TRUNCATE / UPDATE / ALTER COLUMN / contrainte /
--     politique. Aucune ligne existante modifiée : les colonnes avec défaut
--     reçoivent ce défaut, les autres restent NULL. Les politiques RLS
--     existantes de user_preferences couvrent automatiquement ces colonnes.
--
--  Choix des types (d'après index.html) :
--   checklist_required  boolean NOT NULL DEFAULT false
--       lu avec typeof === 'boolean' ; checklist pré-session désactivée par défaut
--   checklist_items     jsonb (NULL, sans défaut)
--       lu avec Array.isArray ; NULL → le code garde les 4 items par défaut
--       (un défaut '[]' viderait la liste de tous les comptes)
--   trade_limit_enabled boolean NOT NULL DEFAULT false
--       limite de trades mensuelle désactivée par défaut
--   trade_limit_monthly integer NOT NULL DEFAULT 20
--       lu avec parseInt, ≥ 1 ; défaut du code : 20
--   monthly_notes       jsonb (NULL, sans défaut)
--       objet { "AAAA-MM": "texte" } ; NULL → le code GARDE les notes du cache
--       local et les envoie à la prochaine modification. Un défaut '{}' serait
--       chargé comme un objet vide et REMPLACERAIT les notes locales.
--
--  ── Requête de contrôle : à exécuter AVANT et APRÈS (lecture seule) ─────────
--  Les 5 valeurs doivent être identiques avant et après.
--
--  SELECT
--    (SELECT count(*) FROM public.trades)                                          AS trades,
--    (SELECT coalesce(sum(octet_length(screenshots::text)), 0) FROM public.trades) AS screenshots_octets,
--    (SELECT count(*) FROM public.subscriptions)                                   AS subscriptions,
--    (SELECT count(*) FROM public.user_preferences)                                AS user_preferences,
--    (SELECT count(*) FROM auth.users)                                             AS auth_users;
--
--  ── Colonnes présentes : 0 ligne avant, 5 lignes après ─────────────────────
--
--  SELECT column_name, data_type, is_nullable, column_default
--  FROM information_schema.columns
--  WHERE table_schema = 'public' AND table_name = 'user_preferences'
--    AND column_name IN ('checklist_required', 'checklist_items',
--                        'trade_limit_enabled', 'trade_limit_monthly', 'monthly_notes')
--  ORDER BY column_name;
-- ════════════════════════════════════════════════════════════════════════════

BEGIN;

ALTER TABLE public.user_preferences ADD COLUMN IF NOT EXISTS checklist_required  boolean NOT NULL DEFAULT false;
ALTER TABLE public.user_preferences ADD COLUMN IF NOT EXISTS checklist_items     jsonb;
ALTER TABLE public.user_preferences ADD COLUMN IF NOT EXISTS trade_limit_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE public.user_preferences ADD COLUMN IF NOT EXISTS trade_limit_monthly integer NOT NULL DEFAULT 20;
ALTER TABLE public.user_preferences ADD COLUMN IF NOT EXISTS monthly_notes       jsonb;

COMMIT;

-- PostgREST recharge son cache de schéma automatiquement après un DDL sur
-- Supabase. Si l'API renvoie encore « column … does not exist » une minute
-- plus tard : NOTIFY pgrst, 'reload schema';
