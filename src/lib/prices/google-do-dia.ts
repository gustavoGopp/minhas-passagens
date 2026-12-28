import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { registrarFalha } from "@/lib/falhas";
import type { CheckResult } from "./check";

// Guarda, sem prazo, o que o Google mostrou em cada dia (tabela google_do_dia): a base para
// dizer se um preço é barato, normal ou caro no trecho. Não gasta busca: só não joga fora o
// que já veio. Nunca lança: perder a cópia de um dia não pode derrubar a checagem.

const TABELA = "google_do_dia";
const ORIGEM_DA_FALHA = "precos:google-do-dia";

interface Trecho {
  userId: string;
  origin: string;
  destination: string;
  /** Dia da busca, no horário do aeroporto de origem (YYYY-MM-DD). */
  hoje: string;
}

type Linha = { flight_date: string } & Record<string, unknown>;

async function gravar(client: SupabaseClient, t: Trecho, linhas: Linha[]) {
  if (!linhas.length) return;
  try {
    // Só as colunas enviadas mudam: a busca por data não apaga o preço do calendário.
    const { error } = await client.from(TABELA).upsert(
      linhas.map((l) => ({
        user_id: t.userId,
        origin: t.origin.trim(),
        destination: t.destination.trim(),
        visto_em: t.hoje,
        ...l,
      })),
      { onConflict: "user_id,origin,destination,flight_date,visto_em" },
    );
    if (error) await registrarFalha(ORIGEM_DA_FALHA, error);
  } catch (e) {
    await registrarFalha(ORIGEM_DA_FALHA, e);
  }
}

/** O menor preço de cada dia, da busca de calendário. */
export const guardarCalendario = (
  client: SupabaseClient,
  t: Trecho,
  precos: { date: string; priceCents: number }[],
  soDireto: boolean,
) =>
  gravar(
    client,
    t,
    precos.map((p) => ({
      flight_date: p.date,
      menor_cents: p.priceCents,
      so_direto: soDireto,
    })),
  );

/** O preço de cada data da rotina, já nos horários e companhias da pessoa. */
export const guardarNoHorario = (
  client: SupabaseClient,
  t: Trecho,
  precos: { date: string; cents: number; filtro: string }[],
  em: string,
) =>
  gravar(
    client,
    t,
    precos.map((p) => ({
      flight_date: p.date,
      no_horario: { centavos: p.cents, em, filtro: p.filtro },
    })),
  );

/** Todos os voos das datas buscadas agora, e o que o Google diz do preço delas. */
export async function guardarBuscasPorData(
  client: SupabaseClient,
  t: Trecho,
  buscadas: string[],
  soDireto: boolean,
  r: Pick<CheckResult, "google" | "ofertasDoGoogle" | "opinioesDoGoogle">,
) {
  const responderam = new Set((r.google ?? []).filter((g) => g.respondeu).map((g) => g.date));
  const linhas = buscadas
    .filter((d) => responderam.has(d))
    .map((date) => {
      const opiniao = r.opinioesDoGoogle?.get(date);
      return {
        flight_date: date,
        [soDireto ? "voos" : "voos_com_conexao"]: r.ofertasDoGoogle
          .filter((o) => o.date === date && o.currency === "BRL")
          .map((o) => ({
            hora: o.time,
            cia: o.airline,
            centavos: o.priceCents,
            paradas: o.transfers,
          })),
        // Só o que veio: a busca do outro filtro, no mesmo dia, não é trocada por vazio.
        ...(opiniao?.faixa && {
          faixa_de_cents: opiniao.faixa.deCents,
          faixa_ate_cents: opiniao.faixa.ateCents,
        }),
        ...(opiniao?.nivel && { nivel: opiniao.nivel }),
        ...(opiniao?.historico.length && { historico: opiniao.historico }),
      };
    });
  // Uma gravação por data: juntas, a coluna que falta numa linha iria como vazia.
  await Promise.all(linhas.map((l) => gravar(client, t, [l])));
}
