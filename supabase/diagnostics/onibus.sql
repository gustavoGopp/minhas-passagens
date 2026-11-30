-- Passagens de ônibus (PR 66): quantos trechos entraram e em que estado, sem dados
-- pessoais. Só contagens por mês de partida (horário de Brasília) e sim/não; nada de
-- localizador, ponto de embarque, rota, nome ou valor.
select json_build_object(
  'trechos_por_mes', (
    select coalesce(json_agg(r order by r.mes, r.status), '[]'::json) from (
      select to_char(f.departs_at at time zone 'America/Sao_Paulo', 'YYYY-MM') as mes,
        b.status, count(*) as trechos
      from public.flights f join public.bookings b on b.id = f.booking_id
      where f.airline = 'BUS'
      group by 1, 2
    ) r
  ),
  'trechos_criados_nas_ultimas_48h', (
    select count(*) from public.flights f
    where f.airline = 'BUS' and f.created_at > now() - interval '48 hours'
  ),
  'com_ponto_de_embarque_e_desembarque', (
    select count(*) from public.flights f
    where f.airline = 'BUS' and f.origin_place is not null and f.destination_place is not null
  ),
  'sem_algum_ponto', (
    select count(*) from public.flights f
    where f.airline = 'BUS' and (f.origin_place is null or f.destination_place is null)
  ),
  -- Mesmo trecho no mesmo horário em reservas diferentes (lista colada duas vezes).
  'repetidos_mesmo_horario', (
    select count(*) from (
      select f.user_id, f.origin, f.destination, f.departs_at
      from public.flights f join public.bookings b on b.id = f.booking_id
      where f.airline = 'BUS' and b.status = 'active'
      group by 1, 2, 3, 4 having count(*) > 1
    ) x
  ),
  'pessoas_com_onibus', (
    select count(distinct user_id) from public.flights where airline = 'BUS'
  )
) as onibus;
