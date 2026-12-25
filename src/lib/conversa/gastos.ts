/**
 * As contas que a conversa sabe fazer com o que a pessoa pagou: o total de um período, só
 * de ônibus, só de avião ou de uma companhia, a passagem mais cara e a média por trecho.
 * O total geral é o mesmo da tela Gastos. Lógica pura.
 */
import { airlineName, isBus } from "@/lib/trips/airlines";
import type { BookingRow, FlightRow } from "@/lib/trips/draft";
import {
  apoioDoMes,
  nomeDoMes,
  resumoDoAno,
  rotaLegivel,
  semValorDoAno,
  vezes,
} from "@/lib/trips/gastos";
import { averageByRoute, otherCurrencyTotals, semValor, valorDa } from "@/lib/trips/reports";
import { formatBRL, formatMoney } from "@/lib/trips/summary";
import { campo, nota, viagem, type Bloco } from "./blocos";
import { partidaLocal, type Contexto } from "./contexto";
import type { PedidoDeGastos } from "./schema";

/** Quantas rotas entram na média. */
const MAX_ROTAS = 4;

export interface ContaDeGastos {
  /** g1, g2…, na ordem em que a IA pediu. */
  codigo: string;
  pedido: PedidoDeGastos;
  /** Quantas compras entraram na soma. */
  compras: number;
  /** Os dias dos trechos da passagem mais cara. */
  diasDaCara: string[];
  paraAIA: object;
  /** O que cada código mostra: g1, g1.cara e g1.media. */
  blocos: Map<string, Bloco[]>;
}

const MES = /^\d{4}-(0[1-9]|1[0-2])$/;

function nomeDoPeriodo(de: string, ate: string) {
  const [ano, fim] = [de.slice(0, 4), ate.slice(0, 4)];
  if (de === ate) return nomeDoMes(de);
  if (ano === fim && de.endsWith("-01") && ate.endsWith("-12")) return ano;
  return `${nomeDoMes(de)} a ${nomeDoMes(ate).toLowerCase()}`;
}

/** A conta pedida, ou o motivo de não dar, que a IA lê e corrige. */
export function somarGastos(
  p: PedidoDeGastos,
  c: Contexto,
  codigo: string,
): ContaDeGastos | { erro: string } {
  if (!MES.test(p.de) || !MES.test(p.ate) || p.de > p.ate)
    return { erro: "de e ate são meses YYYY-MM, o primeiro antes do último." };
  const trechos = new Map<string, FlightRow[]>();
  for (const f of [...c.viagens, ...c.historico])
    trechos.set(f.booking_id, [...(trechos.get(f.booking_id) ?? []), f]);
  const noPeriodo = (dia: string | null) =>
    !!dia && dia.slice(0, 7) >= p.de && dia.slice(0, 7) <= p.ate;
  const serve = (b: BookingRow) =>
    b.status !== "cancelled" &&
    noPeriodo(b.purchased_on) &&
    (p.meio === "tudo" || isBus(b.airline) === (p.meio === "onibus")) &&
    (p.companhia === "todas" || b.airline === p.companhia);
  const compras = [...c.passagens.values()].filter(serve);
  const tudo = p.meio === "tudo" && p.companhia === "todas";
  const periodo = nomeDoPeriodo(p.de, p.ate);
  const nome = tudo
    ? periodo
    : `${p.companhia === "todas" ? { tudo: "", onibus: "Só ônibus", aviao: "Só avião" }[p.meio] : `Só ${airlineName(p.companhia)}`}, ${periodo.toLowerCase()}`;

  const emReais = compras.filter((b) => b.currency === "BRL");
  const meses = c.meses.filter((m) => noPeriodo(m.month));
  const ano = tudo && periodo.length === 4 ? resumoDoAno(meses, periodo) : null;
  // O total geral segue a tela Gastos: canceladas contam e o reembolso desconta.
  const cents = tudo
    ? meses.reduce((n, m) => n + m.netCents, 0)
    : emReais.reduce((n, b) => n + (valorDa(b) ?? 0), 0);
  const faltaValor = compras.filter(semValor).length;
  const fora = otherCurrencyTotals(compras);
  const notas = [
    ano ? ano.apoio : tudo && meses.length === 1 ? apoioDoMes(meses[0]) : "",
    ano
      ? semValorDoAno(ano)
      : faltaValor && !(tudo && meses.length === 1)
        ? `${vezes(faltaValor, "passagem", "passagens")} sem valor, fora da soma.`
        : "",
    tudo ? "" : `${vezes(compras.length, "compra", "compras")}, sem as canceladas.`,
    fora.length
      ? `Fora da soma, em outra moeda: ${fora.map((x) => formatMoney(x.cents, x.currency)).join("; ")}.`
      : "",
  ].filter(Boolean);

  const blocos = new Map<string, Bloco[]>([
    [codigo, [{ tipo: "valor", nome, valor: formatBRL(cents) }, ...notas.map(nota)]],
  ]);
  const [cara] = emReais
    .filter((b) => valorDa(b) != null)
    .sort((a, b) => (valorDa(b) ?? 0) - (valorDa(a) ?? 0));
  if (cara)
    blocos.set(`${codigo}.cara`, [
      ...(trechos.get(cara.id) ?? []).map((f) => viagem(f, c.now)),
      campo("Pago", formatBRL(valorDa(cara) ?? 0)),
    ]);
  const medias = averageByRoute(
    compras,
    compras.flatMap((b) => trechos.get(b.id) ?? []),
  ).slice(0, MAX_ROTAS);
  if (medias.length)
    blocos.set(
      `${codigo}.media`,
      medias.map((m) =>
        campo(
          `Média de ${rotaLegivel(m.route)}, ${m.onibus ? "ônibus" : "avião"} (${vezes(m.legs, "trecho", "trechos")})`,
          formatBRL(m.avgCents),
        ),
      ),
    );
  return {
    codigo,
    pedido: p,
    compras: compras.length,
    diasDaCara: cara ? (trechos.get(cara.id) ?? []).map((f) => partidaLocal(f).slice(0, 10)) : [],
    blocos,
    paraAIA: {
      codigo,
      nome,
      total: formatBRL(cents),
      compras: compras.length,
      observacoes: notas,
      ...(cara
        ? { mais_cara: { codigo: `${codigo}.cara`, valor: formatBRL(valorDa(cara) ?? 0) } }
        : {}),
      ...(medias.length
        ? {
            media_por_trecho: {
              codigo: `${codigo}.media`,
              rotas: medias.map((m) => ({
                rota: rotaLegivel(m.route),
                tipo: m.onibus ? "ônibus" : "avião",
                media: formatBRL(m.avgCents),
              })),
            },
          }
        : {}),
    },
  };
}
