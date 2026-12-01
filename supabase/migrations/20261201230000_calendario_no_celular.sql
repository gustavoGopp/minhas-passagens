-- Calendário no celular (refaz o PR 37): um link secreto por pessoa, que o Google
-- Agenda ou o iPhone relê sozinho. O banco guarda só o sha256 do link (o link
-- aparece uma vez, logo depois de gerado). Trocar o link sobrescreve a impressão
-- digital, e o antigo para de funcionar na hora. Idempotente.
create table if not exists public.calendar_feeds (
  user_id uuid primary key references auth.users (id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  last_fetched_at timestamptz
);

alter table public.calendar_feeds enable row level security;

-- A pessoa só lê (quando criou, última leitura) e apaga (desligar) o próprio link.
-- Criar e trocar o link e marcar a leitura passam pelo servidor, como em
-- telegram_links: quem lê o calendário não tem sessão.
drop policy if exists "calendar_feeds: dono lê" on public.calendar_feeds;
create policy "calendar_feeds: dono lê" on public.calendar_feeds
  for select using (auth.uid() = user_id);
drop policy if exists "calendar_feeds: dono apaga" on public.calendar_feeds;
create policy "calendar_feeds: dono apaga" on public.calendar_feeds
  for delete using (auth.uid() = user_id);

-- Concessões escritas por inteiro (mesmo resultado na primeira e na segunda aplicação).
revoke all on public.calendar_feeds from public, anon, authenticated, service_role;
grant select, delete on public.calendar_feeds to authenticated;
grant select, insert, update, delete on public.calendar_feeds to service_role;
