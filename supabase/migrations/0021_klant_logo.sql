-- ============================================================
-- Creative Intelligence App — 0021 Klantlogo
-- Voer uit NA 0020.
--
-- clients.logo: het logo van de klant als klein afbeeldingsbestand (data-URL, in de browser verkleind tot
-- maximaal 128 px). Het staat op de klantenlijst en op de klantpagina. Zonder logo tonen we de initialen.
--
-- Zonder deze migratie werkt de rest van de app gewoon door: de klantenlijst toont dan initialen, en het
-- logo-veld in het klantformulier meldt dat de migratie nog gedraaid moet worden.
-- ============================================================

alter table public.clients add column if not exists logo text;
