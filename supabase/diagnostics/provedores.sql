-- Uso de cada provedor de preços, sem dados pessoais: só contagens. Quantas chaves
-- salvas por provedor, quantos monitores (ativos e no total) usam cada provedor e
-- quantas checagens cada um fez nos últimos 30 dias. Serve para decidir se a Duffel
-- sai do app ou ganha teto (PR 6 do plano de 02/12, M7).
select json_build_object(
  'chaves_salvas', (
    select coalesce(json_agg(r order by r.provedor), '[]'::json) from (
      select provider as provedor, count(*) as chaves
      from public.user_integrations
      group by provider
    ) r
  ),
  'monitores', (
    select coalesce(json_agg(r order by r.provedor), '[]'::json) from (
      select provider as provedor, count(*) as total, count(*) filter (where active) as ativos
      from public.price_monitors
      group by provider
    ) r
  ),
  'checagens_30_dias', (
    select coalesce(json_agg(r order by r.provedor), '[]'::json) from (
      select provider as provedor, count(*) as checagens, coalesce(sum(requests), 0) as requisicoes
      from public.price_checks
      where checked_at > now() - interval '30 days'
      group by provider
    ) r
  )
) as provedores;
