/**
 * O que a pessoa pode pedir quando a companhia cancela, atrasa ou muda o voo, e o pedido
 * pronto para copiar (tabela aprovada pelo dono em 24/12/2026, linhas 12 a 17). Regras da
 * Resolução 400 da ANAC, com a 813/2026: art. 12 (mudança programada), 21 e 28 (no dia do
 * voo) e 27 (espera). O app só escreve: quem pede é a pessoa. Lógica pura.
 */
import { airportTimeZone, findAirport, nomeCurto } from "@/lib/airports";
import { ddmm } from "@/lib/semanas/textos";
import { isBus } from "@/lib/trips/airlines";
import { DEFAULT_TZ, type BookingRow, type FlightRow } from "@/lib/trips/draft";
import { utcToLocal } from "@/lib/trips/time";
import { horaCurta } from "./desistencia";

const MINUTO = 60_000;
const HORAS_72 = 72 * 60 * MINUTO;
/** Atraso que dá as mesmas escolhas do cancelamento: mais do que isto. */
export const ATRASO_GRANDE_MIN = 240;

export type Direito =
  /** Passou do limite de minutos: outro voo ou o dinheiro, se o horário não servir. */
  | "mudou-muito"
  /** Mudança pequena, avisada com menos de 72 horas. */
  | "avisou-tarde";

export const ehInternacional = (f: { origin: string; destination: string }) =>
  !findAirport(f.origin) || !findAirport(f.destination);

export function direitoNaMudanca(m: {
  saiAntes: string;
  saiDepois: string;
  chegaAntes: string | null;
  chegaDepois: string | null;
  /** Quando a companhia avisou (o e-mail). */
  avisadoEm: string;
  internacional: boolean;
}): Direito | null {
  const minutos = (a: string | null, b: string | null) =>
    a && b ? Math.abs(Date.parse(b) - Date.parse(a)) / MINUTO : 0;
  const mudou = Math.max(minutos(m.saiAntes, m.saiDepois), minutos(m.chegaAntes, m.chegaDepois));
  if (mudou > (m.internacional ? 60 : 30)) return "mudou-muito";
  const emCima = Date.parse(m.saiAntes) - Date.parse(m.avisadoEm) < HORAS_72;
  return mudou > 0 && emCima ? "avisou-tarde" : null;
}

/** A frase que entra no aviso da mudança. */
export function textoDoDireito(d: Direito, internacional: boolean): string {
  return d === "mudou-muito"
    ? `Mudou mais de ${internacional ? "1 hora" : "30 minutos"}. Se foi a companhia e não servir, você pode pedir outro voo ou todo o dinheiro de volta.`
    : "Avisaram com menos de 3 dias. Se foi a companhia e não servir, você pode pedir outro voo ou todo o dinheiro de volta.";
}

/** A frase que entra no aviso do cancelamento por e-mail; `now` é quando ele é lido. */
export function textoDoCancelamento(f: FlightRow, now: string): string {
  if (isBus(f.airline)) return "Fale com quem vendeu a passagem.";
  if (noDiaDoVoo(f, now))
    return "Se foi a companhia, você pode escolher: outro voo sem pagar, todo o dinheiro de volta ou outro transporte.";
  const escolha = "você pode pedir outro voo ou todo o dinheiro de volta.";
  return avisadoEmCima(f, now)
    ? `Se foi a companhia, ${escolha}`
    : `Se foi a companhia e o voo que derem no lugar mudar mais de ${ehInternacional(f) ? "1 hora" : "30 minutos"}, ou não houver outro, ${escolha}`;
}

/** A tela com as saídas e o pedido pronto deste voo. */
export function telaDaAjuda(f: Pick<FlightRow, "id" | "booking_id">, caso: Caso): string {
  const p = new URLSearchParams({ voo: f.id, caso: caso.tipo });
  if (caso.tipo === "mudou") p.set("para", caso.para);
  if (caso.tipo === "atrasado") p.set("minutos", String(caso.minutos));
  return `/app/passagens/${f.booking_id}?ajuda=1&${p}`;
}

export type Caso =
  | { tipo: "cancelado" }
  | { tipo: "atrasado"; minutos: number }
  /** `para`: a nova saída. */
  | { tipo: "mudou"; para: string };

export interface Ajuda {
  titulo: string;
  /** O que a pessoa pode escolher; vazio quando a regra não dá escolha. */
  saidas: string[];
  notas: string[];
  /** O que pedir enquanto espera no aeroporto. */
  espera: string[];
  pedido: string | null;
}

const COMIDA = "Mais de 2 horas de espera: comida.";
const HOTEL =
  "Mais de 4 horas, tendo de passar a noite: hotel e transporte. Se você mora na cidade, pode ser só o transporte para casa.";

/**
 * O cancelamento é "no dia" desde a meia-noite do dia da saída, no aeroporto, e também nas
 * 12 horas antes dela: o voo de 0h30 cancelado às 22h é a mesma noite.
 */
