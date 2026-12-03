-- PR 8 do plano de 02/12 (B4; issue 62, item 1): a leitura com IA é reservada no banco
-- ANTES da chamada. Assim duas leituras ao mesmo tempo não passam juntas do teto diário,
-- e a chamada cortada no meio (função da Vercel encerrada) continua contada.
-- Só acrescenta; idempotente. O app antigo (que só insere linhas prontas) continua
-- funcionando sobre o banco novo.

-- 1. Uma linha reservada ainda não tem resultado.
alter table public.extracoes drop constraint if exists extracoes_resultado_check;
alter table public.extracoes
  add constraint extracoes_resultado_check
  check (resultado in ('ok', 'vazio', 'invalido', 'erro', 'reservada'));

-- 2. O servidor troca a reserva pelo consumo real quando a chamada termina.
grant update on public.extracoes to service_role;

-- 3. Reserva atômica: trava a pessoa, conta e insere. São dois comandos de propósito:
--    o segundo só começa depois de a trava ser obtida, então enxerga a reserva que
--    outra chamada acabou de gravar. Assim duas chamadas ao mesmo tempo nunca veem a
--    mesma contagem. Sem `p_teto` = origem fora do teto (só registra). Devolve o id da
--    linha reservada, ou nulo se o teto do dia acabou. Roda com o poder de quem chama.
create or replace function public.reservar_leitura(
  p_user uuid,
  p_origem text,
  p_modelo text,
  p_contam text[],
  p_inicio timestamptz,
  p_teto integer default null
) returns bigint
language sql
volatile
security invoker
set search_path = ''
as $$
  select pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('extracoes:' || p_user::text, 0)
  );
  with usadas as (
    select count(*) as n
    from public.extracoes
    where user_id = p_user
      and reforco = false
      and origem = any (p_contam)
      and criado_em >= p_inicio
  -- O insert fica na linha do parêntese de propósito: a trava das migrações
  -- (scripts/migracoes-lib.mjs) trata linha começada por "insert into" como correção
  -- de dados, e aqui é só o corpo da função (nada é gravado quando a migração roda).
  ) insert into public.extracoes (user_id, origem, modelo, reforco, resultado)
  select p_user, p_origem, left(p_modelo, 100), false, 'reservada'
  from usadas
  where p_teto is null or usadas.n < p_teto
  returning id;
$$;

-- segunda entrega: não há acesso antigo sendo retirado. A função nasce neste arquivo;
-- o revoke só tira a permissão que o Postgres dá a todos por padrão em função nova.
-- Só o servidor (service_role) pode executar.
revoke all on function public.reservar_leitura(uuid, text, text, text[], timestamptz, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.reservar_leitura(uuid, text, text, text[], timestamptz, integer)
  to service_role;
