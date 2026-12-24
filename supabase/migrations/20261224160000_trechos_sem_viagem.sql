-- Sétima entrega: "Não viajo". Cada linha é um trecho da rotina (a ida ou a volta de uma
-- semana) que a pessoa disse que não vai fazer: sai da cobrança do painel "Próximas
-- semanas" e do resumo de domingo. Regra de acesso em docs/regras-de-acesso.md.
-- Só acrescenta; o app anterior não usa a tabela. Idempotente.

create table if not exists public.trechos_sem_viagem (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- Cidades, não aeroportos: SDU → CGH e GIG → GRU são o mesmo trecho.
  de text not null check (char_length(de) between 1 and 80),
  para text not null check (char_length(para) between 1 and 80),
  -- O primeiro dia do trecho naquela semana.
  dia date not null,
  created_at timestamptz not null default now(),
  unique (user_id, de, para, dia)
);

-- A vê, cria e apaga as próprias marcas. Ninguém altera (não há regra nem concessão
-- de update): para corrigir, desfaz e marca de novo.
alter table public.trechos_sem_viagem enable row level security;

drop policy if exists "trechos_sem_viagem: dono lê" on public.trechos_sem_viagem;
create policy "trechos_sem_viagem: dono lê" on public.trechos_sem_viagem
  for select using (auth.uid() = user_id);

drop policy if exists "trechos_sem_viagem: dono cria" on public.trechos_sem_viagem;
create policy "trechos_sem_viagem: dono cria" on public.trechos_sem_viagem
  for insert with check (auth.uid() = user_id);

drop policy if exists "trechos_sem_viagem: dono apaga" on public.trechos_sem_viagem;
create policy "trechos_sem_viagem: dono apaga" on public.trechos_sem_viagem
  for delete using (auth.uid() = user_id);

revoke all on public.trechos_sem_viagem from public, anon, authenticated, service_role;
grant select, insert, delete on public.trechos_sem_viagem to authenticated;
grant select, insert, delete on public.trechos_sem_viagem to service_role;
