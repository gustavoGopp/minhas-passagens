-- Agência ou companhia: a comparação de um voo por dia (coluna vendas de google_do_dia), sem
-- dados pessoais: só trecho, dias, nomes de quem vende e preços de mercado. Responde: quantas
-- comparações saíram? Em quantas a agência foi mais barata, e por quanto?
with v as (
  select
    visto_em,
    trim(origin) || '-' || trim(destination) as trecho,
    flight_date - visto_em as dias_antes,
    (vendas ->> 'companhia_cents')::bigint as companhia,
    vendas ->> 'agencia' as agencia,
    (vendas ->> 'agencia_cents')::bigint as agencia_cents,
    vendas ->> 'segura' as segura,
    (vendas ->> 'segura_cents')::bigint as segura_cents
  from public.google_do_dia
  where vendas is not null
)
select json_build_object(
  'comparacoes', (select count(*) from v),
  'com_os_dois_precos', (select count(*) from v where companhia is not null and agencia_cents is not null),
  'agencia_mais_barata', (select count(*) from v where agencia_cents < companhia),
  'agencia_segura_mais_barata', (select count(*) from v where segura_cents < companhia),
  'agencia_segura_30_reais_ou_mais', (select count(*) from v where companhia - segura_cents >= 3000),
  'diferenca_do_meio_reais', (
    select round((percentile_cont(0.5) within group (order by companhia - segura_cents) / 100)::numeric)
    from v where companhia is not null and segura_cents is not null
  ),
  'por_dia', (
    select coalesce(json_agg(r order by r.dia desc), '[]'::json) from (
      select
        visto_em as dia, trecho, dias_antes,
        round(companhia / 100.0) as companhia_reais,
        agencia, round(agencia_cents / 100.0) as agencia_reais,
        segura, round(segura_cents / 100.0) as segura_reais
      from v
    ) r
  )
) as vendas_do_voo;
