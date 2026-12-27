-- "App mais simples": quais telas a pessoa abre, para decidir o próximo corte (exemplo 12,
-- aprovado pelo dono em 26/12/2026). Só o nome da tela e o dia, uma vez por dia; nada do
-- que havia nela. O agendador apaga depois de 90 dias. Regra de acesso em docs/regras-de-acesso.md.
-- Só acrescenta; o app anterior não usa a tabela. Idempotente.

create table if not exists public.telas_abertas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  tela text not null check (tela ~ '^[a-z-]{2,30}$'),
  dia date not null,
  unique (user_id, tela, dia)
);

alter table public.telas_abertas enable row level security;

drop policy if exists "telas_abertas: dono lê" on public.telas_abertas;
create policy "telas_abertas: dono lê" on public.telas_abertas
  for select using (auth.uid() = user_id);

drop policy if exists "telas_abertas: dono cria" on public.telas_abertas;
create policy "telas_abertas: dono cria" on public.telas_abertas
  for insert with check (auth.uid() = user_id);

revoke all on public.telas_abertas from public, anon, authenticated, service_role;
grant select, insert on public.telas_abertas to authenticated;
grant select, insert, delete on public.telas_abertas to service_role;
