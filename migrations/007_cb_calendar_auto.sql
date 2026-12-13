-- ═════════════════════════════════════════════════════════════════════════════
--  Migration 007 — Calendrier automatique des réunions (trace des changements)
-- ═════════════════════════════════════════════════════════════════════════════
--  À coller dans Supabase → SQL Editor → Run (APRÈS 002 à 006).
--
--  ✅ STRICTEMENT ADDITIVE : ADD COLUMN IF NOT EXISTS sur cb_meetings (colonnes
--     vides au départ), CREATE TABLE IF NOT EXISTS + RLS sur la NOUVELLE table
--     cb_meeting_changes. Aucun DROP / DELETE / TRUNCATE / ALTER COLUMN /
--     RENAME / UPDATE. Ré-exécutable sans risque.
--
--  ─── CONTRÔLE AVANT / APRÈS (chiffres identiques attendus) ──────────────────
--  SELECT
--    (SELECT count(*) FROM public.trades)        AS trades_total,
--    (SELECT coalesce(sum(pg_column_size(screenshots)),0) FROM public.trades) AS screenshots_octets,
--    (SELECT count(*) FROM public.subscriptions) AS subscriptions_total,
--    (SELECT count(*) FROM public.cb_meetings)   AS cb_meetings_total,
--    (SELECT count(*) FROM public.cot_reports)   AS cot_reports_total;
--
--  Vérification (après) : 3 colonnes + 1 table
--  SELECT column_name FROM information_schema.columns
--   WHERE table_schema = 'public' AND table_name = 'cb_meetings'
--     AND column_name IN ('superseded_by', 'superseded_at', 'last_seen_at');
--  SELECT to_regclass('public.cb_meeting_changes');
-- ═════════════════════════════════════════════════════════════════════════════

BEGIN;

-- ─── 1. cb_meetings : date remplacée (jamais supprimée) + dernière vérification
--  superseded_by : nouvelle date si la banque a officiellement déplacé la réunion
--                  (la ligne d'origine est conservée, seulement marquée)
--  last_seen_at  : dernière fois que la date a été lue dans la source officielle
ALTER TABLE public.cb_meetings ADD COLUMN IF NOT EXISTS superseded_by date;
ALTER TABLE public.cb_meetings ADD COLUMN IF NOT EXISTS superseded_at timestamptz;
ALTER TABLE public.cb_meetings ADD COLUMN IF NOT EXISTS last_seen_at  timestamptz;

-- ─── 2. Historique des changements officiels (déplacement, confirmation Fed)
CREATE TABLE IF NOT EXISTS public.cb_meeting_changes (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  currency     text        NOT NULL,
  old_date     date        NOT NULL,
  new_date     date        NOT NULL,
  change       text        NOT NULL CHECK (change IN ('moved', 'confirmed')),
  source_url   text,
  detected_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cb_meeting_changes_detected_idx ON public.cb_meeting_changes (detected_at DESC);

-- Sécurité : aucune policy → illisible pour anon / authenticated ;
-- seule la service_role (API admin, cron) y accède.
ALTER TABLE public.cb_meeting_changes ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.cb_meeting_changes TO service_role;

COMMIT;
