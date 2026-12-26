-- O que o Google mostrou em cada dia (tabela google_do_dia), sem dados pessoais: só trechos,
-- datas, contagens e preços de mercado, nos últimos 30 dias. Responde: a guarda está em dia
-- (perto de 91 datas por trecho por dia)? O Google informa a faixa típica e o nível de preço
-- na ponte aérea? Que preços o trecho teve?
select json_build_object(
  'por_dia', (
    select coalesce(json_agg(r order by r.dia desc, r.trecho), '[]'::json) from (
      select
        visto_em as dia,
        trim(origin) || '-' || trim(destination) as trecho,
        count(menor_cents) as datas_do_calendario,
        bool_and(so_direto) as so_direto,
        round(min(menor_cents) / 100.0) as menor_reais,
        round((percentile_cont(0.5) within group (order by menor_cents) / 100)::numeric)
          as meio_reais,
        count(coalesce(voos, voos_com_conexao)) as datas_com_voos,
        count(faixa_de_cents) as com_faixa_tipica,
        count(nivel) as com_nivel,
        count(historico) as com_historico,
        max(jsonb_array_length(historico)) as pontos_do_historico
      from public.google_do_dia
      where visto_em > current_date - 30
      group by visto_em, origin, destination
    ) r
  ),
  'desde', (select min(visto_em) from public.google_do_dia),
  'linhas', (select count(*) from public.google_do_dia)
) as google_do_dia;
