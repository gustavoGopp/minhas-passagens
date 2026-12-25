/**
 * O placar da compra de mentira no resumo de domingo (regra 13, aprovada pelo dono em
 * 24/12/2026; exemplos em placar.test.ts). Lógica pura.
 */
import { diffDays } from "@/lib/holidays/dates";
import { reaisCurtos } from "@/lib/prices/lista";
import { pernaDaSemana, type Trajeto } from "@/lib/prices/resolvidas";
import { trechoDe, type TrechoDaSemana } from "@/lib/semanas/sem-viagem";
import type { Rotina, Sentido } from "@/lib/semanas/semanas";
import { voosDoSentido } from "@/lib/semanas/voos-do-sentido";
import { isBus } from "@/lib/trips/airlines";
import { utcToLocal } from "@/lib/trips/time";

const DIAS_DE_TESTE = 28;

/** Uma linha de `compras_de_mentira`: o trecho e quanto o app pagaria. */
export interface CompraDeMentira extends TrechoDaSemana {
  price_cents: number;
  decidido_em: string;
}

/** Um voo ativo da pessoa; `valorCents` null: sem valor em reais (milhas, outra moeda). */
export interface VooComprado extends Trajeto {
  airline: string;
  valorCents: number | null;
}

/** Dias desde a primeira conferência de preço; null se nenhuma foi feita. */
const diasDeTeste = (inicio: string | null, hoje: string, timeZone: string) =>
  inicio && diffDays(utcToLocal(inicio, timeZone).slice(0, 10), hoje);

/** O teste começa na primeira conferência de preço e dura 4 semanas. */
export const testeAberto = (inicio: string | null, hoje: string, timeZone: string) =>
  (diasDeTeste(inicio, hoje, timeZone) || 0) < DIAS_DE_TESTE;

/** Quanto a pessoa pagou no mesmo trecho da mesma semana; null se não comprou ou não dá para saber. */
function pagoPelaPessoa(c: CompraDeMentira, rotina: Rotina, voos: VooComprado[]): number | null {
  const mesmoTrecho = (s: Sentido | null) => {
    if (!s) return false;
    const { de, para } = trechoDe(s, c.dia);
    return de === c.de && para === c.para;
  };
  const ida = mesmoTrecho(rotina.ida);
  const sentido = ida ? rotina.ida : mesmoTrecho(rotina.volta) ? rotina.volta : null;
  if (!sentido) return null;
  const [primeira] = pernaDaSemana(sentido.dias, c.dia);
  const daSemana = voosDoSentido(sentido, voos).get(primeira) ?? [];
  // Como no painel das semanas: a primeira ida, a última volta.
  const voo = ida ? daSemana[0] : daSemana.at(-1);
  return voo && !isBus(voo.airline) ? voo.valorCents : null;
}

/** As linhas do placar; null antes da primeira conferência ou depois das 4 semanas. */
export function placarDaMentira(input: {
  /** A primeira conferência de preço. */
  inicio: string | null;
  compras: CompraDeMentira[];
  /** Em ordem de partida. */
  voos: VooComprado[];
  rotina: Rotina;
  domingo: string;
  timeZone: string;
}): string[] | null {
  const { compras, voos, rotina, domingo, timeZone } = input;
  const dias = diasDeTeste(input.inicio, domingo, timeZone);
  if (typeof dias !== "number" || dias < 0 || dias >= DIAS_DE_TESTE) return null;
  const n = compras.length;
  const total = reaisCurtos(compras.reduce((s, c) => s + c.price_cents, 0));
  const titulo = `Compra de mentira (semana ${Math.floor(dias / 7) + 1} de 4)`;
  if (!n)
    return [titulo, "O app ainda não compraria nada: nenhum preço se confirmou dentro das regras."];
  const linhas = [
    titulo,
    n === 1
      ? `O app compraria 1 trecho, por ${total}.`
      : `O app compraria ${n} trechos, por ${total} no total.`,
  ];
  const emComum = compras.flatMap((c) => {
    const pago = pagoPelaPessoa(c, rotina, voos);
    return pago === null ? [] : [{ app: c.price_cents, pago }];
  });
  if (emComum.length) {
    const app = reaisCurtos(emComum.reduce((s, x) => s + x.app, 0));
    const pago = reaisCurtos(emComum.reduce((s, x) => s + x.pago, 0));
    const onde = emComum.length === 1 ? "No que" : `Nos ${emComum.length} que`;
    linhas.push(`${onde} você também comprou: app ${app}, você ${pago}.`);
  }
  return linhas;
}
