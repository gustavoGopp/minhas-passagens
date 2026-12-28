-- O preço que o Google deu hoje para cada data da rotina, já nos horários e nas companhias da
-- pessoa (dono, 28/12/2026): uma busca de calendário com filtro de horário traz todas as datas.
-- É este preço que as telas da rotina mostram, no lugar do da fonte grátis.
--
-- Só acrescenta uma coluna que pode ficar vazia: as regras de acesso de google_do_dia valem
-- para ela, e o app anterior a ignora. Pode rodar duas vezes.

alter table public.google_do_dia
  add column if not exists no_horario jsonb check (jsonb_typeof(no_horario) = 'object');

comment on column public.google_do_dia.no_horario is
  'Menor preço nos horários da rotina: {"centavos":30400,"em":"2026-12-29T10:05:00Z","filtro":"18,23|G3,LA|direto"}. "filtro" diz com que horários, companhias e paradas ele foi pedido.';
