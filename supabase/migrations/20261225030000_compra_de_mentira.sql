-- "Compra de mentira": por 4 semanas o app anota o que compraria sozinho, para comparar com
-- o que a pessoa comprou. Nada é comprado. Regra de acesso em docs/regras-de-acesso.md: a
-- pessoa lê o que é dela; só o servidor grava.
-- Só acrescenta; o app anterior não usa nada daqui. Idempotente.

-- 1. O que o app compraria: no máximo uma linha por trecho da rotina em cada semana.
create table if not exists public.compras_de_mentira (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- O trecho, como em trechos_sem_viagem: cidades e o primeiro dia dele na semana.
  de text not null check (char_length(de) between 1 and 80),
  para text not null check (char_length(para) between 1 and 80),
  dia date not null,
  -- O voo escolhido.
  origin char(3) not null,
  destination char(3) not null,
  -- Hora local da partida, "YYYY-MM-DDTHH:MM".
  departs_local text not null check (char_length(departs_local) = 16),
  airline text not null check (char_length(airline) between 2 and 3),
  flight_number text not null check (char_length(flight_number) <= 10),
  -- O preço conferido na hora e até quanto o app pagaria, em centavos de real.
  price_cents bigint not null check (price_cents > 0),
  teto_cents bigint not null check (teto_cents >= price_cents),
  decidido_em timestamptz not null default now(),
  unique (user_id, de, para, dia)
);

-- 2. As buscas no Google para conferir um preço ou abrir a compra de um voo. Contam no
--    teto mensal de buscas grátis, junto das de price_calendar_pilot.
create table if not exists public.buscas_de_compra (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  motivo text not null check (motivo in ('conferir', 'abrir')),
  origin char(3) not null,
  destination char(3) not null,
  flight_date date not null,
  feita_em timestamptz not null default now()
);
create index if not exists buscas_de_compra_user_idx
  on public.buscas_de_compra (user_id, feita_em);

alter table public.compras_de_mentira enable row level security;
drop policy if exists "compras_de_mentira: dono lê" on public.compras_de_mentira;
create policy "compras_de_mentira: dono lê" on public.compras_de_mentira
  for select using (auth.uid() = user_id);

alter table public.buscas_de_compra enable row level security;
drop policy if exists "buscas_de_compra: dono lê" on public.buscas_de_compra;
create policy "buscas_de_compra: dono lê" on public.buscas_de_compra
  for select using (auth.uid() = user_id);

revoke all on public.compras_de_mentira from public, anon, authenticated, service_role;
grant select on public.compras_de_mentira to authenticated;
grant select, insert on public.compras_de_mentira to service_role;

revoke all on public.buscas_de_compra from public, anon, authenticated, service_role;
grant select on public.buscas_de_compra to authenticated;
grant select, insert on public.buscas_de_compra to service_role;
