import { describe, expect, it } from "vitest";
import { feedFlights } from "@/lib/calendar/ics";
import { voosDoDia } from "@/lib/dia-do-voo/voos";
import { dueEvents } from "@/lib/notify/events";
import { datasResolvidas, voosNoTrecho } from "@/lib/prices/resolvidas";
import { PONTE_AEREA } from "@/lib/prices/rule";
import { viagensDeOnibus } from "@/lib/prices/viagens-proximas";
import type { BookingRow, FlightRow } from "@/lib/trips/draft";
import { upcomingFlights } from "@/lib/trips/summary";
import { alertasDaPessoa } from "./repetidas";
import { proximasSemanas, rotinaDe, type MonitorDaRotina, type Semana } from "./semanas";
import { voltaAtrasada } from "./volta-atrasada";

// "Comprei, mas não vou usar": exemplos 16 a 20 da tabela aprovada pelo dono em 25/12/2026,
// https://claude.ai/artifact/KKf1FGgS2JYxHYnzpySfWQ. Quem mora no Rio.
const RIO = "Rio de Janeiro";
const MONITORES: MonitorDaRotina[] = [
  { id: "ida", active: true, ...PONTE_AEREA.rioSp },
  { id: "volta", active: true, ...PONTE_AEREA.spRio },
];
const ROTINA = rotinaDe(MONITORES, RIO)!;

function voo(local: string, rota: string, over: Partial<FlightRow> = {}): FlightRow {
  const [origin, destination] = rota.split(">");
  return {
    id: `f-${local}`,
    booking_id: `p-${local}`,
    airline: "AD",
    flight_number: "1234",
    origin,
    destination,
    departs_at: new Date(`${local}:00-03:00`).toISOString(),
    arrives_at: null,
    passenger: null,
    checkin_done: false,
    ...over,
  };
}
const passagens = (flights: FlightRow[]) =>
  [...new Set(flights.map((f) => f.booking_id))].map(
    (id) => ({ id, status: "active", purchased_on: null, source: "manual" }) as BookingRow,
  );
const comStatus = (flights: FlightRow[]) => flights.map((f) => ({ ...f, status: "active" }));

const semanas = (flights: FlightRow[], now: string) =>
  proximasSemanas({
    rotina: ROTINA,
    bookings: passagens(flights),
    flights,
    precos: [],
    holidays: [],
    now,
    timeZone: "America/Sao_Paulo",
    quantas: 2,
  });
const daVolta = (lista: Semana[], inicio: string) => lista.find((s) => s.inicio === inicio)?.volta;
const tipos = (flights: FlightRow[], now: string) =>
  alertasDaPessoa({
    bookings: passagens(flights),
    flights,
    now,
    homeCity: RIO,
    rotina: ROTINA,
  }).map((a) => a.type);

const AGORA = "2027-03-10T15:00:00Z";
const IDA = voo("2027-03-08T07:00", "SDU>CGH");
const VOLTA = voo("2027-03-11T19:00", "CGH>SDU");
const PROXIMA_IDA = voo("2027-03-15T07:00", "SDU>CGH");
const SEM = { ...VOLTA, sem_uso: "nao_viajo" as const };
const OUTRO = { ...VOLTA, sem_uso: "outro_jeito" as const };

