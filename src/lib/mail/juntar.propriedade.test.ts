// Teste de propriedade da regra que junta e-mails da mesma passagem (issue 114), com
// sorteio de semente fixa: 3.000 conjuntos de 2 a 5 e-mails fictícios, cada um em todas as
// ordens de chegada. Nasceu das revisões em sessão limpa do PR 148, que acharam passagens
// diferentes juntadas por um e-mail "ponte". O que nunca pode acontecer:
// - o resultado mudar com a ordem dos e-mails;
// - um e-mail sumir sem estar numa passagem;
// - uma passagem com dois códigos de companhia, com valores de códigos diferentes, com
//   nomes de passageiro diferentes ou de companhias diferentes;
// - uma passagem cancelada sem nenhum e-mail de cancelamento.
import { expect, it } from "vitest";
import { emptyDraft } from "@/lib/trips/draft";
import { decideCandidates, type Candidate } from "./dedupe";

let semente = 12345;
const r = () => (semente = (semente * 1103515245 + 12345) % 2147483648) / 2147483648;
const um = <T>(xs: T[]): T => xs[Math.floor(r() * xs.length)];
const TRECHOS = [
  ["SDU", "CGH", "2026-12-14T07:00"],
  ["SDU", "CGH", "2026-12-14T18:30"],
  ["CGH", "SDU", "2026-12-17T19:00"],
  ["SDU", "CGH", "2026-12-15T09:00"],
];
function gerar(n: number): Candidate[] {
  return Array.from({ length: n }, (_, i) => {
    const legs = [...new Set([um(TRECHOS), ...(r() < 0.4 ? [um(TRECHOS)] : [])])];
    const agencia = r() < 0.2;
    return {
      id: `e${i}`,
      receivedAt: `2026-11-0${1 + Math.floor(r() * 5)}T1${Math.floor(r() * 3)}:00:00Z`,
      draft: (() => {
        const locator = agencia
          ? um(["PED998877", "PED111222"])
          : um(["", "AAA111", "BBB222", "AAA111", "LLL999"]);
        return {
          ...emptyDraft(),
          source: "email" as const,
          airline: locator === "LLL999" ? "LA" : locator === "" ? um(["G3", "G3", "LA"]) : "G3",
          locator,
          channel: agencia ? ("agency" as const) : ("airline" as const),
          amount: r() < 0.45 ? um(["400,00", "350,00"]) : "",
          status: r() < 0.2 ? ("cancelled" as const) : ("active" as const),
          legs: legs.map(([origin, destination, departure_local]) => ({
            airline: "G3",
            flight_number: "",
            origin,
            destination,
            departure_local,
            arrival_local: "",
            passenger: um(["", "", "ANA", "BRUNO"]),
          })),
        };
      })(),
    };
  });
}
const cia6 = (c: Candidate) =>
  c.draft.channel !== "agency" && /^[A-Z0-9]{6}$/.test(c.draft.locator);
function permutacoes<T>(xs: T[]): T[][] {
  return xs.length < 2
    ? [xs]
    : xs.flatMap((x, i) =>
        permutacoes([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p]),
      );
}
it("juntar e-mails: nenhuma das garantias quebra em 3.000 conjuntos sorteados", () => {
  const ruins: string[] = [];
  for (let k = 0; k < 3000; k++) {
    const emails = gerar(2 + Math.floor(r() * 3));
    const ver = (lista: Candidate[]) => {
      const d = decideCandidates({ candidates: lista, bookings: [], flights: [] });
      return JSON.stringify(
        d
          .map((x) => [
            x.id,
            x.kind,
            x.coveredBy,
            x.junta?.de.slice().sort(),
            x.junta?.draft.status,
            x.junta?.draft.amount,
            x.junta?.draft.locator,
            x.desmarcada ?? false,
          ])
          .sort(),
      );
    };
    const base = ver(emails);
    const d = decideCandidates({ candidates: emails, bookings: [], flights: [] });
    const por = new Map(emails.map((e) => [e.id, e]));
    const problema = (m: string) =>
      ruins.length < 8 &&
      ruins.push(
        `${m}: ${JSON.stringify(emails.map((e) => [e.id, e.receivedAt.slice(8, 13), e.draft.locator, e.draft.channel[1], e.draft.amount, e.draft.status[0], e.draft.airline, e.draft.legs.map((l) => l.departure_local.slice(8) + l.origin[0] + l.passenger[0])]))} => ${base}`,
      );
    if (permutacoes(emails).some((p) => ver(p) !== base)) problema("ORDEM");
    for (const x of d) {
      if (
        x.kind === "duplicate" &&
        (!x.coveredBy || !d.find((y) => y.id === x.coveredBy && y.junta?.de.includes(x.id)))
      )
        problema("SUMIU");
      if (!x.junta) continue;
      const m = x.junta.de.map((id) => por.get(id)!);
      if (new Set(m.filter(cia6).map((c) => c.draft.locator)).size > 1)
        problema("DOIS CODIGOS DE CIA");
      const pagos = m.filter((c) => c.draft.amount);
      if (new Set(pagos.map((c) => c.draft.locator)).size > 1)
        problema("DOIS VALORES DE CODIGOS DIFERENTES");
      const nomes = m.map((c) => new Set(c.draft.legs.map((l) => l.passenger).filter(Boolean)));
      const codigos = new Set(m.map((c) => c.draft.locator).filter(Boolean));
      if (
        codigos.size > 1 &&
        nomes.some((a, i) =>
          nomes.some(
            (b, j) =>
              i < j &&
              a.size &&
              b.size &&
              ![...a].some((n) => b.has(n)) &&
              m[i].draft.locator !== m[j].draft.locator,
          ),
        )
      )
        problema("NOMES DIFERENTES");
      if (new Set(m.map((c) => c.draft.airline)).size > 1 && codigos.size !== 1)
        problema("CIAS DIFERENTES");
      if (!m.some((c) => c.draft.status === "cancelled") && x.junta.draft.status === "cancelled")
        problema("CANCELOU SEM CANCELAMENTO");
    }
  }
  expect(ruins).toEqual([]);
}, 120_000);
