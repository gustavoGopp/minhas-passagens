import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { registrarFalha } from "@/lib/falhas";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  CONTAM_NO_TETO,
  contarHoje,
  inicioDoDiaEmSaoPaulo,
  somarGasto,
  type Gasto,
  type LinhaDeConsumo,
} from "./consumo-resumo";
import type { Chamada } from "./extract";
import { TETO_DIARIO_EXTRACOES } from "./limites";
import { MODELOS_PADRAO } from "./modelos";

// Consumo da leitura com IA (P25). A tabela `extracoes` só o servidor grava
// (docs/regras-de-acesso.md): por isso a chave de serviço, sempre filtrando pela
// pessoa. A pessoa lê as próprias linhas pelo cliente dela (resumoDoGasto).

export type OrigemDaExtracao = "automatica" | "varredura" | "envio";

export const DIAS_DE_CONSUMO = 400;

export const MENSAGEM_DO_TETO = `Teto diário de ${TETO_DIARIO_EXTRACOES} leituras com IA atingido. Continua amanhã.`;

/**
 * Reserva uma leitura ANTES da chamada à IA (B4; issue 62, item 1). A contagem e a
 * gravação acontecem juntas no banco, com a pessoa travada: duas leituras ao mesmo
 * tempo nunca passam juntas do teto, e a chamada cortada no meio continua contada.
 * Devolve o id da reserva, ou null se o teto do dia acabou. Origem fora do teto
 * (busca completa confirmada pelo dono) também reserva, só para ficar registrada.
 */
export async function reservarLeitura(
  userId: string,
  origem: OrigemDaExtracao,
  agora: number = Date.now(),
  admin: SupabaseClient = createSupabaseAdminClient(),
): Promise<number | null> {
  const { data, error } = await admin.rpc("reservar_leitura", {
    p_user: userId,
    p_origem: origem,
    // Só um rótulo até a chamada terminar: a troca pelo consumo real grava o modelo usado.
    p_modelo: MODELOS_PADRAO.padrao,
    p_contam: CONTAM_NO_TETO,
    p_inicio: inicioDoDiaEmSaoPaulo(agora),
    ...(CONTAM_NO_TETO.includes(origem) ? { p_teto: TETO_DIARIO_EXTRACOES } : {}),
  });
  if (error) throw new Error(`extracoes: ${error.message}`);
  return data == null ? null : Number(data);
}

const linhaDaChamada = (userId: string, origem: OrigemDaExtracao, c: Chamada) => ({
  user_id: userId,
  origem,
  modelo: c.modelo.slice(0, 100),
  reforco: c.reforco,
  resultado: c.resultado,
  motivo_parada: c.motivoParada?.slice(0, 40) ?? null,
  tokens_entrada: c.tokensEntrada,
  tokens_saida: c.tokensSaida,
  tokens_cache_leitura: c.tokensCacheLeitura,
  tokens_cache_escrita: c.tokensCacheEscrita,
});

/**
 * Grava uma linha por chamada à API. Com `reserva`, a primeira chamada troca a linha
 * reservada pelo consumo real e as outras (reforço) entram como linhas novas; se a IA
 * nem chegou a ser chamada, a reserva é devolvida. Nunca lança: o registro não derruba
 * a leitura (a reserva que sobrar continua contando no teto).
 */
export async function registrarChamadas(
  userId: string,
  origem: OrigemDaExtracao,
  chamadas: Chamada[],
  admin: SupabaseClient = createSupabaseAdminClient(),
  reserva?: number,
): Promise<void> {
  const [primeira, ...outras] = chamadas;
  const novas = reserva === undefined ? chamadas : outras;
  if (reserva !== undefined) {
    const troca = primeira
      ? await admin
          .from("extracoes")
          .update(linhaDaChamada(userId, origem, primeira))
          .eq("id", reserva)
          .eq("user_id", userId)
      : await admin.from("extracoes").delete().eq("id", reserva).eq("user_id", userId);
    if (troca.error) await registrarFalha("extracao:registrar-consumo", troca.error);
  }
  if (!novas.length) return;
  const { error } = await admin
    .from("extracoes")
    .insert(novas.map((c) => linhaDaChamada(userId, origem, c)));
  if (error) await registrarFalha("extracao:registrar-consumo", error);
}

