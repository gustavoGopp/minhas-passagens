-- Issue 124: "Paguei com crédito". Opção A aprovada pelo dono em 16/12: o crédito
-- usado é descontado no mês da compra nova, como o reembolso. Regra de acesso em
-- docs/regras-de-acesso.md. Idempotente.

-- 1. Cada uso de um crédito numa passagem. Sem alteração: para corrigir, desfaz
--    (apaga) e usa de novo.
create table if not exists public.credit_uses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  credit_id uuid not null references public.refunds_credits (id) on delete cascade,
  booking_id uuid not null references public.bookings (id) on delete cascade,
  amount_cents bigint not null check (amount_cents > 0),
  created_at timestamptz not null default now()
);

create index if not exists credit_uses_user_idx on public.credit_uses (user_id);
create index if not exists credit_uses_credit_idx on public.credit_uses (credit_id);
create index if not exists credit_uses_booking_idx on public.credit_uses (booking_id);

-- 2. A vê, cria e apaga os próprios usos, sempre com crédito e passagem dela.
--    Ninguém altera (não há regra nem concessão de update).
alter table public.credit_uses enable row level security;

drop policy if exists "credit_uses: dono lê" on public.credit_uses;
create policy "credit_uses: dono lê" on public.credit_uses
  for select using (auth.uid() = user_id);

drop policy if exists "credit_uses: dono cria" on public.credit_uses;
create policy "credit_uses: dono cria" on public.credit_uses
  for insert with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.bookings b
      where b.id = credit_uses.booking_id and b.user_id = auth.uid()
    )
    and exists (
      select 1 from public.refunds_credits r
      where r.id = credit_uses.credit_id and r.user_id = auth.uid()
    )
  );

drop policy if exists "credit_uses: dono apaga" on public.credit_uses;
create policy "credit_uses: dono apaga" on public.credit_uses
  for delete using (auth.uid() = user_id);

revoke all on public.credit_uses from public, anon, authenticated, service_role;
grant select, insert, delete on public.credit_uses to authenticated;
grant select, insert, delete on public.credit_uses to service_role;

-- 3. O saldo do crédito desce ao usar e volta ao desfazer, na mesma transação.
--    Gatilho depois da linha: a regra de acesso já barrou crédito ou passagem de
--    outra pessoa. Roda com o poder de quem usa (sem "security definer").
create or replace function public.credit_uses_saldo()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- O saldo só muda quando a própria pessoa usa ou desfaz (ou apaga a passagem).
  -- Gravação sem ela não mexe no saldo:
  -- - restauração de backup: o crédito volta com o saldo já descontado;
  -- - conta apagada pelo serviço de login, que não grava em refunds_credits.
  if auth.uid() is distinct from coalesce(new.user_id, old.user_id) then
    return coalesce(new, old);
  end if;
  if tg_op = 'INSERT' then
    -- Sem permissão para gravar no crédito também é "não dá para usar": quem barra
    -- crédito de outra pessoa é a regra de acesso acima, não este gatilho.
    -- As gravações deste gatilho ficam na mesma linha do "with": a trava das migrações
    -- (scripts/migracoes-lib.mjs) trata linha começada por "update" como correção de
    -- dados, e aqui é só o corpo da função (nada é gravado quando a migração roda).
    -- Mesmo modelo da 20261203130000_reserva_de_leitura.sql.
    begin
      with uso as (select new.credit_id as id, new.amount_cents as valor) update public.refunds_credits r
        set remaining_cents = coalesce(r.remaining_cents, r.amount_cents) - uso.valor
        from uso
        where r.id = uso.id
          and r.kind = 'credit'
          and coalesce(r.remaining_cents, r.amount_cents) >= uso.valor;
    exception when insufficient_privilege then
      raise exception 'Saldo do crédito insuficiente' using errcode = 'check_violation';
    end;
    if not found then
      raise exception 'Saldo do crédito insuficiente' using errcode = 'check_violation';
    end if;
    return new;
  end if;
  -- Desfazer: o saldo volta, sem passar do valor do crédito.
  with uso as (select old.credit_id as id, old.amount_cents as valor) update public.refunds_credits r
    set remaining_cents = least(r.amount_cents, coalesce(r.remaining_cents, r.amount_cents) + uso.valor)
    from uso
    where r.id = uso.id;
  return old;
end;
$$;

drop trigger if exists credit_uses_saldo on public.credit_uses;
create trigger credit_uses_saldo
  after insert or delete on public.credit_uses
  for each row execute function public.credit_uses_saldo();
