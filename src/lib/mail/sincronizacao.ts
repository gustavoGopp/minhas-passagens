import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { exigir } from "@/lib/supabase/exigir";
import { registrarFalha } from "@/lib/falhas";
import { googleClient } from "./accounts";
import { conferenciaDevida, idsRecentes } from "./conferencia";
import { GmailError, listHistory } from "./gmail";
import { gmailProfile } from "./google-oauth";
import {
  accessToken,
  ACTIVE_STATUSES,
  latestScan,
  mudarEtapa,
  NA_FILA,
  type ScanStatus,
} from "./scan";

/**
 * A leitura automática do Gmail: descobre os e-mails novos e os põe na fila. Quem lê a
 * fila é a varredura (scan.ts), a mesma da busca completa.
 */

/** A conferência da noite só começa cada página se sobrar isto para a leitura de sempre. */
const FOLGA_DA_LEITURA_MS = 5_000;

/** Intervalo da sincronização contínua. */
export const SYNC_EVERY_MINUTES = 30;

/**
 * Sincronização contínua (agendador): para cada conta com a leitura automática
 * ligada, lê o histórico desde o último `history_id` e põe os e-mails novos numa
 * varredura do tipo "sync" (mesmo pré-filtro e extração, sem pedir confirmação).
 * Histórico expirado (404): refaz a busca dos últimos 30 dias.
 */
export async function syncAccounts(
  admin: SupabaseClient,
  now: string,
  deadline: number,
  f: typeof fetch = fetch,
  clock: () => number = Date.now,
): Promise<{ synced: number; found: number }> {
  if (!googleClient()) return { synced: 0, found: 0 };
  const cutoff = new Date(Date.parse(now) - SYNC_EVERY_MINUTES * 60_000).toISOString();
  const { data, error } = await admin
    .from("mail_accounts")
    .select("user_id, history_id, last_sync_at, conferida_em")
    .eq("status", "active")
    .eq("auto_sync", true)
    .order("last_sync_at", { ascending: true, nullsFirst: true })
    .limit(5);
  if (error) throw new Error(`mail_accounts: ${error.message}`);
  let synced = 0;
  let found = 0;
  for (const acc of data ?? []) {
    if (clock() >= deadline) break;
    if (acc.last_sync_at && (acc.last_sync_at as string) > cutoff) continue;
    const userId = acc.user_id as string;
    const current = await latestScan(admin, userId);
    const andando = current && ACTIVE_STATUSES.includes(current.status) ? current : null;
    // A busca completa espera a confirmação do custo: nela não entra nada sozinho.
    if (andando && andando.kind !== "sync") continue;
    try {
      const token = await accessToken(admin, userId, f);
      const ids = new Set<string>();
      // Antes do histórico: o que chegar durante a conferência vem nele, e não conta como esquecido.
      const ultimaConferencia = acc.conferida_em as string | null;
      const devida =
        conferenciaDevida(ultimaConferencia, now) ||
        (await buscaCompletaFalhouDepois(admin, userId, ultimaConferencia));
      const conferidos = devida
        ? await idsRecentes(
            token,
            f,
            undefined,
            () => clock() >= deadline - FOLGA_DA_LEITURA_MS,
          ).catch(async (e) => {
            await registrarFalha("agendador:conferencia-da-noite", e);
            return null;
          })
        : null;
      let historyId = (acc.history_id as string | null) ?? null;
      try {
        if (!historyId) throw new GmailError(404, "sem history_id");
        let page: string | null = null;
        let pages = 0;
        do {
          const r = await listHistory(token, historyId, page, f);
          r.ids.forEach((id) => ids.add(id));
          page = r.nextPageToken;
          if (r.historyId) historyId = r.historyId;
        } while (page && ++pages < 5);
      } catch (e) {
        if (!(e instanceof GmailError) || e.status !== 404) throw e;
        // O marcador novo é lido antes da busca: o que chegar durante ela vem na próxima.
        historyId = (await gmailProfile(token, f)).historyId || null;
        (await idsRecentes(token, f, 30, () => clock() >= deadline)).forEach((id) => ids.add(id));
      }
      const esquecidos = await unseen(
        admin,
        userId,
        (conferidos ?? []).filter((id) => !ids.has(id)),
      );
      if (esquecidos.length) {
        esquecidos.forEach((id) => ids.add(id));
        await registrarFalha(
          "agendador:conferencia-da-noite",
          `${esquecidos.length} e-mail(s) tinham ficado sem leitura e entraram na fila`,
        );
      }
      // Só o que ainda não foi visto (varreduras anteriores) entra na fila.
      const fresh = await unseen(admin, userId, [...ids]);
      if (fresh.length) {
        const scanId = andando?.id ?? (await novaSincronizacao(admin, userId));
        const { error: e2 } = await admin.from("mail_messages").upsert(
          fresh.map((id) => ({
            user_id: userId,
            scan_id: scanId,
            provider_message_id: id,
            status: "listed",
          })),
          { onConflict: "user_id,provider_message_id", ignoreDuplicates: true },
        );
        if (e2) throw new Error(`mail_messages: ${e2.message}`);
        if (andando) await incluirNaFila(admin, userId, andando.id, fresh);
        found += fresh.length;
      }
      found += await retomarParadas(admin, userId, now);
      if (conferidos) found += await soltarPresos(admin, userId, conferidos);
      exigir(
        await admin
          .from("mail_accounts")
          .update({
            last_sync_at: now,
            last_sync_ok_at: now,
            ...(conferidos ? { conferida_em: now } : {}),
            ...(historyId ? { history_id: historyId } : {}),
            last_error: null,
          })
          .eq("user_id", userId),
        "mail_accounts",
      );
      synced++;
    } catch (e) {
      await registrarFalha("agendador:gmail-sincronizacao", e);
      const marca = await admin
        .from("mail_accounts")
        .update({ last_sync_at: now, last_error: (e as Error).message.slice(0, 300) })
        .eq("user_id", userId);
      if (marca.error) await registrarFalha("agendador:gmail-sincronizacao", marca.error);
    }
  }
  return { synced, found };
}

