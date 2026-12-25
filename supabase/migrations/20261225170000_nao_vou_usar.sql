-- "Comprei, mas não vou usar": a marca de um trecho comprado que a pessoa não vai fazer.
-- A passagem continua guardada e nos gastos; saem o check-in, os avisos e o calendário.
--   nao_viajo:   não faz a viagem; o trecho não é cobrado.
--   outro_jeito: vai de outro jeito; o trecho volta a faltar comprar.
--   vazio:       vai usar.
-- Quem lê e quem grava é o dono do trecho, pelas regras que flights já tem.
-- Só acrescenta; o app anterior não usa a coluna. Idempotente.

alter table public.flights add column if not exists sem_uso text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'flights_sem_uso_check' and conrelid = 'public.flights'::regclass
  ) then
    alter table public.flights
      add constraint flights_sem_uso_check check (sem_uso in ('nao_viajo', 'outro_jeito'));
  end if;
end $$;
