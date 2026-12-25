// "As 24 horas para desistir": linhas 1 a 11 da tabela aprovada pelo dono em 24/12/2026
// (https://claude.ai/artifact/WQBBbZFELbeN1PxNGx3LED). Mudar um exemplo pede aprovação dele.
// Mora no Rio: ida SDU → CGH (domingo depois das 12h ou segunda até 8h) e volta CGH → SDU
// (quinta depois das 18h ou sexta até 13h). Hoje é quinta, 24/12/2026.
import { describe, expect, it } from "vitest";
import { getHolidays } from "@/lib/holidays";
import { decideCandidates } from "@/lib/mail/dedupe";
import { eventoDaMudanca, type EmailPendente } from "@/lib/mail/mudancas";
import { prontosParaEnviar, saiAntesDoSilencioAcabar } from "@/lib/notify/events";
import { PONTE_AEREA } from "@/lib/prices/rule";
import type { SemViagem } from "@/lib/semanas/sem-viagem";
import { rotinaDe } from "@/lib/semanas/semanas";
import { emptyDraft, type BookingDraft, type BookingRow, type FlightRow } from "@/lib/trips/draft";
import { localToUtc } from "@/lib/trips/time";
import { avisosDeCompra } from "./avisos";
import { comprasDoGmail, prazoParaDesistir, type EmailDaPassagem } from "./desistencia";

const em = (local: string) => localToUtc(local, "America/Sao_Paulo");
const RIO = "Rio de Janeiro";
const ROTINA = rotinaDe(
  [
    { id: "para-sp", active: true, ...PONTE_AEREA.rioSp },
    { id: "para-rio", active: true, ...PONTE_AEREA.spRio },
  ],
  RIO,
);
const COMPRA = "2026-12-24T14:07";

type Trecho = [rota: string, sai: string];
function email(
  id: string,
  trechos: Trecho[],
  campos: Partial<BookingDraft> & { recebido?: string; classe?: string } = {},
): EmailPendente {
  const { recebido = COMPRA, classe = "confirmation", ...resto } = campos;
  const airline = resto.airline ?? "LA";
  return {
    id,
    classe,
    receivedAt: em(recebido),
    draft: {
      ...emptyDraft(),
      source: "email",
      airline,
      locator: `COD${id.toUpperCase()}`,
      amount: "412,00",
      purchased_on: recebido.slice(0, 10),
      ...resto,
      legs: trechos.map(([rota, departure_local]) => ({
        airline,
        flight_number: "",
        origin: rota.split(">")[0],
        destination: rota.split(">")[1],
        departure_local,
        arrival_local: "",
        passenger: "",
      })),
    },
  };
}

function cadastrada(id: string, trechos: Trecho[], campos: Partial<BookingRow> = {}) {
  const booking: BookingRow = {
    id,
    locator: `APP${id.toUpperCase()}`,
    airline: "G3",
    seller: null,
    channel: "airline",
    amount_cents: 33800,
    currency: "BRL",
    miles: null,
    taxes_cents: null,
    purchased_on: "2026-12-02",
    tag: "personal",
    status: "active",
    source: "email",
    notes: null,
    ...campos,
  };
  const flights = trechos.map(([rota, sai], i): FlightRow => ({
    id: `${id}-${i}`,
    booking_id: id,
    airline: booking.airline,
    flight_number: null,
    origin: rota.split(">")[0],
    destination: rota.split(">")[1],
    departs_at: em(sai),
    arrives_at: null,
    passenger: null,
    checkin_done: false,
  }));
  return { booking, flights };
}

