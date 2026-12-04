// Teste de propriedade da importação contra passagens JÁ cadastradas (issue 115), com
// sorteio de semente fixa: 3.000 conjuntos de 1 ou 2 passagens cadastradas e 1 a 3 e-mails
// fictícios, cada um em todas as ordens de chegada. O que nunca pode acontecer:
// - o resultado mudar com a ordem dos e-mails;
// - uma remarcação ou um cancelamento apontar para passagem que não existe, ou a mesma
//   passagem receber duas propostas no mesmo lote;
// - um trecho cadastrado SAIR sem que um e-mail de cancelamento do grupo cite a rota e o
//   dia dele (ou a rota, quando o cancelamento traz o MESMO código da passagem: com o
//   mesmo código, a rota única vale como o mesmo trecho em outro dia);
// - a passagem ser CANCELADA sem que e-mails de cancelamento do grupo citem todos os
//   trechos dela;
// - um trecho cadastrado MUDAR de horário sem que um e-mail do grupo traga aquela rota
//   naquele horário;
// - entrar MARCADA uma proposta que tira trecho, que tem pergunta, que mexe em passagem
//   cancelada, ou um cancelamento que não veio com o mesmo código da passagem.
// - (revisão, rodada 1) entrar MARCADA uma mudança em que algum e-mail do grupo não tem o
//   código da passagem; entrar MARCADA como nova uma linha com exatamente os mesmos voos
//   de uma passagem cadastrada ativa; um cancelamento com o código de uma única passagem
//   ativa terminar em "Já cadastrada" sem aviso.
// - (linha aprovada em 04/12) entrar MARCADA uma remarcação ou um cancelamento em que algum
//   e-mail do grupo é mais antigo que a última mudança da passagem.
// Não cobre: se a passagem escolhida é a "certa" quando duas servem (aí a regra é não
// escolher), nem e-mails de verdade.
import { expect, it } from "vitest";
import { draftFromRows, emptyDraft, type BookingRow, type FlightRow } from "@/lib/trips/draft";
import { AVISO_CANCELA_OUTRO_TRECHO, decideCandidates, type Candidate } from "./dedupe";

let semente = 987654;
const r = () => (semente = (semente * 1103515245 + 12345) % 2147483648) / 2147483648;
const um = <T>(xs: T[]): T => xs[Math.floor(r() * xs.length)];

// [origem, destino, partida local, partida em UTC]
const TRECHOS = [
  ["SDU", "CGH", "2026-12-14T07:00", "2026-12-14T10:00:00.000Z"],
  ["SDU", "CGH", "2026-12-14T09:00", "2026-12-14T12:00:00.000Z"],
  ["SDU", "CGH", "2026-12-15T07:00", "2026-12-15T10:00:00.000Z"],
  ["CGH", "SDU", "2026-12-17T19:00", "2026-12-17T22:00:00.000Z"],
  ["CGH", "SDU", "2026-12-17T21:00", "2026-12-18T00:00:00.000Z"],
] as const;
const CODIGOS = ["AAA111", "BBB222", "PED998877", ""];

/** Um ou dois trechos, de rotas diferentes (ida, volta, ou os dois). */
function trechos() {
  const ida = um(TRECHOS.slice(0, 3));
  const volta = um(TRECHOS.slice(3));
  const sorteio = r();
  return sorteio < 0.4 ? [ida, volta] : sorteio < 0.75 ? [ida] : [volta];
}

function cadastradas(n: number): { bookings: BookingRow[]; flights: FlightRow[] } {
  const bookings: BookingRow[] = [];
  const flights: FlightRow[] = [];
  for (let i = 0; i < n; i++) {
    const locator = um(CODIGOS);
    bookings.push({
      id: `b${i}`,
      locator: locator || null,
      airline: "G3",
      seller: null,
      channel: locator.startsWith("PED") ? "agency" : "airline",
      amount_cents: r() < 0.8 ? 80000 : null,
      currency: "BRL",
      miles: null,
      taxes_cents: null,
      purchased_on: "2026-11-01",
      tag: "personal",
      status: r() < 0.15 ? "cancelled" : "active",
      source: "email",
      notes: null,
    });
    trechos().forEach(([origin, destination, , departs_at], j) =>
      flights.push({
        id: `b${i}-f${j}`,
        booking_id: `b${i}`,
        airline: "G3",
        flight_number: null,
        origin,
        destination,
        departs_at,
        arrives_at: null,
        passenger: null,
        checkin_done: false,
      }),
    );
  }
  return { bookings, flights };
}

