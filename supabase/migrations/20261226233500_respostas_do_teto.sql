-- O app pergunta, por trecho, se a pessoa quer mudar o teto de preço (exemplos 12 e 13 das
-- regras aprovadas em 26/12). Aqui fica só a resposta, para não perguntar de novo antes da
-- hora: o teto continua nos monitores e só muda com o toque dela.
-- Só acrescenta; pode rodar duas vezes. O app anterior não usa nada disto.

create table if not exists public.respostas_do_teto (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  origin char(3) not null,
  destination char(3) not null,
  -- A pergunta feita, com o teto de antes e o sugerido.
  pergunta text not null check (pergunta in ('baixar', 'subir')),
  teto_cents bigint not null check (teto_cents > 0),
  sugerido_cents bigint not null check (sugerido_cents > 0),
  aceitou boolean not null,
  created_at timestamptz not null default now()
);

create index if not exists respostas_do_teto_trecho_idx
  on public.respostas_do_teto (user_id, origin, destination, created_at desc);

-- A vê, cria e apaga as próprias respostas. Ninguém altera: uma resposta nova vale mais.
alter table public.respostas_do_teto enable row level security;

drop policy if exists "respostas_do_teto: dono lê" on public.respostas_do_teto;
create policy "respostas_do_teto: dono lê" on public.respostas_do_teto
  for select using (auth.uid() = user_id);

drop policy if exists "respostas_do_teto: dono cria" on public.respostas_do_teto;
create policy "respostas_do_teto: dono cria" on public.respostas_do_teto
  for insert with check (auth.uid() = user_id);

drop policy if exists "respostas_do_teto: dono apaga" on public.respostas_do_teto;
create policy "respostas_do_teto: dono apaga" on public.respostas_do_teto
  for delete using (auth.uid() = user_id);

revoke all on public.respostas_do_teto from public, anon, authenticated, service_role;
grant select, insert, delete on public.respostas_do_teto to authenticated;
grant select, insert, delete on public.respostas_do_teto to service_role;
