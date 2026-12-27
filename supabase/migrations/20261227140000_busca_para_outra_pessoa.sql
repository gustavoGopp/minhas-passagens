-- Aba Pessoas (14 exemplos aprovados pelo dono em 27/12/2026): a busca de preço pode ser
-- para outra pessoa, da família ou amiga. `para` é o nome que ela tem no app; vazio, a
-- busca é de quem usa o app, como todas as de hoje. `comprada_em` é o toque em "Já comprei".
-- Só acrescenta; pode rodar duas vezes. O app anterior não usa nada disto.

alter table public.price_monitors
  add column if not exists para text,
  add column if not exists comprada_em timestamptz;

alter table public.price_monitors
  drop constraint if exists price_monitors_para_check;
-- Só datas: busca de toda semana é a rotina de quem usa o app.
alter table public.price_monitors
  add constraint price_monitors_para_check
  check (para is null or (char_length(btrim(para)) between 1 and 40 and kind = 'dates'));
