-- Quem vende o mesmo voo, e por quanto: a companhia, a agência mais barata e a mais barata sem
-- risco. O app compara um voo por dia, por duas semanas, para o dono decidir se os avisos de
-- preço devem olhar também as agências (aprovado por ele em 27/12/2026).
--
-- Só acrescenta uma coluna que pode ficar vazia: as regras de acesso de google_do_dia valem
-- para ela, e o app anterior a ignora. Pode rodar duas vezes.

alter table public.google_do_dia
  add column if not exists vendas jsonb check (jsonb_typeof(vendas) = 'object');

comment on column public.google_do_dia.vendas is
  'Preço da companhia e da agência para um voo: {"voo":"G31001","companhia_cents":30000,"agencia":"X","agencia_cents":27000,"segura":"X","segura_cents":27000}';
