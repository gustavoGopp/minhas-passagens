/**
 * O que a resposta da conversa mostra, em peças que a tela desenha (conversa-blocos.tsx):
 * uma viagem, um valor grande, um campo com nome ou uma nota. Lógica pura.
 */
import { airportTimeZone } from "@/lib/airports";
import { airlineName, isBus } from "@/lib/trips/airlines";
import { DEFAULT_TZ, type FlightRow } from "@/lib/trips/draft";
import { quandoSai } from "@/lib/trips/pendencias";
import { formatInZone } from "@/lib/trips/time";
import { numeroDoVoo } from "@/lib/trips/visual";

export interface Viagem {
  tipo: "viagem";
  /** "dom., 03/01/2027": o ano só aparece quando não é o de hoje. */
  dia: string;
  hora: string;
  rota: string;
  /** "Já saiu", "Hoje", "Amanhã" ou "Daqui a 10 dias". */
  falta: string;
  /** "Azul AD 6406" ou "Ônibus". */
  quem: string;
  nota?: string;
  codigo?: string;
  checkin?: "aberto" | "feito";
}
/** Um trecho da rotina sem passagem: leva à compra do voo visto ou ao monitor. */
export interface Falta {
  tipo: "falta";
  /** "Volta". */
  nome: string;
  /** "21 ou 22/01". */
  datas: string;
  rota: string;
  /** "R$ 240" e "qui 21/01 às 20:10, visto ontem". */
  preco?: { valor: string; quando: string };
  href: string;
}
export type Bloco =
  | Viagem
  | Falta
  | { tipo: "valor"; nome: string; valor: string }
  /** `antes`: o que valia, quando a mudança é de um valor para outro. */
  | { tipo: "campo"; nome: string; valor: string; antes?: string }
  | { tipo: "nota"; texto: string };

export const nota = (texto: string): Bloco => ({ tipo: "nota", texto });
export const campo = (nome: string, valor: string, antes?: string): Bloco => ({
  tipo: "campo",
  nome,
  valor,
  ...(antes ? { antes } : {}),
});

type Trecho = Pick<
  FlightRow,
  "origin" | "destination" | "departs_at" | "airline" | "flight_number"
>;
export const rota = (f: { origin: string; destination: string }) =>
  `${f.origin} → ${f.destination}`;
export const quando = (f: Pick<FlightRow, "origin" | "departs_at">, now: string) =>
  formatInZone(f.departs_at, airportTimeZone(f.origin) ?? DEFAULT_TZ, now);

export function viagem(
  f: Trecho,
  now: string,
  extra: Pick<Viagem, "nota" | "codigo" | "checkin"> = {},
): Viagem {
  const [dia, hora] = quando(f, now).split(" às ");
  const sai = quandoSai(f, now);
  return {
    tipo: "viagem",
    dia,
    hora,
    rota: rota(f),
    falta:
      Date.parse(f.departs_at) <= Date.parse(now)
        ? "Já saiu"
        : (sai.falta ?? sai.quando.split(",")[0]),
    quem: isBus(f.airline)
      ? "Ônibus"
      : [airlineName(f.airline), numeroDoVoo(f.flight_number, f.airline)].filter(Boolean).join(" "),
    ...extra,
  };
}

/** A peça em uma linha, como a pessoa a lê. `codigo`: false deixa o localizador de fora. */
export function emTexto(b: Bloco, codigo = true): string {
  switch (b.tipo) {
    case "viagem":
      return [
        `${b.dia} às ${b.hora}`,
        b.rota,
        b.quem,
        b.nota,
        codigo && b.codigo && `código ${b.codigo}`,
        b.checkin && `check-in ${b.checkin}`,
      ]
        .filter(Boolean)
        .join(", ");
    case "falta":
      return [
        `${b.nome}: falta comprar, ${b.datas}`,
        b.rota,
        b.preco ? `${b.preco.valor}, ${b.preco.quando}` : "sem preço visto",
      ].join(", ");
    case "valor":
      return `${b.nome}: ${b.valor}`;
    case "campo":
      return `${b.nome}: ${b.antes ? `de ${b.antes} para ` : ""}${b.valor}`;
    case "nota":
      return b.texto;
  }
}