describe("exemplo 16: “Não vou usar a volta de 11/03”", () => {
  const voos = [IDA, SEM, PROXIMA_IDA];

  it("a semana mostra a passagem parada, e não cobra a volta", () => {
    expect(daVolta(semanas(voos, AGORA), "2027-03-07")).toEqual({ tipo: "sem-uso", voo: SEM });
  });
  it("não vira trecho faltando nem volta não comprada", () => {
    // Sem a passagem, os dois avisos existiriam.
    expect(tipos([IDA, PROXIMA_IDA], AGORA)).toContain("missing_leg");
    expect(tipos([voo("2027-03-14T07:00", "SDU>CGH")], AGORA)).toContain("missing_return");
    expect(tipos(voos, AGORA)).not.toContain("missing_leg");
    const ida = voo("2027-03-14T07:00", "SDU>CGH");
    const volta = voo("2027-03-18T19:00", "CGH>SDU", { sem_uso: "nao_viajo" });
    expect(tipos([ida, volta], AGORA)).toEqual([]);
  });
  it("a volta com conexão, toda parada, também não é cobrada", () => {
    const ida = voo("2027-03-14T07:00", "GIG>SSA");
    const conexao = [
      voo("2027-03-18T10:00", "SSA>BSB", { sem_uso: "nao_viajo" }),
      voo("2027-03-18T14:00", "BSB>GIG", { sem_uso: "nao_viajo" }),
    ];
    const outraIda = voo("2027-03-28T07:00", "GIG>SSA");
    expect(tipos([ida, outraIda], AGORA)).toContain("missing_leg");
    expect(tipos([ida, ...conexao], AGORA)).toEqual([]);
    expect(tipos([ida, ...conexao, outraIda], AGORA)).not.toContain("missing_leg");
  });
  it("só cala o trecho dela: outro que falta continua avisado", () => {
    const depois = voo("2027-03-29T07:00", "SDU>CGH");
    const parada = voo("2027-03-11T19:00", "GRU>SSA", { sem_uso: "nao_viajo" });
    expect(tipos([IDA, parada, depois], AGORA)).toContain("missing_leg");
  });
  it("sem check-in, tela do dia, calendário do celular nem próxima viagem", () => {
    const eventos = dueEvents({
      bookings: passagens(voos),
      flights: voos,
      credits: [],
      now: AGORA,
      homeCity: RIO,
      rotina: ROTINA,
    });
    expect(eventos.filter((e) => e.key.includes(SEM.id))).toEqual([]);
    const dia = voosDoDia({
      flights: voos,
      bookings: passagens(voos),
      mudancas: [],
      homeCity: RIO,
      now: "2027-03-11T12:00:00Z",
    });
    expect(dia.map((v) => v.id)).toEqual([PROXIMA_IDA.id]);
    expect(feedFlights(voos, passagens(voos), AGORA).map((f) => f.departs_at)).toEqual([
      IDA.departs_at,
      PROXIMA_IDA.departs_at,
    ]);
    const doId = new Map(passagens(voos).map((b) => [b.id, b]));
    expect(upcomingFlights(voos, doId as never, AGORA).map((f) => f.id)).toEqual([PROXIMA_IDA.id]);
  });
  it("não avisa preço desse trecho, de avião ou de ônibus, também no monitor de datas", () => {
    for (const airline of ["AD", "BUS"]) {
      const noTrecho = voosNoTrecho(comStatus([{ ...SEM, airline }]), PONTE_AEREA.spRio);
      const semanal = datasResolvidas(
        PONTE_AEREA.spRio.rule,
        ["2027-03-11", "2027-03-12", "2027-03-18"],
        noTrecho,
      );
      expect([...semanal]).toEqual(["2027-03-11", "2027-03-12"]);
      const datas = datasResolvidas(
        { kind: "dates", ranges: [] },
        ["2027-03-11", "2027-03-12", "2027-03-18"],
        noTrecho,
      );
      expect([...datas]).toEqual(["2027-03-11", "2027-03-12"]);
    }
    expect(viagensDeOnibus(comStatus([{ ...SEM, airline: "BUS" }]))).toEqual([]);
  });
  it("não gera passagem repetida com a que ele comprou no lugar", () => {
    const outra = voo("2027-03-12T10:00", "CGH>SDU");
    expect(tipos([IDA, VOLTA, outra, PROXIMA_IDA], AGORA)).toContain("repeated_leg");
    expect(tipos([IDA, SEM, outra, PROXIMA_IDA], AGORA)).not.toContain("repeated_leg");
    expect(daVolta(semanas([IDA, SEM, outra], AGORA), "2027-03-07")).toMatchObject({
      tipo: "comprada",
      voo: { id: outra.id },
    });
  });
  it("depois que os dias passam, o app não cobra a volta atrasada", () => {
    const entrada = (flights: FlightRow[]) => ({
      rotina: ROTINA,
      bookings: passagens(flights),
      flights,
      holidays: [],
      now: "2027-03-13T15:00:00Z",
      timeZone: "America/Sao_Paulo",
    });
    expect(voltaAtrasada(entrada([IDA]))?.tipo).toBe("falta");
    expect(voltaAtrasada(entrada([IDA, SEM]))?.tipo).not.toBe("falta");
  });
});

describe("exemplo 17: “Não vou usar o ônibus de quinta, vou de avião”", () => {
  const onibus = { ...OUTRO, airline: "BUS" };
  it("o trecho volta a faltar comprar", () => {
    expect(daVolta(semanas([IDA, onibus], AGORA), "2027-03-07")?.tipo).toBe("falta");
    expect(tipos([IDA, onibus, PROXIMA_IDA], AGORA)).toContain("missing_leg");
  });
  it("os avisos de preço voltam, também se a parada era de avião", () => {
    expect(voosNoTrecho(comStatus([OUTRO, onibus]), PONTE_AEREA.spRio)).toEqual([]);
  });
});

describe("exemplo 20: “Vou usar, sim”", () => {
  it("tirada a marca, tudo volta", () => {
    const voltou = { ...VOLTA, sem_uso: null };
    expect(daVolta(semanas([IDA, voltou], AGORA), "2027-03-07")).toMatchObject({
      tipo: "comprada",
    });
    expect(voosNoTrecho(comStatus([voltou]), PONTE_AEREA.spRio)).toHaveLength(1);
  });
  it("se comprou outra no lugar, avisa que são duas", () => {
    const outra = voo("2027-03-12T10:00", "CGH>SDU");
    expect(tipos([IDA, { ...VOLTA, sem_uso: null }, outra], AGORA)).toContain("repeated_leg");
  });
});
