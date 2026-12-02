-- ============================================================
-- Creative Intelligence App — 0023 Prijsniveau per concurrent
-- Voer uit NA 0022.
--
-- intake_bron3_concurrenten.prijs: het prijsniveau en aanbod van een concurrent (prijsrange, acties, kortingen).
-- Het gaat mee als bewijs naar de trigger map en de positionering, waar prijs vaak een as van de kaart is.
--
-- Zonder deze migratie werkt de rest van de app gewoon door; alleen het veld "Prijsniveau en aanbod" bewaart dan niet.
-- ============================================================

alter table public.intake_bron3_concurrenten add column if not exists prijs text;
