import { describe, expect, it } from "vitest";
import type { Achado } from "@/lib/mail/candidatos";
import { decideCandidates } from "@/lib/mail/dedupe";
import type { MudancaDeVoo } from "@/lib/mail/mudancas";
import { emptyDraft, emptyLeg, type BookingRow, type FlightRow } from "@/lib/trips/draft";
import type { TripAlert } from "@/lib/trips/rules";
import type { Semana } from "./semanas";
import {
  achadosNoEmail,
  lidoAte,
  problemasDasViagens,
  semOsDaRotina,
  semRepetir,
} from "./tudo-certo-dados";

const voo = (id: string, departs_at: string): FlightRow => ({
  id,
  booking_id: `b-${id}`,
  airline: "G3",
  flight_number: null,
  origin: "SDU",
  destination: "CGH",
  departs_at,
  arrives_at: null,
  passenger: null,
  checkin_done: false,
});
const V11 = voo("v11", "2027-01-11T10:00:00Z");
const V18 = voo("v18", "2027-01-18T10:00:00Z");
const alerta = (type: TripAlert["type"], ids: string[]): TripAlert => ({
  key: type,
  type,
  severity: "high",
  title: "Título",
  detail: "Detalhe",
  flightIds: ids,
  bookingIds: ids.map((i) => `b-${i}`),
});
const mudanca = (key: string): MudancaDeVoo => ({
  key,
  titulo: "t",
  texto: "x",
  urgente: false,
  emails: [],
});
const problemas = (alerts: TripAlert[], mudancas: MudancaDeVoo[] = []) =>
  problemasDasViagens({
    alerts,
    mudancas,
    flights: [V11, V18],
    bookings: [V11, V18].map((f) => ({ id: f.booking_id, status: "active" }) as BookingRow),
    now: "2027-01-08T12:00:00Z",
  });

describe("problemas em viagem comprada", () => {
  it("compra em dobro, horários que se cruzam e ônibus com voo contam, com o dia da viagem", () => {
    for (const tipo of ["duplicate", "conflict", "repeated_leg", "bus_and_flight"] as const)
      expect(problemas([alerta(tipo, ["v11"])])).toMatchObject([{ dia: "2027-01-11" }]);
  });

  it("check-in, crédito, data a conferir e trecho faltando não tiram o tudo certo", () => {
    for (const tipo of [
      "checkin",
      "credit_expiring",
      "check_date",
      "missing_leg",
      "missing_return",
    ] as const)
      expect(problemas([alerta(tipo, ["v11"])])).toEqual([]);
  });

  it("o dia é o do primeiro voo que ainda vai sair", () => {
    const passado = voo("v04", "2027-01-04T10:00:00Z");
    const [p] = problemasDasViagens({
      alerts: [alerta("repeated_leg", ["v04", "v11"])],
      mudancas: [],
      flights: [passado, V11],
      bookings: [],
      now: "2027-01-08T12:00:00Z",
    });
    expect(p.dia).toBe("2027-01-11");
  });

  it("e-mail de mudança e dois bilhetes só no Gmail", () => {
    expect(problemas([], [mudanca("voo-mudou:v18:2027-01-18T09:00")])).toEqual([
      {
        dia: "2027-01-18",
        motivo: "Este horário pode ter mudado. x",
        href: "/app/nova?jeito=gmail",
        chave: "voo-mudou:v18:2027-01-18T09:00",
      },
    ]);
    expect(problemas([], [mudanca("dois-bilhetes:CGH-SDU:2027-01-14T19:00")])).toMatchObject([
      { dia: "2027-01-14", motivo: "Parece haver dois bilhetes pagos para o mesmo voo." },
    ]);
  });
});

