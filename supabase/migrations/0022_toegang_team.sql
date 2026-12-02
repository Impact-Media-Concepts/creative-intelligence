-- ============================================================
-- Creative Intelligence App — 0022 Toegang voor het hele team
-- Voer uit NA 0021.
--
-- Alle teamleden (ingelogde gebruikers) mogen alle klanten openen en erin werken. Voorheen alleen de eigenaar
-- en admins. Dit kan veilig omdat nieuwe accounts alleen via de beheerder worden aangemaakt (zelf registreren
-- staat uit in Supabase: disable_signup).
--
-- Wat blijft: een klant verwijderen mag alleen de eigenaar of een admin, en een nieuwe klant maak je altijd aan
-- als jijzelf als eigenaar. "Jouw klanten" in de app is de klanten waarvan jij eigenaar bent.
--
-- Dit is de eerste, eenvoudige stap. Fijnere regels (bijvoorbeeld per team of per klant) komen later.
-- ============================================================

create or replace function public.can_access_client(cid uuid)
returns boolean
language sql
security definer
set search_path = public
as $$
	select auth.uid() is not null
		and exists (select 1 from public.clients c where c.id = cid);
$$;

drop policy if exists clients_select on public.clients;
create policy clients_select on public.clients
	for select to authenticated
	using (true);

drop policy if exists clients_update on public.clients;
create policy clients_update on public.clients
	for update to authenticated
	using (true)
	with check (true);
