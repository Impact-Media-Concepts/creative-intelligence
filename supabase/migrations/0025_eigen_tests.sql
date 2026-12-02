-- ============================================================
-- Creative Intelligence App — 0025 Eigen tests (bestaande Meta-advertenties op het Testbord)
-- Voer uit NA 0024.
--
-- Een "eigen test" is een groepje advertenties dat al in Meta draait en niet via de loop is opgezet. Het staat op
-- het Testbord naast de tests uit de loop. Het zijn bewust aparte tabellen: er is geen concept uit de loop achter,
-- dus Maken, Storyboard, de matrix en de rest van de app zien deze tests niet.
--
-- Zonder deze migratie werkt de rest van de app gewoon door; alleen "Eigen test toevoegen" meldt dat de migratie
-- nog gedraaid moet worden.
-- ============================================================

create table if not exists public.eigen_tests (
	id uuid primary key default gen_random_uuid(),
	client_id uuid not null references public.clients(id) on delete cascade,
	naam text not null,
	-- bewustzijnsfase (Onbewust … Meest bewust) en wat er vergeleken wordt (Invalshoek, Format, …)
	fase text not null,
	variabele text not null default 'Invalshoek',
	aangemaakt_door uuid references public.profiles(id),
	created_at timestamptz not null default now()
);

create table if not exists public.eigen_test_ads (
	id uuid primary key default gen_random_uuid(),
	test_id uuid not null references public.eigen_tests(id) on delete cascade,
	client_id uuid not null references public.clients(id) on delete cascade,
	-- Meta ad id (zoals in meta_ads.external_id)
	ad_external_id text not null,
	created_at timestamptz not null default now(),
	unique (test_id, ad_external_id)
);

create index if not exists eigen_tests_client_idx on public.eigen_tests (client_id);
create index if not exists eigen_test_ads_test_idx on public.eigen_test_ads (test_id);

-- RLS — zelfde model als de rest: toegang via can_access_client()
alter table public.eigen_tests enable row level security;
drop policy if exists eigen_tests_all on public.eigen_tests;
create policy eigen_tests_all on public.eigen_tests
	for all to authenticated
	using (public.can_access_client(client_id))
	with check (public.can_access_client(client_id));

alter table public.eigen_test_ads enable row level security;
drop policy if exists eigen_test_ads_all on public.eigen_test_ads;
create policy eigen_test_ads_all on public.eigen_test_ads
	for all to authenticated
	using (public.can_access_client(client_id))
	with check (public.can_access_client(client_id));
