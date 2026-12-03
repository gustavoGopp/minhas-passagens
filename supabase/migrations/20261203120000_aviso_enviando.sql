-- PR 7 do plano de 02/12 (M5): o aviso é anotado como "enviando" antes de sair, para
-- que uma falha na anotação do resultado não faça o mesmo aviso sair de novo a cada
-- ciclo. Só acrescenta um valor aceito em notification_log.status. Idempotente; o app
-- antigo (que só grava 'sent' e 'failed') continua funcionando.
alter table public.notification_log drop constraint if exists notification_log_status_check;
alter table public.notification_log
  add constraint notification_log_status_check check (status in ('sent', 'failed', 'sending'));
