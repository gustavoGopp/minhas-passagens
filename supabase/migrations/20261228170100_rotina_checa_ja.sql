-- Correção única de dados: a rotina checa os preços de novo 30 minutos depois da migração, já
-- com o app novo no ar. Sem isto, as telas da rotina, que só mostram o preço do Google nos
-- horários da pessoa, ficariam sem preço até a manhã seguinte. Só antecipa: monitor que ia
-- checar antes disso continua igual.
--
-- Roda uma vez só: grava a marca "rotina_google_antecipada" em app_config, com a contagem.
do $$
declare
  alterados integer := 0;
begin
  if exists (select 1 from public.app_config where key = 'rotina_google_antecipada') then
    return;
  end if;

  update public.price_monitors
    set next_check_at = now() + interval '30 minutes'
    where active and kind = 'weekly' and para is null and provider = 'travelpayouts'
      and next_check_at > now() + interval '30 minutes';
  get diagnostics alterados = row_count;

  insert into public.app_config (key, value)
  values ('rotina_google_antecipada',
    alterados || ' monitores em ' || to_char(now() at time zone 'UTC', 'YYYY-MM-DD'));
end $$;
