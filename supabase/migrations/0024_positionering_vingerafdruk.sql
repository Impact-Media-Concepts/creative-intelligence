-- ============================================================
-- Creative Intelligence App — 0024 Vingerafdruk van de intake bij de positionering
-- Voer uit NA 0023.
--
-- positionering.intake_vingerafdruk: een korte vingerafdruk van de intake op het moment dat de kaart is gemaakt.
-- Zo kan de pagina melden dat de intake daarna is aangepast ("plaats opnieuw om dat mee te nemen").
--
-- Zonder deze migratie werkt alles gewoon door; alleen de melding verschijnt dan niet.
-- ============================================================

alter table public.positionering add column if not exists intake_vingerafdruk text;
