-- ═════════════════════════════════════════════════════════════════════════════
--  Migration 003 — Données initiales de la table central_banks
-- ═════════════════════════════════════════════════════════════════════════════
--  À coller dans Supabase → SQL Editor → Run (APRÈS la migration 002).
--
--  ✅ N'écrit QUE dans central_banks. Aucune autre table touchée.
--  ✅ ON CONFLICT (currency) DO NOTHING : une banque déjà présente n'est
--     JAMAIS écrasée. Ré-exécutable sans risque.
--
--  Les 8 banques sont créées avec leur nom uniquement : taux, décisions,
--  réunion et biais restent vides (NULL) et se remplissent ensuite avec
--  le bouton « Modifier » de la page Banques centrales.
--
--  Vérification après exécution :
--    SELECT currency, bank, rate, next_meeting, bias, updated_at
--    FROM public.central_banks ORDER BY currency;
-- ═════════════════════════════════════════════════════════════════════════════

INSERT INTO public.central_banks (currency, bank) VALUES
  ('USD', 'Fed'),
  ('EUR', 'BCE'),
  ('GBP', 'BoE'),
  ('JPY', 'BoJ'),
  ('CHF', 'BNS'),
  ('CAD', 'BoC'),
  ('AUD', 'RBA'),
  ('NZD', 'RBNZ')
ON CONFLICT (currency) DO NOTHING;
