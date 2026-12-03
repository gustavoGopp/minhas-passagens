-- PR 4 do plano de 02/12 (B2; issue 41, itens D5 e D6). Regras aprovadas pelo dono
-- em 02/12 (docs/regras-de-acesso.md). Idempotente.
--
-- segunda entrega: retira do usuário logado a troca de profiles.email. O app nunca
-- grava essa coluna pelo navegador (só o gatilho do primeiro login, com poder de
-- dono), então o app antigo que roda sobre o banco novo não perde nada.

-- 1. E-mail do perfil só muda pelo login: atualização por coluna, sem email (e sem
--    id, created_at e updated_at, que o banco preenche). Mesmo modelo da chave
--    cifrada em user_integrations. Coluna nova em profiles precisa entrar aqui.
revoke update on public.profiles from anon, authenticated;
grant update (
  display_name,
  timezone,
  uf,
  city_ibge,
  quiet_hours_start,
  quiet_hours_end,
  original_retention_days,
  holiday_city,
  show_optional_holidays,
  show_christian_holidays,
  show_jewish_holidays,
  jewish_israel,
  notify_telegram,
  notify_push,
  notify_email,
  home_city
) on public.profiles to authenticated;

-- 2. Crédito só se liga a passagem da própria pessoa.
drop policy if exists "refunds_credits: dono" on public.refunds_credits;
create policy "refunds_credits: dono" on public.refunds_credits
  for all using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and (
      booking_id is null
      or exists (
        select 1 from public.bookings b
        where b.id = refunds_credits.booking_id and b.user_id = auth.uid()
      )
    )
  );