function emails(n: number): Candidate[] {
  return Array.from({ length: n }, (_, i) => {
    const locator = um(CODIGOS);
    return {
      id: `e${i}`,
      receivedAt: `2026-12-0${1 + Math.floor(r() * 5)}T1${Math.floor(r() * 3)}:00:00Z`,
      draft: {
        ...emptyDraft(),
        source: "email" as const,
        airline: "G3",
        locator,
        channel: locator.startsWith("PED") ? ("agency" as const) : ("airline" as const),
        amount: r() < 0.25 ? "800,00" : "",
        status: r() < 0.3 ? ("cancelled" as const) : ("active" as const),
        legs: trechos().map(([origin, destination, departure_local]) => ({
          airline: "G3",
          flight_number: "",
          origin,
          destination,
          departure_local,
          arrival_local: "",
          passenger: "",
        })),
      },
    };
  });
}

function permutacoes<T>(xs: T[]): T[][] {
  return xs.length < 2
    ? [xs]
    : xs.flatMap((x, i) =>
        permutacoes([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p]),
      );
}

it("importação contra passagens cadastradas: nenhuma garantia quebra em 3.000 conjuntos sorteados", () => {
  const ruins: string[] = [];
  const porTipo = new Map<string, number>();
  for (let k = 0; k < 3000; k++) {
    const { bookings, flights } = cadastradas(1 + Math.floor(r() * 2));
    const lote = emails(1 + Math.floor(r() * 3));
    // Metade das passagens mudou pela última vez no meio do período dos e-mails.
    const alteradaEm = new Map(
      bookings.map((b) => [b.id, r() < 0.5 ? "2026-11-01T00:00:00Z" : "2026-12-03T10:30:00Z"]),
    );
    const decidir = (lista: Candidate[]) =>
      decideCandidates({ candidates: lista, bookings, flights, alteradaEm });
    const ver = (lista: Candidate[]) =>
      JSON.stringify(
        decidir(lista)
          .map((x) => [
            x.id,
            x.kind,
            x.bookingId,
            x.coveredBy,
            x.junta?.de.slice().sort(),
            x.junta?.draft.status,
            x.junta?.draft.legs.map((l) => `${l.id ?? ""}${l.origin}${l.departure_local}`),
            x.mudanca,
            x.aviso ?? null,
            x.pergunta ?? null,
            x.desmarcada ?? false,
          ])
          .sort(),
      );
    const base = ver(lote);
    const problema = (m: string) => {
      porTipo.set(m, (porTipo.get(m) ?? 0) + 1);
      if ((porTipo.get(m) ?? 0) > 2) return;
      ruins.push(
        `${m}: cadastradas ${JSON.stringify(bookings.map((b) => [b.id, b.locator, b.status, flights.filter((f) => f.booking_id === b.id).map((f) => f.origin + f.departs_at.slice(8, 16))]))} e-mails ${JSON.stringify(lote.map((e) => [e.id, e.receivedAt.slice(8, 13), e.draft.locator, e.draft.amount, e.draft.status[0], e.draft.legs.map((l) => l.origin + l.departure_local.slice(8))]))} => ${base}`,
      );
    };
    if (permutacoes(lote).some((p) => ver(p) !== base)) problema("ORDEM");

    const d = decidir(lote);
    const porId = new Map(lote.map((e) => [e.id, e]));
    const propostas = d.filter((x) => x.kind === "update" || x.kind === "cancel");
    if (new Set(propostas.map((x) => x.bookingId)).size !== propostas.length)
      problema("DUAS PROPOSTAS PARA A MESMA PASSAGEM");
    const voosDe = (legs: { origin: string; departure_local: string }[]) =>
      legs
        .map((l) => `${l.origin}${l.departure_local.slice(0, 16)}`)
        .sort()
        .join();
    for (const x of d.filter((y) => y.kind === "new" && !y.desmarcada)) {
      const draft = x.junta?.draft ?? porId.get(x.id)!.draft;
      const repetida = bookings.some(
        (b) =>
          b.status !== "cancelled" &&
          voosDe(
            draftFromRows(
              b,
              flights.filter((f) => f.booking_id === b.id),
            ).legs,
          ) === voosDe(draft.legs),
      );
      if (repetida) problema("NOVA MARCADA COM OS MESMOS VOOS DE UMA CADASTRADA");
    }
    for (const e of lote.filter((y) => y.draft.status === "cancelled" && y.draft.locator)) {
      const doCodigo = bookings.filter((b) => b.locator === e.draft.locator);
      if (doCodigo.length !== 1 || doCodigo[0].status === "cancelled") continue;
      const linha =
        d.find((y) => (y.junta?.de ?? [y.id]).includes(e.id)) ?? d.find((y) => y.id === e.id);
      if (linha?.kind === "duplicate" && linha.coveredBy === doCodigo[0].id && !linha.aviso)
        problema("CANCELAMENTO DO MESMO CODIGO SUMIU COMO JA CADASTRADA");
    }
    for (const x of propostas) {
      const passagem = bookings.find((b) => b.id === x.bookingId);
      if (!passagem) {
        problema("PROPOSTA PARA PASSAGEM QUE NAO EXISTE");
        continue;
      }
      const grupo = (x.junta?.de ?? [x.id]).map((id) => porId.get(id)!);
      const mudadaEm = Date.parse(alteradaEm.get(passagem.id)!);
      if (!x.desmarcada && grupo.some((e) => Date.parse(e.receivedAt) < mudadaEm))
        problema("E-MAIL ANTIGO MEXEU MARCADO");
      const cancelamentos = grupo.filter((e) => e.draft.status === "cancelled");
      const dia = (origin: string, local: string) => `${origin}${local.slice(0, 10)}`;
      const cancelados = new Set(
        cancelamentos.flatMap((e) => e.draft.legs.map((l) => dia(l.origin, l.departure_local))),
      );
      const citados = new Set(
        grupo.flatMap((e) =>
          e.draft.legs.map((l) => `${l.origin}${l.departure_local.slice(0, 16)}`),
        ),
      );
      const origemDe = (rota: string) => rota.slice(0, 3);
      const canceladosPeloCodigo = new Set(
        cancelamentos
          .filter((e) => passagem.locator && e.draft.locator === passagem.locator)
          .flatMap((e) => e.draft.legs.map((l) => l.origin)),
      );
      if (x.kind === "cancel") {
        const todos = (x.junta?.draft.legs ?? []).every((l) =>
          cancelados.has(dia(l.origin, l.departure_local)),
        );
        // Exceção: o cancelamento do mesmo código que cita outro trecho aparece, sempre
        // desmarcado e com aviso, para o dono decidir.
        const outroTrecho = x.aviso?.startsWith(AVISO_CANCELA_OUTRO_TRECHO) && x.desmarcada;
        if (!todos && !outroTrecho) problema("CANCELOU SEM CITAR TODOS OS TRECHOS");
        const peloCodigo = cancelamentos.every(
          (e) => passagem.locator && e.draft.locator === passagem.locator,
        );
        if (!x.desmarcada && !peloCodigo) problema("CANCELAMENTO MARCADO SEM O MESMO CODIGO");
        continue;
      }
      const m = x.mudanca ?? { muda: [], entra: [], sai: [] };
      if (
        m.sai.some(
          (t) =>
            !cancelados.has(dia(origemDe(t.rota), t.antes)) &&
            !canceladosPeloCodigo.has(origemDe(t.rota)),
        )
      )
        problema("TRECHO SAIU SEM CANCELAMENTO QUE O CITE");
      if (m.muda.some((t) => !citados.has(`${origemDe(t.rota)}${t.depois}`)))
        problema("TRECHO MUDOU SEM E-MAIL COM O HORARIO NOVO");
      if (m.entra.some((t) => !citados.has(`${origemDe(t.rota)}${t.depois}`)))
        problema("TRECHO ENTROU SEM E-MAIL QUE O CITE");
      const semOCodigo = grupo.some(
        (e) => !passagem.locator || e.draft.locator !== passagem.locator,
      );
      const duvida =
        semOCodigo || m.sai.length > 0 || x.pergunta || passagem.status === "cancelled";
      if (duvida && !x.desmarcada) problema("PROPOSTA COM DUVIDA VEIO MARCADA");
    }
  }
  expect(ruins).toEqual([]);
  expect(porTipo.size).toBe(0);
}, 120_000);
