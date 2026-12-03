-- Piloto do calendário de preços (Google Flights pela SerpApi, engine
-- google_flights_calendar): uma busca traz o menor preço de cada dia num intervalo de
-- datas. Serve para olhar de 2 a 5 meses à frente sem gastar uma busca por data.
-- É só medição: nada daqui vira aviso, preço na tela nem histórico do monitor.
--
-- Uma linha por busca (ou por rodada pulada, com requests = 0). Guarda só contagens:
-- quantas buscas a rodada gastou, o saldo que a própria SerpApi informou antes e depois,
-- o intervalo pedido e o devolvido, quantas datas vieram com preço e como o preço se
-- compara com o do Travelpayouts nos dias de interesse do monitor.
--
-- Regra de acesso, igual à de price_checks (docs/regras-de-acesso.md, "A só lê; só o
-- servidor grava"): a pessoa lê as próprias linhas; só o servidor grava.
--
-- Só acrescenta; pode rodar duas vezes. O app anterior não lê nem grava nada disto.

create table if not exists public.price_calendar_pilot (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  monitor_id uuid not null references public.price_monitors (id) on delete cascade,
  -- Dia local da rodada: no máximo uma rodada por monitor por dia.
  round_date date not null,
  checked_at timestamptz not null default now(),
  range_start date not null,
  range_end date not null,
  -- Buscas feitas nesta linha (0 = rodada pulada; o motivo fica em error).
  requests integer not null default 0 check (requests >= 0),
  searches_left_before integer,
  searches_left_after integer,
  -- Filtro de horário enviado (outbound_times), se o monitor tem uma janela única.
  time_filter text check (char_length(time_filter) <= 20),
  dates_returned integer not null default 0 check (dates_returned >= 0),
  dates_priced integer not null default 0 check (dates_priced >= 0),
  dates_refused integer not null default 0 check (dates_refused >= 0),
  first_date date,
  last_date date,
  -- Dias de interesse: os dias da semana (ou datas) da regra do monitor no intervalo.
  interest_dates integer not null default 0 check (interest_dates >= 0),
  interest_priced integer not null default 0 check (interest_priced >= 0),
  -- Dias de interesse com preço nas duas fontes, e como o calendário ficou em relação
  -- ao Travelpayouts (mais barato, igual, mais caro; diferença mediana em centavos).
  interest_tp integer not null default 0 check (interest_tp >= 0),
  cheaper integer not null default 0 check (cheaper >= 0),
  equal_price integer not null default 0 check (equal_price >= 0),
  pricier integer not null default 0 check (pricier >= 0),
  median_diff_cents integer,
  error text check (char_length(error) <= 200),
  -- Nomes dos campos que vieram na resposta, sem valores (para ajustar o leitor e saber
  -- se a resposta traz link do Google Flights).
  fields text check (char_length(fields) <= 300)
);

-- Uma rodada por monitor por dia: a segunda gravação do mesmo pedaço é recusada.
create unique index if not exists price_calendar_pilot_rodada_idx
  on public.price_calendar_pilot (monitor_id, round_date, range_start);
create index if not exists price_calendar_pilot_user_idx
  on public.price_calendar_pilot (user_id, checked_at);

alter table public.price_calendar_pilot enable row level security;

drop policy if exists "price_calendar_pilot: dono lê" on public.price_calendar_pilot;
create policy "price_calendar_pilot: dono lê" on public.price_calendar_pilot
  for select using (auth.uid() = user_id);

-- Concessões escritas por inteiro (mesmo resultado na primeira e na segunda aplicação).
revoke all on public.price_calendar_pilot from public, anon, authenticated, service_role;
grant select on public.price_calendar_pilot to authenticated;
grant select, insert, update on public.price_calendar_pilot to service_role;
revoke all on sequence public.price_calendar_pilot_id_seq
  from public, anon, authenticated, service_role;
grant usage, select on sequence public.price_calendar_pilot_id_seq to service_role;
