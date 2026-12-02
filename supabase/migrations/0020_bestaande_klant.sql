-- ============================================================
-- Creative Intelligence App — 0020 Bestaande klant & Ads Manager-export
-- Voer uit NA 0019.
--
-- 1. clients.bestaande_klant: markeert een klant die al ads draait. De intake toont dan standaard de
--    verkorte vragenlijst, en bij Eigen data staat de upload van een Ads Manager-export vooraan.
-- 2. ads_exports: de geüploade export (CSV) van een klant: de genormaliseerde rijen, welke kolommen zijn
--    herkend, en de AI-analyse (wat werkte, wat niet, patronen). Die analyse gaat als context mee naar de
--    trigger map en de positionering.
--
-- Zonder deze migratie werkt de rest van de app gewoon door: de optie "bestaande klant" en de export-upload
-- verschijnen dan niet en de rest meldt wat er nog moet gebeuren.
-- ============================================================

alter table public.clients
	add column if not exists bestaande_klant boolean not null default false;

create table if not exists public.ads_exports (
	id uuid primary key default gen_random_uuid(),
	client_id uuid not null references public.clients(id) on delete cascade,
	bestandsnaam text,
	-- 'campagne' | 'advertentieset' | 'advertentie': de fijnste laag waarop de export is opgebouwd
	niveau text,
	periode_van date,
	periode_tot date,
	-- welke kolommen uit het bestand we herkend hebben: { veld: 'kolomnaam in het bestand' }
	kolommen jsonb,
	-- genormaliseerde rijen (max. 2000): [{ campagne, advertentieset, advertentie, uitgaven, vertoningen, ... }]
	rijen jsonb not null,
	-- AI-analyse: { samenvatting, wat_werkte[], wat_niet[], patronen[], hypotheses_voor_loop[], open_vragen[] }
	-- (niet "analyse": dat is in PostgreSQL een gereserveerd woord)
	ai_analyse jsonb,
	geupload_door uuid references public.profiles(id),
	created_at timestamptz not null default now()
);

create index if not exists ads_exports_client_idx on public.ads_exports (client_id, created_at desc);

-- RLS — zelfde model als de rest: toegang via can_access_client()
alter table public.ads_exports enable row level security;
drop policy if exists ads_exports_all on public.ads_exports;
create policy ads_exports_all on public.ads_exports
	for all to authenticated
	using (public.can_access_client(client_id))
	with check (public.can_access_client(client_id));
