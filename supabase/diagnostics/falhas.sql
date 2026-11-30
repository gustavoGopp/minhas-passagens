-- Registro de falhas do servidor (P23): quantas houve por origem nos últimos 7 dias
-- e o dia da última, sem o texto das mensagens (pode trazer dado pessoal). Para o
-- vigia (dono por configuração, 30/11), só o motivo, tirado de uma lista fechada de
-- mensagens fixas do código; qualquer outra vira "outro".
select json_build_object(
  'por_origem_7_dias', (
    select coalesce(json_agg(r order by r.falhas desc, r.origem), '[]'::json) from (
      select origem, count(*) as falhas, max(criado_em)::date as ultima
      from public.registro_falhas
      where criado_em > now() - interval '7 days'
      group by origem
    ) r
  ),
  'vigia_motivos_7_dias', (
    select coalesce(json_agg(r order by r.falhas desc, r.motivo), '[]'::json) from (
      select origem,
        case
          when mensagem ~ 'não enviado: (unavailable|own_email_only|invalid)$'
            then substring(mensagem from 'não enviado: ([a-z_]+)$')
          when mensagem in (
            'DONO_EMAIL não é um e-mail válido',
            'DONO_EMAIL não corresponde a nenhuma conta',
            'DONO_EMAIL corresponde a mais de uma conta',
            'conta do dono sem e-mail'
          ) then mensagem
          else 'outro'
        end as motivo,
        count(*) as falhas, max(criado_em)::date as ultima
      from public.registro_falhas
      where origem like 'vigia:%' and criado_em > now() - interval '7 days'
      group by 1, 2
    ) r
  ),
  'total_no_registro', (select count(*) from public.registro_falhas)
) as falhas;
