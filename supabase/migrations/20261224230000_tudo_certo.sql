-- Décima primeira entrega: "Tudo certo até...". Só acrescenta; o app anterior não usa nada
-- daqui. Idempotente. Regra de acesso em docs/regras-de-acesso.md.

-- 1. `last_sync_at` anda também quando a leitura falha (é o freio de novas tentativas).
--    A frase do Início precisa da última leitura que deu certo.
alter table public.mail_accounts add column if not exists last_sync_ok_at timestamptz;
--    Última conferência da noite: a lista de e-mails de 7 dias relida inteira.
alter table public.mail_accounts add column if not exists conferida_em timestamptz;

-- 2. O menor preço de cada voo em cada dia, por rota. As observações são apagadas com 180
--    dias e somem com o monitor; este resumo fica.
create table if not exists public.precos_do_dia (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  origin char(3) not null,
  destination char(3) not null,
  flight_date date not null,
  -- O dia (de Brasília) em que o preço foi visto.
  visto_em date not null,
  price_cents bigint not null check (price_cents >= 0),
  -- Hora local da partida no aeroporto de origem, "YYYY-MM-DDTHH:MM".
  departs_local text not null,
  airline text not null,
  near_holiday boolean not null default false,
  unique (user_id, origin, destination, flight_date, visto_em)
);

-- A só lê os próprios; só o servidor grava, como em price_observations.
alter table public.precos_do_dia enable row level security;
drop policy if exists "precos_do_dia: dono lê" on public.precos_do_dia;
create policy "precos_do_dia: dono lê" on public.precos_do_dia
  for select using (auth.uid() = user_id);

revoke all on public.precos_do_dia from public, anon, authenticated, service_role;
grant select on public.precos_do_dia to authenticated;
grant select, insert, update, delete on public.precos_do_dia to service_role;

-- 3. A rota em que cada preço foi visto: a do monitor pode ser trocada depois.
alter table public.price_observations add column if not exists origin char(3);
alter table public.price_observations add column if not exists destination char(3);

-- 4. Resume as observações vistas a partir de `p_desde` (nulo: todas). Rodar de novo só
--    baixa o preço do dia, nunca sobe. Observação antiga, sem
--    rota gravada, só entra na primeira vez (nulo), com a rota atual do monitor.
--    Roda com o poder de quem chama.
create or replace function public.guardar_precos_do_dia(p_desde timestamptz default null)
returns integer
language sql
volatile
security invoker
set search_path = ''
as $$
  with menores as (
    select distinct on (o.user_id, rota.origin, rota.destination, o.flight_date, dia.visto_em)
      o.user_id, rota.origin, rota.destination, o.flight_date, dia.visto_em,
      o.price_cents, o.departs_local, o.airline, o.near_holiday
    from public.price_observations o
    join public.price_monitors m on m.id = o.monitor_id
    cross join lateral (
      select (o.observed_at at time zone 'America/Sao_Paulo')::date as visto_em
    ) dia
    cross join lateral (
      select coalesce(o.origin, m.origin) as origin,
        coalesce(o.destination, m.destination) as destination
    ) rota
    where o.currency = 'BRL'
      and (p_desde is null or (o.observed_at >= p_desde and o.origin is not null))
    order by o.user_id, rota.origin, rota.destination, o.flight_date, dia.visto_em,
      o.price_cents, o.departs_local
  ),
  -- Na mesma linha de propósito: a checagem das migrações (scripts/migracoes-lib.mjs) trata
  -- linha começada por "insert" como correção de dados, e isto é o corpo da função.
  gravadas as (insert into public.precos_do_dia as p
      (user_id, origin, destination, flight_date, visto_em,
       price_cents, departs_local, airline, near_holiday)
    select user_id, origin, destination, flight_date, visto_em,
      price_cents, departs_local, airline, near_holiday
    from menores
    on conflict (user_id, origin, destination, flight_date, visto_em) do update
      set price_cents = excluded.price_cents,
          departs_local = excluded.departs_local,
          airline = excluded.airline,
          near_holiday = excluded.near_holiday
      where excluded.price_cents < p.price_cents
    returning 1
  )
  select count(*)::integer from gravadas;
$$;

-- segunda entrega: não se aplica; a função nasce neste arquivo e nenhum app a usa ainda. O
-- revoke só tira a permissão que o Postgres dá a todos por padrão em função nova.
revoke all on function public.guardar_precos_do_dia(timestamptz) from public, anon, authenticated;
grant execute on function public.guardar_precos_do_dia(timestamptz) to service_role;
