-- ═════════════════════════════════════════════════════════════════════════════
--  Migration 004 — Banques centrales automatiques (calendrier + Polymarket)
-- ═════════════════════════════════════════════════════════════════════════════
--  À coller dans Supabase → SQL Editor → Run (APRÈS 002 et 003).
--
--  ✅ STRICTEMENT ADDITIVE : CREATE TABLE IF NOT EXISTS, ADD COLUMN IF NOT EXISTS,
--     CREATE INDEX IF NOT EXISTS, RLS + policies sur les NOUVELLES tables,
--     INSERT ... ON CONFLICT DO NOTHING. Aucun DROP / DELETE / TRUNCATE /
--     ALTER COLUMN / RENAME. Ré-exécutable sans risque.
--
--  ─── CONTRÔLE AVANT / APRÈS (chiffres identiques attendus) ──────────────────
--  SELECT
--    (SELECT count(*) FROM public.trades)        AS trades_total,
--    (SELECT coalesce(sum(pg_column_size(screenshots)),0) FROM public.trades) AS screenshots_octets,
--    (SELECT count(*) FROM public.subscriptions) AS subscriptions_total,
--    (SELECT count(*) FROM public.central_banks) AS central_banks_total;
--
--  (trades_total, screenshots_octets et subscriptions_total doivent être
--   IDENTIQUES avant et après ; central_banks_total aussi : 8.)
-- ═════════════════════════════════════════════════════════════════════════════

BEGIN;

-- ─── 1. Calendrier officiel des réunions ─────────────────────────────────────
--  meeting_date = jour de l'ANNONCE de la décision ; meeting_start = 1er jour
--  si la réunion dure deux jours.
CREATE TABLE IF NOT EXISTS public.cb_meetings (
  currency       text    NOT NULL,
  meeting_date   date    NOT NULL,
  meeting_start  date,
  tentative      boolean NOT NULL DEFAULT false,   -- ex. Fed : « tentative until confirmed »
  source_url     text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (currency, meeting_date)
);

-- ─── 2. Probabilités Polymarket : dernier relevé par réunion ─────────────────
--  Probabilités normalisées (somme = 1). expected_bps = variation attendue.
CREATE TABLE IF NOT EXISTS public.cb_meeting_probs (
  currency      text    NOT NULL,
  meeting_date  date    NOT NULL,
  event_slug    text,                -- slug de l'événement Polymarket
  p_cut50       numeric,             -- baisse ≥ 50 pb
  p_cut25       numeric,             -- baisse 25 pb
  p_hold        numeric,             -- pause
  p_hike25      numeric,             -- hausse 25 pb
  p_hike50      numeric,             -- hausse ≥ 50 pb
  expected_bps  numeric,
  liquidity     numeric,             -- liquidité de l'événement (USD)
  volume        numeric,             -- volume cumulé (USD)
  fetched_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (currency, meeting_date)
);

-- ─── 3. Historique horaire des probabilités ──────────────────────────────────
CREATE TABLE IF NOT EXISTS public.cb_meeting_probs_history (
  currency      text        NOT NULL,
  meeting_date  date        NOT NULL,
  observed_at   timestamptz NOT NULL,          -- arrondi à l'heure
  p_cut50       numeric,
  p_cut25       numeric,
  p_hold        numeric,
  p_hike25      numeric,
  p_hike50      numeric,
  expected_bps  numeric,
  liquidity     numeric,
  PRIMARY KEY (currency, meeting_date, observed_at)
);
CREATE INDEX IF NOT EXISTS cb_probs_hist_observed_idx
  ON public.cb_meeting_probs_history (observed_at DESC);

-- ─── 3 bis. Réglages de l'application (lus/écrits côté serveur uniquement) ──
--  polymarket_public = false : probabilités Polymarket visibles par le compte
--  admin seulement. Passer à true (bouton dans « Modifier ») les ouvre aux
--  clients, une fois l'accord écrit de Polymarket obtenu.
CREATE TABLE IF NOT EXISTS public.app_settings (
  key         text PRIMARY KEY,
  value       jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.app_settings (key, value) VALUES ('polymarket_public', 'false'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- ─── 4. Colonnes ajoutées à central_banks (table du terminal, pas de données
--        clients). Nullables ou défaut constant → aucune réécriture de lignes.
ALTER TABLE public.central_banks ADD COLUMN IF NOT EXISTS manual_override boolean NOT NULL DEFAULT false; -- true = le cron ne touche pas cette banque
ALTER TABLE public.central_banks ADD COLUMN IF NOT EXISTS rate_source     text;   -- 'bis' | 'polymarket' | 'manual'
ALTER TABLE public.central_banks ADD COLUMN IF NOT EXISTS rate_as_of      date;   -- date de la dernière observation du taux
ALTER TABLE public.central_banks ADD COLUMN IF NOT EXISTS rate_upper      numeric; -- Fed : borne haute de la fourchette (rate = milieu)

-- ─── 5. Sécurité ─────────────────────────────────────────────────────────────
--  RLS activé sur les 4 nouvelles tables. Écriture : service role uniquement.
--  Lecture directe par les utilisateurs connectés : SEULEMENT cb_meetings
--  (dates officielles). Les probabilités Polymarket et les réglages n'ont
--  AUCUNE policy : ils ne passent que par l'API /api/cb-probs, qui vérifie
--  côté serveur le compte admin ou le réglage polymarket_public.
ALTER TABLE public.cb_meetings              ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cb_meeting_probs         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cb_meeting_probs_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_settings             ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON public.cb_meetings TO authenticated;
GRANT ALL    ON public.cb_meetings, public.cb_meeting_probs, public.cb_meeting_probs_history,
                public.app_settings TO service_role;

DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['cb_meetings']
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_policies
                   WHERE schemaname = 'public' AND tablename = tbl
                     AND policyname = tbl || '_select_authenticated') THEN
      EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (true)',
                     tbl || '_select_authenticated', tbl);
    END IF;
  END LOOP;
