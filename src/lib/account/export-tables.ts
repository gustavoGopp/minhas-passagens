/**
 * Tabelas do usuário na exportação de dados. As de `EXTRA_EXPORT_COLUMNS` saem
 * por inteiro (pelo RLS do próprio usuário), com as colunas que fazem sentido
 * fora do app; ficam de fora só segredos: chaves de API cifradas, chaves do
 * push (endpoint, p256dh, auth), o token de vínculo do Telegram e a impressão
 * digital do link do calendário.
 * O teste confere que toda tabela com user_id nas migrações está aqui.
 */
export const CORE_EXPORT_TABLES = [
  "profiles",
  "user_integrations",
  "holiday_overrides",
  "bookings",
  "flights",
  "refunds_credits",
  "credit_uses",
] as const;

export const EXTRA_EXPORT_COLUMNS = {
  price_monitors: "*",
  price_checks: "*",
  price_observations: "*",
  price_alerts: "*",
  price_calendar_pilot: "*",
  notification_log: "*",
  push_subscriptions: "id, user_agent, created_at, last_seen_at",
  telegram_links: "chat_id, linked_at, updated_at",
  calendar_feeds: "created_at, last_fetched_at",
  mail_accounts:
    "provider, email, status, connected_at, last_refresh_ok_at, last_error, updated_at",
  mail_scans: "id, status, created_at, confirmed_at, finished_at, last_error",
  mail_messages: "provider_message_id, received_at, sender_domain, class, status, created_at",
  import_candidates: "id, received_at, draft, status, booking_id, decided_at, created_at",
  extracoes: "*",
  trechos_sem_viagem: "*",
  compras_de_mentira: "*",
  buscas_de_compra: "*",
  precos_do_dia: "*",
  telas_abertas: "*",
  google_do_dia: "*",
  respostas_do_teto: "*",
} as const;
