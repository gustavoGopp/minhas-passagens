-- O que o Google mostrou em cada dia, guardado sem prazo, para o app aprender o que é
-- barato, normal ou caro em cada trecho. A busca de calendário já traz 91 preços por trecho
-- por dia e a busca por data já traz todos os voos; o app usava e jogava fora.
--
-- Uma linha por pessoa, trecho, data de voo e dia da busca. É por trecho, e não por
-- monitor: apagar ou trocar o monitor não apaga a história.
--
-- Regra de acesso igual à de precos_do_dia (docs/regras-de-acesso.md, "A só lê; só o
-- servidor grava"). Só acrescenta; pode rodar duas vezes. O app anterior não usa nada disto.

create table if not exists public.google_do_dia (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  origin char(3) not null,
  destination char(3) not null,
  flight_date date not null,
  -- O dia (local da origem) em que o Google foi consultado.
  visto_em date not null,
  -- Da busca de calendário: o menor preço do dia inteiro, em qualquer horário.
  menor_cents bigint check (menor_cents > 0),
  -- A busca de calendário pediu só voo direto? (CGH-SDU às vezes só responde sem o filtro.)
  so_direto boolean,
  -- Da busca por data só com voo direto: os voos que vieram, [{"hora":"07:10","cia":"G3","centavos":25500,"paradas":0}].
  voos jsonb check (jsonb_typeof(voos) = 'array'),
  -- O mesmo, da busca por data que aceita conexão (outro filtro, outra resposta).
  voos_com_conexao jsonb check (jsonb_typeof(voos_com_conexao) = 'array'),
  -- Da busca por data, quando o Google informa: a faixa de preço típica e o nível de hoje.
  faixa_de_cents bigint check (faixa_de_cents > 0),
  faixa_ate_cents bigint check (faixa_ate_cents >= faixa_de_cents),
  nivel text check (char_length(nivel) <= 20),
  -- Os preços dos dias anteriores que o Google informa: [{"dia":"2026-12-01","centavos":31000}].
  historico jsonb check (jsonb_typeof(historico) = 'array'),
  unique (user_id, origin, destination, flight_date, visto_em)
);

alter table public.google_do_dia enable row level security;
drop policy if exists "google_do_dia: dono lê" on public.google_do_dia;
create policy "google_do_dia: dono lê" on public.google_do_dia
  for select using (auth.uid() = user_id);

revoke all on public.google_do_dia from public, anon, authenticated, service_role;
grant select on public.google_do_dia to authenticated;
grant select, insert, update, delete on public.google_do_dia to service_role;
revoke all on sequence public.google_do_dia_id_seq from public, anon, authenticated, service_role;
grant usage, select on sequence public.google_do_dia_id_seq to service_role;
