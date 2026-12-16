-- ════════════════════════════════════════════════════════════════════════════
--  013 — Historique quotidien des taux directeurs (8 banques centrales)
-- ════════════════════════════════════════════════════════════════════════════
--  À coller dans Supabase → SQL Editor → Run (APRÈS 002 à 012).
--
--  Source : BIS (Banque des règlements internationaux), série WS_CBPOL
--  quotidienne — la même que celle du taux actuel. Chaque ligne = taux EN
--  VIGUEUR à la date obs_date (date d'entrée en vigueur, pas date de décision).
--  Fed : la BIS publie le MILIEU de la fourchette cible.
--  Licence : https://data.bis.org/help/legal (« Terms of permitted use of BIS
--  statistics ») — usage libre, y compris commercial sans supplément de prix,
--  BIS citée comme source. Lecture : comptes connectés (comme central_banks).
--
--  Remplie par /api/cron/cb-rates (1×/heure) : premier remplissage (~8 ans),
--  puis mise à jour des 30 derniers jours. Table du terminal uniquement.
--
--  ✅ STRICTEMENT ADDITIVE : CREATE TABLE IF NOT EXISTS, CREATE INDEX IF NOT
--     EXISTS, RLS + policy de lecture sur la NOUVELLE table seulement.
--     Aucun DROP / DELETE / TRUNCATE / UPDATE / ALTER / RENAME. Aucune autre
--     table touchée. Ré-exécutable sans risque.
--
--  ── Requête de contrôle : à exécuter AVANT et APRÈS (lecture seule) ─────────
--  Les 6 valeurs doivent être IDENTIQUES avant et après. Sinon : s'arrêter.
--
--  SELECT
--    (SELECT count(*) FROM public.trades)                                          AS trades,
--    (SELECT coalesce(sum(octet_length(screenshots::text)), 0) FROM public.trades) AS captures_octets,
--    (SELECT count(*) FROM public.subscriptions)                                   AS subscriptions,
--    (SELECT count(*) FROM public.user_preferences)                                AS user_preferences,
--    (SELECT count(*) FROM auth.users)                                             AS comptes,
--    (SELECT count(*) FROM public.central_banks)                                   AS central_banks;
--
--  ── Vérification (après) : la table existe, vide jusqu'à la prochaine collecte
--  SELECT currency, count(*), min(obs_date), max(obs_date)
--    FROM public.cb_rate_history GROUP BY currency ORDER BY currency;
-- ════════════════════════════════════════════════════════════════════════════

BEGIN;

CREATE TABLE IF NOT EXISTS public.cb_rate_history (
  currency    text        NOT NULL,                 -- USD, EUR, GBP, JPY, CHF, CAD, AUD, NZD
  obs_date    date        NOT NULL,                 -- jour (taux en vigueur ce jour-là)
  rate        numeric     NOT NULL,                 -- taux directeur en % (Fed : milieu de fourchette)
  source      text        NOT NULL DEFAULT 'bis',
  fetched_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (currency, obs_date)
);

-- Sécurité : lecture par les comptes connectés ; écriture service_role seulement
ALTER TABLE public.cb_rate_history ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.cb_rate_history TO authenticated;
GRANT ALL    ON public.cb_rate_history TO service_role;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies
                 WHERE schemaname = 'public' AND tablename = 'cb_rate_history'
                   AND policyname = 'cb_rate_history_select_authenticated') THEN
    CREATE POLICY cb_rate_history_select_authenticated ON public.cb_rate_history
      FOR SELECT TO authenticated USING (true);
  END IF;
END
$$;

COMMIT;