interface Caso {
  emails?: EmailPendente[];
  noApp?: ReturnType<typeof cadastrada>[];
  importados?: EmailDaPassagem[];
  marcas?: SemViagem[];
  agora?: string;
}
function avisos(c: Caso) {
  const emails = c.emails ?? [];
  const bookings = (c.noApp ?? []).map((p) => p.booking);
  const flights = (c.noApp ?? []).flatMap((p) => p.flights);
  const now = em(c.agora ?? "2026-12-24T14:20");
  const decisions = decideCandidates({ candidates: emails, bookings, flights });
  return avisosDeCompra({
    compras: comprasDoGmail({
      decisions,
      candidates: emails,
      importados: c.importados ?? [],
      bookings,
      flights,
    }),
    bookings,
    flights,
    rotina: ROTINA,
    marcas: c.marcas ?? [],
    holidays: [
      ...getHolidays(2026, { uf: "RJ", city: "RJ-RJ", tambem: [{ uf: "SP", city: "SP-SP" }] }),
      ...getHolidays(2027, { uf: "RJ", city: "RJ-RJ", tambem: [{ uf: "SP", city: "SP-SP" }] }),
    ],
    homeCity: RIO,
    now,
  });
}
const textos = (c: Caso) => avisos(c).map((a) => `${a.titulo}. ${a.texto} ${a.fecho}`);
/** Seis voltas de quinta à noite, sempre de Congonhas, nas semanas anteriores. */
const DE_CONGONHAS = ["11-12", "11-19", "11-26", "12-03", "12-10", "12-17"].map((d, i) =>
  cadastrada(`v${i}`, [["CGH>SDU", `2026-${d}T19:00`]]),
);

