-- ============================================================
-- Creative Intelligence App — 0019 Positionering & communicatiebasis
-- Voer uit NA 0018.
--
-- Per klant één rij met de positioneringsmatrix (assen, de klant en concurrenten als punten, de gekozen
-- witte ruimte) en de communicatiebasis die daaruit volgt (positie in één zin, merkbelofte, tone of voice,
-- pijlers, Touch/Tell/Sell per bewustzijnsfase). Zodra de strateeg de basis 'vaststelt', geeft de app die
-- als context mee aan de trigger map, matrix, briefs, scripts en advertentieteksten.
--
-- Zonder deze migratie werkt de rest van de app gewoon door; alleen de pagina Positionering meldt dat de
-- migratie nog gedraaid moet worden.
-- ============================================================

create table if not exists public.positionering (
	client_id uuid primary key references public.clients(id) on delete cascade,
	-- { x: { naam, links, rechts }, y: { naam, onder, boven }, waarom }
	assen jsonb,
	-- [{ x: {...}, y: {...}, waarom }] — twee alternatieve aspaar-voorstellen
	alternatieven jsonb,
	-- [{ id, naam, type: 'klant' | 'concurrent', x, y, bewijs, zekerheid, handmatig }] met x,y in -1..1
	punten jsonb,
	-- { x, y, rx, ry, uitleg } — de gekozen witte ruimte (ellips) in dezelfde -1..1-ruimte
	positie jsonb,
	-- de communicatiebasis (zie src/lib/positionering.ts)
	communicatie jsonb,
	status text not null default 'concept' check (status in ('concept', 'vastgesteld')),
	gegenereerd_door uuid references public.profiles(id),
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now()
);

create or replace trigger positionering_set_updated_at
	before update on public.positionering
	for each row execute function public.set_updated_at();

-- RLS — zelfde model als de rest: toegang via can_access_client()
alter table public.positionering enable row level security;
drop policy if exists positionering_all on public.positionering;
create policy positionering_all on public.positionering
	for all to authenticated
	using (public.can_access_client(client_id))
	with check (public.can_access_client(client_id));