/** Espera antes de retomar: chave recusada ou sem crédito não vira uma tentativa por rodada. */
const RETOMAR_DEPOIS_DE_MS = 3 * 3600_000;

/**
 * E-mails que ficaram na fila de uma leitura automática que já parou (erro no meio) passam
 * para a leitura em andamento, ou para uma nova. Fora disso: a busca completa (só anda com o
 * custo confirmado), a leitura cancelada pela pessoa e a que parou há pouco.
 */
async function retomarParadas(admin: SupabaseClient, userId: string, now: string): Promise<number> {
  const scans = () => admin.from("mail_scans").select("id").eq("user_id", userId);
  const limite = new Date(Date.parse(now) - RETOMAR_DEPOIS_DE_MS).toISOString();
  const fora = new Set<string>();
  for (const { data, error } of await Promise.all([
    scans().eq("kind", "full"),
    scans().in("status", ["cancelled", ...ACTIVE_STATUSES]),
    scans().gte("updated_at", limite),
  ])) {
    if (error) throw new Error(`mail_scans: ${error.message}`);
    for (const s of data ?? []) fora.add(s.id as string);
  }
  const deFora = `(${[...fora].join(",")})`;
  const conta = admin
    .from("mail_messages")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .in("status", NA_FILA);
  const { count, error } = await (fora.size ? conta.not("scan_id", "in", deFora) : conta);
  if (error) throw new Error(`mail_messages: ${error.message}`);
  if (!count) return 0;

  const atual = await latestScan(admin, userId);
  const andando = atual && ACTIVE_STATUSES.includes(atual.status) ? atual : null;
  if (andando && andando.kind !== "sync") return 0;
  const destino = andando?.id ?? (await novaSincronizacao(admin, userId));
  const muda = admin
    .from("mail_messages")
    .update({ scan_id: destino })
    .eq("user_id", userId)
    .in("status", NA_FILA);
  exigir(await (fora.size ? muda.not("scan_id", "in", deFora) : muda), "mail_messages");
  await mudarEtapa(admin, destino, "processing", { status: "filtering" });
  return count;
}

/**
 * A busca completa leva junto a fila da leitura automática. Se falha, a conferência não
 * espera a madrugada: os e-mails recentes ficariam presos com o app dizendo que leu tudo.
 */
async function buscaCompletaFalhouDepois(
  admin: SupabaseClient,
  userId: string,
  ultima: string | null,
): Promise<boolean> {
  if (!ultima) return false;
  const { data, error } = await admin
    .from("mail_scans")
    .select("id")
    .eq("user_id", userId)
    .eq("kind", "full")
    .eq("status", "error")
    .gt("updated_at", ultima)
    .limit(1);
  if (error) throw new Error(`mail_scans: ${error.message}`);
  return Boolean(data?.length);
}

/**
 * E-mails da última semana que ficaram na fila de uma busca completa parada, ou de uma
 * leitura cancelada, voltam para a leitura automática, que os leria de qualquer jeito. Os
 * antigos ficam: a busca completa só anda com o custo confirmado. A leitura automática que
 * parou com erro é de `retomarParadas`, que espera antes de tentar de novo.
 */