describe("as 24 horas para desistir", () => {
  it("linha 1: a segunda volta para 18/03 é avisada com o prazo", () => {
    const [aviso, ...resto] = avisos({
      emails: [email("a", [["CGH>SDU", "2027-03-18T19:30"]])],
      noApp: [cadastrada("b", [["CGH>SDU", "2027-03-18T19:00"]])],
    });
    expect(resto).toEqual([]);
    expect(aviso.titulo).toBe("Confira a compra de qui 18/03 às 19:30, CGH → SDU");
    expect(aviso.texto).toBe("Já existe outra passagem CGH → SDU para 18/03: Gol das 19:00.");
    expect(aviso.fecho).toBe("Dá para desistir desta sem custo até sexta, 14h07.");
  });

  it("linha 1: duas voltas na mesma semana, em dias diferentes, também", () => {
    expect(
      textos({
        emails: [email("a", [["CGH>SDU", "2027-03-19T07:00"]])],
        noApp: [cadastrada("b", [["CGH>SDU", "2027-03-18T19:00"]])],
      }),
    ).toEqual([
      "Confira a compra de sex 19/03 às 07:00, CGH → SDU. Duas voltas na mesma semana: qui 18/03 e sex 19/03. Dá para desistir desta sem custo até sexta, 14h07.",
    ]);
  });

  it("linha 1: já importada, o aviso é o mesmo e toma o lugar do aviso de repetida", () => {
    const pedido = {
      noApp: [
        cadastrada("b", [["CGH>SDU", "2027-03-18T19:00"]]),
        cadastrada("c", [["CGH>SDU", "2027-03-18T19:30"]], {
          airline: "LA",
          purchased_on: "2026-12-24",
        }),
      ],
      importados: [
        {
          id: "a",
          bookingId: "c",
          classe: "confirmation",
          receivedAt: em(COMPRA),
          compradaEm: "2026-12-24",
        },
      ],
    };
    const [aviso] = avisos(pedido);
    expect(aviso.key).toBe("compra:a");
    expect(aviso.path).toBe("/app/passagens/c");
    expect(aviso.cobre).toEqual(["dup:CGH→SDU|2027-03-18"]);
  });

  it("linha 2: compra normal não gera aviso, mas tem prazo", () => {
    const e = email("a", [["CGH>SDU", "2027-03-18T19:30"]]);
    expect(textos({ emails: [e] })).toEqual([]);
    const [compra] = comprasDoGmail({
      decisions: decideCandidates({ candidates: [e], bookings: [], flights: [] }),
      candidates: [e],
      importados: [],
      bookings: [],
      flights: [],
    });
    expect(prazoParaDesistir(compra, em("2026-12-24T15:00"))).toEqual({
      ate: em("2026-12-25T14:07"),
      noLimite: false,
    });
  });

  it("linha 3: volta de quinta às 7h está fora do horário de sempre", () => {
    expect(textos({ emails: [email("a", [["CGH>SDU", "2027-01-14T07:00"]])] })).toEqual([
      "Confira a compra de qui 14/01 às 07:00, CGH → SDU. Foi isso mesmo? Sua volta costuma ser quinta a partir de 18:00 · sexta até 13:00. Dá para desistir desta sem custo até sexta, 14h07.",
    ]);
  });

  it("linha 3: vale para o dia e para o sentido", () => {
    for (const [rota, sai] of [
      ["SDU>CGH", "2027-01-13T07:00"],
      ["CGH>SDU", "2027-01-17T19:00"],
    ])
      expect(textos({ emails: [email("a", [[rota, sai]])] })[0]).toContain("Foi isso mesmo?");
  });

  it("linha 3: viagem para outra cidade não é da rotina e não é cobrada", () => {
    expect(textos({ emails: [email("a", [["SDU>BSB", "2027-01-13T07:00"]])] })).toEqual([]);
  });

  it("linha 3: feriado na segunda muda a ida para terça cedo, e isso não é fora da rotina", () => {
    expect(textos({ emails: [email("a", [["SDU>CGH", "2027-01-26T07:00"]])] })).toEqual([]);
  });

  it("linha 4: saída de Guarulhos, quando quase sempre é Congonhas", () => {
    expect(
      textos({ emails: [email("a", [["GRU>SDU", "2027-01-14T19:00"]])], noApp: DE_CONGONHAS }),
    ).toEqual([
      "Confira a compra de qui 14/01 às 19:00, GRU → SDU. O aeroporto é GUARULHOS, não Congonhas. Dá para desistir desta sem custo até sexta, 14h07.",
    ]);
  });

  it("linha 5: semana marcada com “Não viajo”", () => {
    const marcas = [{ id: "m", de: "São Paulo", para: RIO, dia: "2027-01-14" }];
    expect(
      textos({ emails: [email("a", [["CGH>SDU", "2027-01-14T19:00"]])], marcas })[0],
    ).toContain("Você marcou “Não viajo” nessa semana.");
  });

  it("linha 5: chega a São Paulo no domingo, 24/01, e segunda é feriado lá", () => {
    expect(textos({ emails: [email("a", [["SDU>CGH", "2027-01-24T18:00"]])] })[0]).toContain(
      "Segunda, 25/01, é feriado: Aniversário da Cidade (São Paulo).",
    );
  });

  it("linha 6: comprada 5 dias antes, não fala em desistir; a repetida segue avisada como hoje", () => {
    expect(
      avisos({
        emails: [email("a", [["CGH>SDU", "2026-12-29T19:30"]])],
        noApp: [cadastrada("b", [["CGH>SDU", "2026-12-29T19:00"]])],
      }),
    ).toEqual([]);
  });

  it("linha 7: exatamente 7 dias antes, pede para confirmar", () => {
    expect(textos({ emails: [email("a", [["CGH>SDU", "2026-12-31T07:00"]])] })[0]).toContain(
      "sem custo até sexta, 14h07. Está no limite dos 7 dias: confirme antes de cancelar.",
    );
    expect(textos({ emails: [email("a", [["CGH>SDU", "2026-12-30T07:00"]])] })).toEqual([]);
  });

  it("linha 7: na ida e volta, conta o primeiro voo", () => {
    const trechos: Trecho[] = [
      ["SDU>CGH", "2026-12-28T07:00"],
      ["CGH>SDU", "2027-01-14T07:00"],
    ];
    expect(textos({ emails: [email("a", trechos)] })).toEqual([]);
  });

  it("linha 8: comprada em agência, o pedido é para ela", () => {
    const agencia = { channel: "agency" as const, seller: "Decolar" };
    expect(
      textos({ emails: [email("a", [["CGH>SDU", "2027-01-14T07:00"]], agencia)] })[0],
    ).toContain(
      "até sexta, 14h07. Peça a quem vendeu (Decolar), não à companhia, e confirme antes se a taxa de serviço também volta.",
    );
  });

  it("linha 9: dois e-mails da mesma compra: conta do primeiro, um aviso só", () => {
    const trechos: Trecho[] = [["CGH>SDU", "2027-01-14T07:00"]];
    const dois = textos({
      emails: [
        email("b", trechos, { recebido: "2026-12-24T14:30", locator: "IGUAL1" }),
        email("a", trechos, { locator: "IGUAL1" }),
      ],
      agora: "2026-12-24T14:40",
    });
    expect(dois).toHaveLength(1);
    expect(dois[0]).toContain("até sexta, 14h07.");
  });

  it("linha 9: o da agência e o da companhia, que o app não junta, também são uma compra só", () => {
    const trechos: Trecho[] = [["CGH>SDU", "2027-01-14T07:00"]];
    const dois = textos({
      emails: [
        email("a", trechos, { channel: "agency", seller: "Decolar", locator: "" }),
        email("b", trechos, { recebido: "2026-12-24T14:30" }),
      ],
      agora: "2026-12-24T14:40",
    });
    expect(dois).toHaveLength(1);
    expect(dois[0]).toContain("até sexta, 14h07.");
  });

  it("linha 9: lembrete de compra antiga não abre um prazo novo", () => {
    const e = email("a", [["CGH>SDU", "2027-01-14T07:00"]], { purchased_on: "2026-12-10" });
    expect(textos({ emails: [e] })).toEqual([]);
    const checkin = email("a", [["CGH>SDU", "2027-01-14T07:00"]], { classe: "checkin" });
    expect(textos({ emails: [checkin] })).toEqual([]);
  });

  it("linha 10: sem e-mail da compra, ou com o prazo vencido, não há hora nenhuma", () => {
    const digitada = cadastrada("c", [["CGH>SDU", "2027-01-14T07:00"]], { source: "manual" });
    expect(avisos({ noApp: [digitada] })).toEqual([]);
    const e = email("a", [["CGH>SDU", "2027-01-14T07:00"]]);
    expect(avisos({ emails: [e], agora: "2026-12-25T14:06" })).toHaveLength(1);
    expect(avisos({ emails: [e], agora: "2026-12-25T14:07" })).toEqual([]);
  });

  it("linha 10: passagem antiga que recebe outra confirmação não ganha prazo", () => {
    const antiga = cadastrada("c", [["CGH>SDU", "2027-01-14T07:00"]], {
      purchased_on: "2026-10-10",
    });
    const reconfirma = {
      id: "a",
      bookingId: "c",
      receivedAt: em(COMPRA),
      classe: "confirmation",
      compradaEm: COMPRA.slice(0, 10),
    };
    expect(avisos({ noApp: [antiga], importados: [reconfirma] })).toEqual([]);
    const nova = cadastrada("c", [["CGH>SDU", "2027-01-14T07:00"]], {
      purchased_on: COMPRA.slice(0, 10),
    });
    expect(avisos({ noApp: [nova], importados: [reconfirma] })).toHaveLength(1);
    // Comprada na véspera do e-mail: as 24 horas podem já ter acabado.
    const vespera = cadastrada("c", [["CGH>SDU", "2027-01-14T07:00"]], {
      purchased_on: "2026-12-23",
    });
    expect(avisos({ noApp: [vespera], importados: [reconfirma] })).toEqual([]);
  });

  it("linha 11: de madrugada espera, a não ser que o prazo acabe antes da manhã", () => {
    const evento = (recebido: string, agora: string) =>
      eventoDaMudanca(
        avisos({ emails: [email("a", [["CGH>SDU", "2027-01-14T07:00"]], { recebido })], agora })[0],
      );
    const sai = (recebido: string, agora: string) =>
      saiAntesDoSilencioAcabar(evento(recebido, agora), em(agora), "America/Sao_Paulo", "07:00");
    expect(sai("2026-12-24T23:30", "2026-12-24T23:40")).toBe(false);
    expect(sai("2026-12-24T05:30", "2026-12-25T01:00")).toBe(true);
  });

  it("linha 11: o que vence de noite vai com pressa, e o aviso coberto não vai junto", () => {
    const evento = { title: "", body: "", path: "/", urgent: false };
    const enviados = prontosParaEnviar(
      [
        { ...evento, key: "alert:repetida" },
        { ...evento, key: "outro" },
        { ...evento, key: "compra", expira: em("2026-12-25T05:30"), cobre: ["repetida"] },
      ],
      em("2026-12-25T01:00"),
      "America/Sao_Paulo",
      "07:00",
    );
    expect(enviados.map((x) => [x.key, x.urgent])).toEqual([
      ["outro", false],
      ["compra", true],
    ]);
  });

  it("ônibus não tem essa regra", () => {
    const onibus = email("a", [["CGH>SDU", "2027-01-14T07:00"]], { airline: "BUS" });
    expect(textos({ emails: [onibus] })).toEqual([]);
  });
});
