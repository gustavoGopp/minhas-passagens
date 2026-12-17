-- Gastos (issues 116 e 120): quantas passagens têm o valor escondido que somava em
-- dobro e quantas estão sem valor, pela regra de 16/12 (milhas contam as taxas;
-- dinheiro conta o valor pago). Só contagens por tipo de compra e situação: sem
-- valores, localizadores nem dados pessoais.
select coalesce(json_agg(r order by r.tipo, r.situacao), '[]'::json) as gastos from (
  select
    case when channel = 'miles' then 'milhas' else 'dinheiro' end as tipo,
    status as situacao,
    count(*) as passagens,
    count(*) filter (
      where channel <> 'miles' and taxes_cents is not null
    ) as dinheiro_com_taxas_escondidas,
    count(*) filter (
      where channel = 'miles' and amount_cents is not null
    ) as milhas_com_valor_escondido,
    count(*) filter (
      where currency = 'BRL'
        and (case when channel = 'miles' then taxes_cents else amount_cents end) is null
    ) as sem_valor
  from public.bookings
  group by 1, 2
) r;