/** Leituras de hoje (fuso de São Paulo) que contam no teto. */
export async function leiturasDeHoje(
  userId: string,
  agora: number = Date.now(),
  admin: SupabaseClient = createSupabaseAdminClient(),
): Promise<number> {
  const { count, error } = await admin
    .from("extracoes")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("reforco", false)
    .in("origem", CONTAM_NO_TETO)
    .gte("criado_em", inicioDoDiaEmSaoPaulo(agora));
  if (error) throw new Error(`extracoes: ${error.message}`);
  return count ?? 0;
}

/** Ainda cabe uma leitura hoje nesta origem? */
export async function cabeNoTeto(
  userId: string,
  origem: OrigemDaExtracao,
  agora: number = Date.now(),
  admin: SupabaseClient = createSupabaseAdminClient(),
): Promise<boolean> {
  if (!CONTAM_NO_TETO.includes(origem)) return true;
  return (await leiturasDeHoje(userId, agora, admin)) < TETO_DIARIO_EXTRACOES;
}

/**
 * Quanto a pessoa já gastou hoje (São Paulo, em US$) falando com o app, para o teto por dia
 * da conversa. Print e PDF enviados usam a mesma origem e entram na conta: ela erra para
 * menos gasto, nunca para mais.
 */
export async function gastoDoEnvioHoje(
  userId: string,
  agora: number = Date.now(),
  admin: SupabaseClient = createSupabaseAdminClient(),
): Promise<number> {
  const { data, error } = await admin
    .from("extracoes")
    .select(
      "modelo, reforco, tokens_entrada, tokens_saida, tokens_cache_leitura, tokens_cache_escrita",
    )
    .eq("user_id", userId)
    .eq("origem", "envio")
    .gte("criado_em", inicioDoDiaEmSaoPaulo(agora));
  if (error) throw new Error(`extracoes: ${error.message}`);
  return somarGasto((data ?? []) as LinhaDeConsumo[]).realUsd;
}

/** Gasto dos últimos 30 dias, lido pelo cliente da própria pessoa. */
export async function resumoDoGasto(
  cliente: SupabaseClient,
  userId: string,
  agora: number = Date.now(),
): Promise<Gasto & { hoje: number }> {
  const desde = new Date(agora - 30 * 86_400_000).toISOString();
  const { data, error } = await cliente
    .from("extracoes")
    .select(
      "criado_em, origem, modelo, reforco, tokens_entrada, tokens_saida, tokens_cache_leitura, tokens_cache_escrita",
    )
    .eq("user_id", userId)
    .gte("criado_em", desde)
    .limit(5000);
  if (error) throw new Error(`extracoes: ${error.message}`);
  const linhas = (data ?? []) as (LinhaDeConsumo & { criado_em: string; origem: string })[];
  return { ...somarGasto(linhas), hoje: contarHoje(linhas, agora) };
}

/** Limpeza da rotina diária: apaga o consumo com mais de DIAS_DE_CONSUMO dias. */
export async function limparConsumoAntigo(
  now: string,
  admin: SupabaseClient = createSupabaseAdminClient(),
): Promise<number> {
  const corte = new Date(Date.parse(now) - DIAS_DE_CONSUMO * 86_400_000).toISOString();
  const { count, error } = await admin
    .from("extracoes")
    .delete({ count: "exact" })
    .lt("criado_em", corte);
  if (error) throw new Error(`Falha ao limpar o consumo da IA: ${error.message}`);
  return count ?? 0;
}
