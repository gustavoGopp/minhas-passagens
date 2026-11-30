-- Passagem de ônibus: o trecho de ônibus leva airline = 'BUS' (texto que já cabe
-- na coluna) e guarda o ponto de embarque e o de desembarque (ex.: "Barra Funda",
-- "Leblon"). origin e destination continuam sendo o aeroporto de referência de
-- cada cidade: é por eles que o app sabe o fuso e compara com o monitor de voos.
-- Só acrescenta colunas opcionais: o app antigo segue funcionando sem elas.
-- A regra de acesso (dono) e as concessões da tabela flights já cobrem colunas
-- novas, e a exportação da conta sai com "*". Idempotente.
alter table public.flights add column if not exists origin_place text;
alter table public.flights add column if not exists destination_place text;

alter table public.flights drop constraint if exists flights_origin_place_check;
alter table public.flights add constraint flights_origin_place_check
  check (origin_place is null or char_length(origin_place) <= 80);

alter table public.flights drop constraint if exists flights_destination_place_check;
alter table public.flights add constraint flights_destination_place_check
  check (destination_place is null or char_length(destination_place) <= 80);