async function soltarPresos(
  admin: SupabaseClient,
  userId: string,
  recentes: string[],
): Promise<number> {
  const { data, error } = await admin
    .from("mail_scans")
    .select("id, kind, status")
    .eq("user_id", userId)
    .in("status", ["error", "cancelled"]);
  if (error) throw new Error(`mail_scans: ${error.message}`);
  const paradas = (data ?? [])
    .filter((s) => s.kind === "full" || s.status === "cancelled")
    .map((s) => s.id as string);
  if (!paradas.length) return 0;
  const presos: string[] = [];
  for (let i = 0; i < recentes.length; i += 200) {
    const r = await admin
      .from("mail_messages")
      .select("id")
      .eq("user_id", userId)
      .in("status", NA_FILA)
      .in("scan_id", paradas)
      .in("provider_message_id", recentes.slice(i, i + 200));
    if (r.error) throw new Error(`mail_messages: ${r.error.message}`);
    presos.push(...(r.data ?? []).map((m) => m.id as string));
  }
  if (!presos.length) return 0;
  const atual = await latestScan(admin, userId);
  const andando = atual && ACTIVE_STATUSES.includes(atual.status) ? atual : null;
  if (andando && andando.kind !== "sync") return 0;
  const destino = andando?.id ?? (await novaSincronizacao(admin, userId));
  for (let i = 0; i < presos.length; i += 200)
    exigir(
      await admin
        .from("mail_messages")
        .update({ scan_id: destino })
        .eq("user_id", userId)
        .in("id", presos.slice(i, i + 200)),
      "mail_messages",
    );
  await mudarEtapa(admin, destino, "processing", { status: "filtering" });
  return presos.length;
}

/**
 * Os e-mails novos entraram numa leitura que já andava. Se ela ia na etapa da IA, volta a
 * filtrar. Se acabou ou foi cancelada enquanto o app falava com o Gmail, fica como está e os
 * novos ganham outra. Se virou a busca completa, seguem nela.
 */
async function incluirNaFila(
  admin: SupabaseClient,
  userId: string,
  scanId: string,
  novos: string[],
): Promise<void> {
  if (await mudarEtapa(admin, scanId, "processing", { status: "filtering" })) return;
  const { data, error } = await admin
    .from("mail_scans")
    .select("status")
    .eq("id", scanId)
    .maybeSingle();
  if (error) throw new Error(`mail_scans: ${error.message}`);
  if (data && ACTIVE_STATUSES.includes(data.status as ScanStatus)) return;
  const outra = await novaSincronizacao(admin, userId);
  for (let i = 0; i < novos.length; i += 200)
    exigir(
      await admin
        .from("mail_messages")
        .update({ scan_id: outra })
        .eq("user_id", userId)
        .eq("scan_id", scanId)
        .eq("status", "listed")
        .in("provider_message_id", novos.slice(i, i + 200)),
      "mail_messages",
    );
}

async function novaSincronizacao(admin: SupabaseClient, userId: string): Promise<string> {
  const { data, error } = await admin
    .from("mail_scans")
    .insert({ user_id: userId, kind: "sync", status: "filtering" })
    .select("id")
    .single();
  if (error || !data) throw new Error(`mail_scans: ${error?.message}`);
  return data.id as string;
}

async function unseen(admin: SupabaseClient, userId: string, ids: string[]): Promise<string[]> {
  if (!ids.length) return [];
  const seen = new Set<string>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await admin
      .from("mail_messages")
      .select("provider_message_id")
      .eq("user_id", userId)
      .in("provider_message_id", ids.slice(i, i + 200));
    if (error) throw new Error(`mail_messages: ${error.message}`);
    for (const r of data ?? []) seen.add(r.provider_message_id as string);
  }
  return ids.filter((id) => !seen.has(id));
}

/** Aviso "Passagens novas no Gmail" (um por sincronização que achou voo a até 7 dias). */
export function syncFoundEvent(scanId: string, count: number) {
  return {
    key: `mail-sync:${scanId}`,
    title: "Passagens novas no Gmail",
    body: `Achei ${count === 1 ? "1 passagem nova" : `${count} passagens novas`} no seu e-mail, com voo nos próximos 7 dias. Confira para entrar no app.`,
    path: "/app/passagens/importar",
    urgent: false,
    botoes: [{ rotulo: "Conferir", href: "/app/passagens/importar" }],
  };
}