export function noDiaDoVoo(f: Pick<FlightRow, "origin" | "departs_at">, now: string): boolean {
  return jaEODia(f, now) || Date.parse(f.departs_at) - Date.parse(now) <= 12 * 60 * MINUTO;
}

/** Já é o dia da saída, no aeroporto, sem contar a véspera. */
export function jaEODia(f: Pick<FlightRow, "origin" | "departs_at">, now: string): boolean {
  const tz = airportTimeZone(f.origin) ?? DEFAULT_TZ;
  return utcToLocal(now, tz).slice(0, 10) >= utcToLocal(f.departs_at, tz).slice(0, 10);
}

export const avisadoEmCima = (f: Pick<FlightRow, "departs_at">, now: string) =>
  Date.parse(f.departs_at) - Date.parse(now) < HORAS_72;

/** "O Santos Dumont", "o Galeão"; os outros, sem artigo. */
const COM_ARTIGO = ["SDU", "GIG"];
const comArtigo = (iata: string) => `${COM_ARTIGO.includes(iata) ? "o " : ""}${nomeCurto(iata)}`;
const doAeroporto = (iata: string) =>
  `${COM_ARTIGO.includes(iata) ? "do" : "de"} ${nomeCurto(iata)}`;

export function ajudaDoVoo(input: {
  caso: Caso;
  voo: FlightRow;
  passagem: Pick<BookingRow, "locator" | "channel" | "seller">;
  now: string;
}): Ajuda {
  const { caso, voo, passagem, now } = input;
  const seller = passagem.seller?.trim();
  const vendeu = `quem vendeu${seller ? ` (${seller})` : ""}`;
  const fato = { cancelado: "Voo cancelado", atrasado: "Voo atrasado", mudou: "Voo mudado" };
  if (isBus(voo.airline))
    return {
      titulo: "Ônibus",
      saidas: [],
      notas: [`Fale com ${vendeu}. As regras de voo cancelado são só para avião.`],
      espera: [],
      pedido: null,
    };

  const tz = airportTimeZone(voo.origin) ?? DEFAULT_TZ;
  const hoje = utcToLocal(now, tz).slice(0, 10);
  const quando = (iso: string) => {
    const local = utcToLocal(iso, tz);
    const dia = local.slice(0, 10) === hoje ? "hoje" : ddmm(local);
    return `${dia}, ${horaCurta(local.slice(11, 16))}`;
  };
  const meuVoo = `Meu voo de ${quando(voo.departs_at)}, ${doAeroporto(voo.origin)} para ${comArtigo(voo.destination)},`;
  const reserva = passagem.locator?.trim() ? ` Reserva ${passagem.locator.trim()}.` : "";
  const agencia =
    passagem.channel === "airline" ? [] : [`O dinheiro de volta você pede a ${vendeu}.`];
  const titulo = fato[caso.tipo];

  if (caso.tipo === "atrasado" && caso.minutos <= ATRASO_GRANDE_MIN)
    return {
      titulo,
      saidas: [],
      notas: ["Com mais de 4 horas de atraso, você pode escolher outro voo ou o dinheiro."],
      espera: [COMIDA],
      pedido: null,
    };

  if (caso.tipo === "atrasado" || (caso.tipo === "cancelado" && noDiaDoVoo(voo, now)))
    return {
      titulo,
      saidas: [
        "Outro voo, sem pagar nada, desta ou de outra companhia",
        "Todo o dinheiro de volta",
        "Outro transporte, por conta da companhia",
      ],
      notas: agencia,
      espera: [COMIDA, HOTEL],
      pedido: `${meuVoo} ${caso.tipo === "cancelado" ? "foi cancelado" : "está com mais de 4 horas de atraso"}.${reserva} Peço lugar no próximo voo disponível, seu ou de outra companhia, sem custo, como dizem os artigos 21 e 28 da Resolução 400 da ANAC.`,
    };

  // Avisado antes do dia: vale a regra da mudança programada.
  const limite = ehInternacional(voo) ? "1 hora" : "30 minutos";
  const mudou = caso.tipo === "mudou" ? `mudou para ${quando(caso.para)}` : "foi cancelado";
  const naoServe = caso.tipo === "mudou" ? " O novo horário não me serve." : "";
  return {
    titulo,
    saidas: ["Outro voo, sem pagar nada", "Todo o dinheiro de volta"],
    notas: [
      ...(caso.tipo === "cancelado" && !avisadoEmCima(voo, now)
        ? [`Vale se não derem outro voo ou se o novo mudar mais de ${limite}.`]
        : []),
      ...agencia,
    ],
    espera: [],
    pedido: `${meuVoo} ${mudou}.${reserva}${naoServe} Peço outro voo, sem custo, ou a devolução de tudo o que paguei, como diz o artigo 12 da Resolução 400 da ANAC.`,
  };
}
