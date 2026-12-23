-- Avisos de preço e histórico (issues 117 e 118), sem dados pessoais: só contagens.
--   avisos_60_dias: alertas por combinação de sinais; quantos estavam acima do alvo,
--     quantos foram entregues, quantos foram encerrados sem entrega (sem canal ou
--     depois das tentativas) e quantos ainda estão na fila.
--   observacoes_90_dias: por monitor ativo, quantas linhas de preço o app lê para a
--     média e o "menor já visto". Acima de 1000, a API corta e o app vê só a parte
--     mais recente (max_rows do Supabase).
select json_build_object(
  'avisos_60_dias', (
    select coalesce(json_agg(r order by r.sinais), '[]'::json) from (
      select
        array_to_string(a.signals, '+') as sinais,
        count(*) as alertas,
        count(*) filter (where a.price_cents > m.target_cents) as acima_do_alvo,
        count(*) filter (where a.sent_at is not null and a.channels <> '{}') as entregues,
        count(*) filter (where a.sent_at is not null and a.channels = '{}') as encerrados_sem_entrega,
        count(*) filter (where a.sent_at is null) as na_fila
      from public.price_alerts a
      join public.price_monitors m on m.id = a.monitor_id
      where a.created_at > now() - interval '60 days'
      group by 1
    ) r
  ),
  'observacoes_90_dias', (
    select coalesce(json_agg(r order by r.linhas desc), '[]'::json) from (
      select
        count(*) as linhas,
        count(distinct o.observed_at) as checagens,
        count(distinct o.flight_date) as datas,
        round(count(*)::numeric / nullif(count(distinct o.observed_at), 0), 1) as linhas_por_checagem,
        count(*) > 1000 as passa_de_1000
      from public.price_observations o
      join public.price_monitors m on m.id = o.monitor_id
      where m.active and o.observed_at > now() - interval '90 days'
      group by o.monitor_id
    ) r
  )
) as precos;
