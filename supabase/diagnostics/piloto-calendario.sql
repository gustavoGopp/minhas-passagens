-- Piloto do calendário de preços (SerpApi, engine google_flights_calendar), sem dados
-- pessoais: só contagens por rota e por dia nos últimos 14 dias. Responde:
--   (a) quantas buscas cada rodada gastou, pela nossa conta e pelo saldo da SerpApi;
--   (b) qual intervalo foi pedido e qual voltou (se veio inteiro, cortado ou com erro);
--   (c) quantas datas vieram com preço em reais;
--   (d) nos dias de interesse do monitor, como o preço do calendário ficou em relação
--       ao do Travelpayouts (mais barato, igual, mais caro; diferença mediana em reais).
--       ATENÇÃO: sem filtro de horário (filtro_de_horario vazio), a comparação é "menor
--       preço do dia inteiro (Google) x menor preço na janela do monitor (Travelpayouts)".
--       Os dois números não são equivalentes.
--   (e) os nomes dos campos que vieram na resposta (campos_da_resposta), para saber se
--       há link do Google Flights (search_metadata.google_flights_url).
select case when to_regclass('public.price_calendar_pilot') is null then '[]'::json else json_build_object(
  'como_ler', 'Sem filtro de horario, a comparacao e: menor preco do dia inteiro (Google) x menor preco na janela do monitor (Travelpayouts). Nao sao equivalentes.',
  'rodadas', (
    select coalesce(json_agg(r order by r.dia desc, r.rota, r.pedido_de), '[]'::json) from (
      select
        p.round_date as dia,
        m.origin || '-' || m.destination as rota,
        p.range_start as pedido_de,
        p.range_end as pedido_ate,
        p.range_end - p.range_start + 1 as dias_pedidos,
        p.requests as buscas,
        p.searches_left_before as saldo_antes,
        p.searches_left_after as saldo_depois,
        p.searches_left_before - p.searches_left_after as gasto_pelo_saldo,
        p.time_filter as filtro_de_horario,
        p.dates_returned as datas_devolvidas,
        p.dates_priced as datas_com_preco,
        p.dates_refused as datas_recusadas,
        p.first_date as veio_de,
        p.last_date as veio_ate,
        p.interest_dates as dias_de_interesse,
        p.interest_priced as interesse_com_preco,
        p.interest_tp as interesse_nas_duas_fontes,
        p.cheaper as calendario_mais_barato,
        p.equal_price as iguais,
        p.pricier as calendario_mais_caro,
        round(p.median_diff_cents / 100.0, 2) as diferenca_mediana_reais,
        p.error as erro,
        p.fields as campos_da_resposta
      from public.price_calendar_pilot p
      join public.price_monitors m on m.id = p.monitor_id
      where p.round_date > current_date - 14
    ) r
  ),
  'resumo', (
    select json_build_object(
      'rodadas_com_busca', count(*) filter (where requests > 0),
      'rodadas_puladas', count(*) filter (where requests = 0),
      'buscas', coalesce(sum(requests), 0),
      'buscas_com_erro', count(*) filter (where requests > 0 and error is not null),
      'maior_intervalo_sem_erro_dias',
        max(range_end - range_start + 1) filter (where requests > 0 and error is null),
      'maior_intervalo_devolvido_dias',
        max(last_date - first_date + 1) filter (where requests > 0 and error is null),
      'datas_com_preco', coalesce(sum(dates_priced), 0),
      'datas_recusadas', coalesce(sum(dates_refused), 0)
    )
    from public.price_calendar_pilot
    where round_date > current_date - 14
  ),
  'motivos', (
    select coalesce(json_agg(r order by r.vezes desc), '[]'::json) from (
      select error as motivo, count(*) as vezes
      from public.price_calendar_pilot
      where error is not null and round_date > current_date - 14
      group by error
    ) r
  ),
  'buscas_no_mes', (
    select json_build_object(
      'calendario', (
        select coalesce(sum(requests), 0) from public.price_calendar_pilot
        where checked_at >= date_trunc('month', now())
      ),
      'por_data', (
        select coalesce(sum(near_requests), 0) from public.price_checks
        where near_provider = 'serpapi' and checked_at >= date_trunc('month', now())
      )
    )
  )
) end as piloto_do_calendario;
