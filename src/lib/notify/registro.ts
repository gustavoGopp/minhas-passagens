import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ENVIO_NAO_CONFIRMADO,
  outcomeOf,
  retryDecision,
  type AttemptState,
  type Channel,
  type Outcome,
} from "./delivery";
import { channelsFor, deliver, type ChannelConfig, type Recipient } from "./dispatch";
import type { NotifyEvent } from "./events";

// Registro dos avisos (notification_log): um registro por evento e por pessoa.
// M5: o aviso é anotado como "enviando" ANTES de sair. Se a anotação do resultado
// falhar depois do envio, o próximo ciclo vê "enviando" e não reenvia.

type Anotacao =
  | { status: "sending" }
  | { status: "sent"; channels: Channel[] }
  | { status: "failed"; error: string };

/** Grava a situação do aviso. Lança se o banco recusar: quem chama decide o que fazer. */
export async function anotarAviso(
  admin: SupabaseClient,
  userId: string,
  e: Pick<NotifyEvent, "key" | "title">,
  a: Anotacao,
  attempts: number,
  now: string,
) {
  const { error } = await admin.from("notification_log").upsert(
    {
      user_id: userId,
      event_key: e.key,
      title: e.title,
      channels: a.status === "sent" ? a.channels : [],
      status: a.status,
      attempts,
      last_error: a.status === "failed" ? a.error : null,
      last_attempt_at: now,
      sent_at: now,
    },
    { onConflict: "user_id,event_key" },
  );
  if (error) throw new Error(`notification_log: ${error.message}`);
}

/** Situação já anotada de um aviso (undefined se nunca foi tentado). */
async function situacaoAnotada(admin: SupabaseClient, userId: string, key: string) {
  const { data, error } = await admin
    .from("notification_log")
    .select("status, attempts, last_attempt_at, channels")
    .eq("user_id", userId)
    .eq("event_key", key)
    .maybeSingle();
  // Sem saber o que já foi enviado, não envia nada.
  if (error) throw new Error(`notification_log: ${error.message}`);
  return data ?? undefined;
}

export type Envio =
  | Outcome
  | { kind: "wait" }
  /** Já estava anotado como enviado (em `em`): nada saiu agora. */
  | { kind: "already_sent"; channels: Channel[]; em: string | null }
  /** Ficou em "enviando" (desde `em`) até esgotar as tentativas: nada sai mais. */
  | { kind: "gave_up"; error: string; em: string | null };

export interface OpcoesDeEnvio {
  /** Lê o registro antes de decidir (avisos de preço). */
  conferirRegistro?: boolean;
  /** Roda logo antes de anotar "enviando". Se lançar, nada sai. */
  antesDeSair?: () => Promise<void>;
}

/**
 * Envia um aviso no máximo uma vez por tentativa: anota "enviando", entrega e anota o
 * resultado. Sem conseguir anotar antes, nada sai. Sem canal configurado, nada é
 * anotado (o aviso volta a ser avaliado quando houver canal).
 *
 * `antes` é a situação que quem chama já conhece. Com `conferirRegistro`, o registro é
 * lido aqui (avisos de preço, cujo estado principal fica em price_alerts): aviso já
 * anotado como enviado volta como "already_sent" sem sair de novo; "enviando" recente
 * volta como "wait"; "enviando" que esgotou as tentativas volta como "gave_up", para
 * quem chama encerrar o aviso em vez de esperar para sempre. `antesDeSair` só roda
 * quando o aviso vai mesmo sair nesta chamada.
 */
export async function enviarUmaVez(
  admin: SupabaseClient,
  recipient: Recipient,
  e: NotifyEvent,
  cfg: ChannelConfig,
  now: string,
  antes?: AttemptState,
  { conferirRegistro = false, antesDeSair }: OpcoesDeEnvio = {},
): Promise<Envio> {
  let tentativas = antes?.attempts ?? 0;
  if (conferirRegistro) {
    const anotada = await situacaoAnotada(admin, recipient.userId, e.key);
    if (anotada?.status === "sent")
      return {
        kind: "already_sent",
        channels: (anotada.channels ?? []) as Channel[],
        em: anotada.last_attempt_at ?? null,
      };
    if (anotada?.status === "sending") {
      const estado: AttemptState = {
        status: "sending",
        attempts: Number(anotada.attempts),
        last_attempt_at: anotada.last_attempt_at ?? null,
      };
      const decisao = retryDecision(estado, now);
      if (decisao === "gave_up")
        return {
          kind: "gave_up",
          error: `${ENVIO_NAO_CONFIRMADO} depois de ${estado.attempts} tentativas`,
          em: estado.last_attempt_at,
        };
      if (decisao !== "attempt") return { kind: "wait" };
    }
    tentativas = Math.max(tentativas, Number(anotada?.attempts ?? 0));
  }
  if (!channelsFor(recipient, cfg).length) return { kind: "no_channel" };

  const attempts = tentativas + 1;
  await antesDeSair?.();
  await anotarAviso(admin, recipient.userId, e, { status: "sending" }, attempts, now);
  const outcome = outcomeOf(await deliver(recipient, e, cfg));
  await anotarAviso(
    admin,
    recipient.userId,
    e,
    outcome.kind === "sent"
      ? { status: "sent", channels: outcome.channels }
      : { status: "failed", error: outcome.kind === "failed" ? outcome.error : "sem canal" },
    attempts,
    now,
  );
  return outcome;
}