END
$$;

-- ─── 6. Dates officielles (relevées le 12/12/2026 sur les sites des banques ;
--        RBNZ : date confirmée par toi) ─────────────────────────────────────────
INSERT INTO public.cb_meetings (currency, meeting_date, meeting_start, tentative, source_url) VALUES
  -- Fed (FOMC) — dates « tentative until confirmed at the meeting immediately preceding it »
  ('USD', '2027-01-27', '2027-01-26', true, 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm'),
  ('USD', '2027-03-17', '2027-03-16', true, 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm'),
  ('USD', '2027-04-28', '2027-04-27', true, 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm'),
  ('USD', '2027-06-09', '2027-06-08', true, 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm'),
  ('USD', '2027-07-28', '2027-07-27', true, 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm'),
  ('USD', '2027-09-15', '2027-09-14', true, 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm'),
  ('USD', '2027-10-27', '2027-10-26', true, 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm'),
  ('USD', '2027-11-17', '2027-11-16', true, 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm'),
  -- BCE (réunions de politique monétaire, annonce le 2e jour)
  ('EUR', '2026-12-17', '2026-12-16', false, 'https://www.ecb.europa.eu/press/calendars/mgcgc/html/index.en.html'),
  ('EUR', '2027-02-04', '2027-02-03', false, 'https://www.ecb.europa.eu/press/calendars/mgcgc/html/index.en.html'),
  ('EUR', '2027-03-18', '2027-03-17', false, 'https://www.ecb.europa.eu/press/calendars/mgcgc/html/index.en.html'),
  ('EUR', '2027-04-29', '2027-04-28', false, 'https://www.ecb.europa.eu/press/calendars/mgcgc/html/index.en.html'),
  ('EUR', '2027-06-10', '2027-06-09', false, 'https://www.ecb.europa.eu/press/calendars/mgcgc/html/index.en.html'),
  ('EUR', '2027-07-22', '2027-07-21', false, 'https://www.ecb.europa.eu/press/calendars/mgcgc/html/index.en.html'),
  ('EUR', '2027-09-09', '2027-09-08', false, 'https://www.ecb.europa.eu/press/calendars/mgcgc/html/index.en.html'),
  ('EUR', '2027-10-28', '2027-10-27', false, 'https://www.ecb.europa.eu/press/calendars/mgcgc/html/index.en.html'),
  ('EUR', '2027-12-16', '2027-12-15', false, 'https://www.ecb.europa.eu/press/calendars/mgcgc/html/index.en.html'),
  -- BoE (MPC, dates confirmées)
  ('GBP', '2026-12-17', NULL, false, 'https://www.bankofengland.co.uk/monetary-policy/upcoming-mpc-dates'),
  ('GBP', '2027-02-04', NULL, false, 'https://www.bankofengland.co.uk/monetary-policy/upcoming-mpc-dates'),
  ('GBP', '2027-03-18', NULL, false, 'https://www.bankofengland.co.uk/monetary-policy/upcoming-mpc-dates'),
  ('GBP', '2027-04-29', NULL, false, 'https://www.bankofengland.co.uk/monetary-policy/upcoming-mpc-dates'),
  ('GBP', '2027-06-17', NULL, false, 'https://www.bankofengland.co.uk/monetary-policy/upcoming-mpc-dates'),
  ('GBP', '2027-07-29', NULL, false, 'https://www.bankofengland.co.uk/monetary-policy/upcoming-mpc-dates'),
  ('GBP', '2027-09-16', NULL, false, 'https://www.bankofengland.co.uk/monetary-policy/upcoming-mpc-dates'),
  ('GBP', '2027-11-04', NULL, false, 'https://www.bankofengland.co.uk/monetary-policy/upcoming-mpc-dates'),
  ('GBP', '2027-12-16', NULL, false, 'https://www.bankofengland.co.uk/monetary-policy/upcoming-mpc-dates'),
  -- BoJ (Monetary Policy Meetings, annonce le 2e jour)
  ('JPY', '2026-12-18', '2026-12-17', false, 'https://www.boj.or.jp/en/mopo/mpmsche_minu/index.htm'),
  ('JPY', '2027-01-22', '2027-01-21', false, 'https://www.boj.or.jp/en/mopo/mpmsche_minu/index.htm'),
  ('JPY', '2027-03-18', '2027-03-17', false, 'https://www.boj.or.jp/en/mopo/mpmsche_minu/index.htm'),
  ('JPY', '2027-04-28', '2027-04-27', false, 'https://www.boj.or.jp/en/mopo/mpmsche_minu/index.htm'),
  ('JPY', '2027-06-11', '2027-06-10', false, 'https://www.boj.or.jp/en/mopo/mpmsche_minu/index.htm'),
  ('JPY', '2027-07-22', '2027-07-21', false, 'https://www.boj.or.jp/en/mopo/mpmsche_minu/index.htm'),
  ('JPY', '2027-09-22', '2027-09-21', false, 'https://www.boj.or.jp/en/mopo/mpmsche_minu/index.htm'),
  ('JPY', '2027-10-29', '2027-10-28', false, 'https://www.boj.or.jp/en/mopo/mpmsche_minu/index.htm'),
  ('JPY', '2027-12-17', '2027-12-16', false, 'https://www.boj.or.jp/en/mopo/mpmsche_minu/index.htm'),
  -- BNS (examens de la situation économique et monétaire)
  ('CHF', '2027-03-18', NULL, false, 'https://www.snb.ch/en/services-events/digital-services/event-schedule'),
  ('CHF', '2027-06-24', NULL, false, 'https://www.snb.ch/en/services-events/digital-services/event-schedule'),
  ('CHF', '2027-09-23', NULL, false, 'https://www.snb.ch/en/services-events/digital-services/event-schedule'),
  ('CHF', '2027-12-16', NULL, false, 'https://www.snb.ch/en/services-events/digital-services/event-schedule'),
  -- BoC (annonces de taux)
  ('CAD', '2027-01-27', NULL, false, 'https://www.bankofcanada.ca/core-functions/monetary-policy/key-interest-rate/'),
  ('CAD', '2027-03-03', NULL, false, 'https://www.bankofcanada.ca/core-functions/monetary-policy/key-interest-rate/'),
  ('CAD', '2027-04-28', NULL, false, 'https://www.bankofcanada.ca/core-functions/monetary-policy/key-interest-rate/'),
  ('CAD', '2027-06-02', NULL, false, 'https://www.bankofcanada.ca/core-functions/monetary-policy/key-interest-rate/'),
  ('CAD', '2027-07-21', NULL, false, 'https://www.bankofcanada.ca/core-functions/monetary-policy/key-interest-rate/'),
  ('CAD', '2027-09-08', NULL, false, 'https://www.bankofcanada.ca/core-functions/monetary-policy/key-interest-rate/'),
  ('CAD', '2027-10-27', NULL, false, 'https://www.bankofcanada.ca/core-functions/monetary-policy/key-interest-rate/'),
  ('CAD', '2027-12-08', NULL, false, 'https://www.bankofcanada.ca/core-functions/monetary-policy/key-interest-rate/'),
  -- RBA (Monetary Policy Board, annonce le 2e jour)
  ('AUD', '2027-02-09', '2027-02-08', false, 'https://www.rba.gov.au/schedules-events/board-meeting-schedules.html'),
  ('AUD', '2027-03-23', '2027-03-22', false, 'https://www.rba.gov.au/schedules-events/board-meeting-schedules.html'),
  ('AUD', '2027-05-04', '2027-05-03', false, 'https://www.rba.gov.au/schedules-events/board-meeting-schedules.html'),
  ('AUD', '2027-06-22', '2027-06-21', false, 'https://www.rba.gov.au/schedules-events/board-meeting-schedules.html'),
  ('AUD', '2027-08-10', '2027-08-09', false, 'https://www.rba.gov.au/schedules-events/board-meeting-schedules.html'),
  ('AUD', '2027-09-28', '2027-09-27', false, 'https://www.rba.gov.au/schedules-events/board-meeting-schedules.html'),
  ('AUD', '2027-11-02', '2027-11-01', false, 'https://www.rba.gov.au/schedules-events/board-meeting-schedules.html'),
  ('AUD', '2027-12-14', '2027-12-13', false, 'https://www.rba.gov.au/schedules-events/board-meeting-schedules.html'),
  -- RBNZ : seule la décision du 10 février 2027 est confirmée pour l'instant.
  --        Les suivantes s'ajouteront plus tard (même format, ON CONFLICT DO NOTHING).
  ('NZD', '2027-02-10', NULL, false, 'https://www.rbnz.govt.nz/')
ON CONFLICT (currency, meeting_date) DO NOTHING;

COMMIT;