describe("Precisa de você não repete a frase", () => {
  const linhas = ["dia:2027-01-11", "return:v11", "return:v18", "outra"].map((key) => ({ key }));
  const alertas = ["v11", "v18"].map((id) => ({
    ...alerta("missing_return", [id]),
    key: `return:${id}`,
  }));
  const ficam = (problema: string | null, antes: string[]) => {
    const trechos = antes.map((depoisDe) => ({ depoisDe, para: "Rio de Janeiro" }));
    return semRepetir(linhas, alertas, [V11, V18], { problema, trechos }).map((l) => l.key);
  };

  it("sai o problema contado e a falta que vem depois do voo citado; o resto fica", () => {
    expect(ficam(null, [])).toHaveLength(4);
    expect(ficam(null, ["v11"])).toEqual(["dia:2027-01-11", "return:v18", "outra"]);
    const [p] = problemas([alerta("duplicate", ["v11"])]);
    expect(ficam(p.chave, [])).toEqual(["return:v11", "return:v18", "outra"]);
  });

  it("trecho faltando para outra cidade continua no aviso", () => {
    const falta = { ...alerta("missing_leg", ["v11", "v18"]), key: "missing" };
    const trechos = [{ depoisDe: "v11", para: "Rio de Janeiro" }];
    const sobra = (origin: string) =>
      semRepetir([{ key: "missing" }], [falta], [V11, { ...V18, origin }], {
        problema: null,
        trechos,
      });
    expect(sobra("SDU")).toEqual([]);
    expect(sobra("BSB")).toHaveLength(1);
  });

  it("exemplo 12 de 27/12: o trecho que já está em Viagens não vira aviso", () => {
    const falta = (dia: string, para = "Rio de Janeiro"): Semana => ({
      inicio: "2027-01-10",
      fim: "2027-01-16",
      ida: null,
      volta: {
        tipo: "falta",
        datas: [dia],
        preco: null,
        monitorId: "m",
        trecho: { de: "São Paulo", para, dia },
        soltar: [],
      },
      outras: [],
      feriados: [],
    });
    const alertas = [
      { ...alerta("missing_leg", ["v11", "v18"]), key: "missing" },
      { ...alerta("missing_return", ["v18"]), key: "return" },
      { ...alerta("duplicate", ["v11"]), key: "outra" },
    ];
    const ficam = (...semanas: Semana[]) =>
      semOsDaRotina(alertas, [V11, V18], semanas).map((a) => a.key);
    expect(ficam(falta("2027-01-14"), falta("2027-01-21"))).toEqual(["outra"]);
    // Fora da rotina, em outra cidade ou em outra data: o aviso continua.
    expect(ficam()).toEqual(["missing", "return", "outra"]);
    expect(ficam(falta("2027-01-14", "Salvador"))).toEqual(["missing", "return", "outra"]);
    expect(ficam(falta("2027-02-11"))).toEqual(["missing", "return", "outra"]);
  });

  it("duas reservas no mesmo horário são compra repetida, não horário que se cruza", () => {
    const alerts = [alerta("conflict", ["v11"]), alerta("duplicate", ["v11"])];
    expect(problemas(alerts)[0]).toMatchObject({
      motivo: "Parece haver mais de uma compra para o mesmo dia.",
      href: "/app/conferir",
    });
  });

  it("mudança com direito e pedido pronto: a linha dela continua na lista", () => {
    const comAjuda = { ...mudanca("voo-mudou:v18:x"), direito: "Dá reembolso.", ajuda: "/a" };
    expect(problemas([], [comAjuda])).toMatchObject([
      { motivo: "Este horário pode ter mudado.", chave: "" },
    ]);
  });

  it("voo que mudou e depois foi cancelado: vale o cancelamento, sem o horário antigo", () => {
    const [p] = problemas([], [mudanca("voo-mudou:v18:x"), mudanca("voo-cancelado:v18")]);
    expect(p).toMatchObject({
      motivo: "Este voo pode ter sido cancelado.",
      chave: "voo-cancelado:v18",
    });
  });
});

describe("compras que esperam confirmação", () => {
  type Trecho = [de: string, para: string, partida: string];
  const IDA: Trecho = ["SDU", "CGH", "2027-01-11T07:00"];
  const VOLTA: Trecho = ["CGH", "SDU", "2027-01-14T19:00"];
  const passagem = (id: string, legs: Trecho[], over: Partial<Achado["draft"]> = {}): Achado => ({
    id,
    receivedAt: `2027-01-0${id}T12:00:00Z`,
    criadoEm: "",
    messageId: null,
    scanId: null,
    classe: over.status === "cancelled" ? "cancellation" : "confirmation",
    draft: {
      ...emptyDraft(),
      source: "email",
      airline: "G3",
      locator: "ABC123",
      ...over,
      legs: legs.map(([origin, destination, departure_local]) => ({
        ...emptyLeg("G3"),
        origin,
        destination,
        departure_local,
      })),
    },
  });
  /** A mesma decisão da tela Importar, sem atalho. */
  const achados = (candidates: Achado[], bookings: BookingRow[] = [], flights: FlightRow[] = []) =>
    achadosNoEmail(candidates, decideCandidates({ candidates, bookings, flights }));
  const NA_IDA = { de: "SDU", para: "CGH", dia: "2027-01-11" };
  const NA_VOLTA = { de: "CGH", para: "SDU", dia: "2027-01-14" };
  const cadastrada = { id: "b-v11", airline: "G3", locator: "ABC123", status: "active" };
  const cadastradas = [cadastrada as BookingRow];

  it("cada trecho vira rota e dia, uma vez só mesmo com dois e-mails", () => {
    const a = achados([passagem("1", [IDA, VOLTA]), passagem("2", [IDA, VOLTA])]);
    expect(a).toEqual([NA_IDA, NA_VOLTA]);
  });

  it("cancelamento não é compra, e derruba a compra de mesmo código", () => {
    expect(achados([passagem("2", [IDA], { status: "cancelled" })])).toEqual([]);
    expect(achados([passagem("1", [IDA]), passagem("2", [IDA], { status: "cancelled" })])).toEqual(
      [],
    );
  });

  it("lembrete de passagem já cadastrada não é compra nova", () => {
    expect(achados([passagem("1", [IDA])], cadastradas, [V11])).toEqual([]);
  });

  it("trecho novo de uma passagem já cadastrada conta, e só ele", () => {
    expect(achados([passagem("1", [IDA, VOLTA])], cadastradas, [V11])).toEqual([NA_VOLTA]);
  });
});

describe("até quando o app leu", () => {
  const ok = "2027-01-08T09:10:00Z";
  it("sem fila, vale a última leitura que deu certo", () => {
    expect(lidoAte(ok, null)).toBe(ok);
    expect(lidoAte(null, null)).toBeNull();
  });
  it("com e-mail parado na fila, vale a hora em que ele entrou", () => {
    expect(lidoAte(ok, "2027-01-06T10:00:00+00:00")).toBe("2027-01-06T10:00:00+00:00");
    expect(lidoAte(ok, "2027-01-08T09:20:00Z")).toBe(ok);
    expect(lidoAte(null, "2027-01-08T09:20:00Z")).toBeNull();
  });
});
