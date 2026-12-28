-- Busca do Google de 2 a 5 meses à frente (SerpApi), sem dados pessoais: só rotas, datas
-- de voo pesquisadas, contagens e mensagens de erro, nos últimos 14 dias. Responde:
--   (a) por_dia: quantas buscas de calendário e quantas buscas por data saíram em cada
--       dia (o esperado, na rotina, é 4 de calendário + umas 2 por data; se o Google falhou,
--       a segunda chance do dia dobra os calendários), e quantas buscas por data acharam voo nos filtros do monitor;
--   (b) calendarios: o que cada busca de calendário pediu e devolveu, o erro (se houve),
--       se precisou da tentativa sem o filtro de voo direto e quanto o saldo da SerpApi
--       caiu (gasto_pelo_saldo: o custo real da busca);
--   (c) buscas_por_data: cada data pesquisada, o preço do calendário na hora e a
--       diferença do menor voo achado para ele. Na rotina, desde 28/12/2026, o calendário já
--       é o dos horários da pessoa, e a diferença deve ficar perto de zero; antes, e nas
--       outras rotas, é o menor preço do dia inteiro;
--   (d) motivos: erros e motivos de não buscar ("cota do mês", "saldo desconhecido");
--   (e) buscas_no_mes: o que conta no teto de 240 do app.
-- Linha de calendário: intervalo de vários dias. Linha de busca por data: um dia só
-- (range_start = range_end), com fields começando por "busca por data".
select case when to_regclass('public.price_calendar_pilot') is null then '[]'::json else json_build_object(
  'como_ler', 'Esperado por dia na rotina: 4 buscas de calendario + umas 2 por data. diferenca_reais = menor voo na janela do monitor menos o preco do calendario; na rotina deve ficar perto de zero.',
  'por_dia', (
    select coalesce(json_agg(r order by r.dia desc), '[]'::json) from (
      select
        round_date as dia,
        coalesce(sum(requests) filter (where range_end > range_start), 0) as buscas_de_calendario,
        coalesce(sum(requests) filter (where range_end = range_start), 0) as buscas_por_data,
        count(*) filter (where range_end = range_start and requests > 0 and dates_priced > 0)
          as por_data_com_voo,
        count(*) filter (where range_end = range_start and requests > 0 and error is not null)
          as por_data_com_erro,
        count(*) filter (where range_end = range_start and requests = 0) as por_data_nao_feitas,
        count(*) filter (where range_end > range_start and error is not null)
          as calendarios_com_erro_ou_pulados
      from public.price_calendar_pilot
      where round_date > current_date - 14
      group by round_date
    ) r
  ),
  'calendarios', (
    select coalesce(json_agg(r order by r.dia desc, r.rota), '[]'::json) from (
      select
        p.round_date as dia,
        m.origin || '-' || m.destination as rota,
        p.range_start as pedido_de,
        p.range_end as pedido_ate,
        p.requests as buscas,
        p.time_filter as tentativa,
        p.searches_left_before as saldo_antes,
        p.searches_left_after as saldo_depois,
        p.searches_left_before - p.searches_left_after as gasto_pelo_saldo,
        p.dates_returned as datas_devolvidas,
        p.dates_priced as datas_com_preco,
        p.dates_refused as datas_recusadas,
        p.first_date as veio_de,
        p.last_date as veio_ate,
        p.interest_dates as datas_alvo_na_faixa,
        p.interest_priced as datas_alvo_com_preco,
        p.error as erro,
        p.fields as campos_da_resposta
      from public.price_calendar_pilot p
      join public.price_monitors m on m.id = p.monitor_id
      where p.round_date > current_date - 14 and p.range_end > p.range_start
    ) r
  ),
  'buscas_por_data', (
    select coalesce(json_agg(r order by r.dia desc, r.rota, r.data_do_voo), '[]'::json) from (
      select
        p.round_date as dia,
        m.origin || '-' || m.destination as rota,
        p.range_start as data_do_voo,
        p.requests as buscas,
        case when p.fields ~ '^busca por data; calendario_centavos=[0-9]{1,9}$'
          then round(split_part(p.fields, '=', 2)::numeric / 100, 2) end as calendario_reais,
        p.fields like '%rodizio' as do_rodizio,
        p.dates_returned > 0 as google_respondeu,
        p.dates_priced > 0 as achou_voo_nos_filtros,
        round(p.median_diff_cents / 100.0, 2) as diferenca_reais,
        p.error as erro
      from public.price_calendar_pilot p
      join public.price_monitors m on m.id = p.monitor_id
      where p.round_date > current_date - 14 and p.range_end = p.range_start
    ) r
  ),
  'motivos', (
    select coalesce(json_agg(r order by r.vezes desc), '[]'::json) from (
      select
        case when range_end > range_start then 'calendario' else 'por data' end as busca,
        error as motivo,
        count(*) as vezes
      from public.price_calendar_pilot
      where error is not null and round_date > current_date - 14
      group by 1, 2
    ) r
  ),
  'buscas_no_mes', (
    select json_build_object(
      'teto_do_app', 240,
      'calendario', (
        select coalesce(sum(requests), 0) from public.price_calendar_pilot
        where checked_at >= date_trunc('month', now()) and range_end > range_start
      ),
      'por_data', (
        select coalesce(sum(requests), 0) from public.price_calendar_pilot
        where checked_at >= date_trunc('month', now()) and range_end = range_start
      ),
      'por_data_do_piloto_antigo', (
        select coalesce(sum(near_requests), 0) from public.price_checks
        where near_provider = 'serpapi' and checked_at >= date_trunc('month', now())
      )
    )
  )
) end as piloto_do_calendario;
