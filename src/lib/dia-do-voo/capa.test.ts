// Tela do dia do voo: as 13 linhas da tabela aprovada pelo dono em 24/12/2026, na ordem.
// Mudar um exemplo daqui pede aprovação dele. 11/01/2027 é segunda-feira.
import { describe, expect, it } from "vitest";
import { mudancaDoVoo, type MudancaDeVoo } from "@/lib/mail/mudancas";
import type { FlightRow } from "@/lib/trips/draft";
import { localToUtc } from "@/lib/trips/time";
import { capaEm, proximaVirada, textoGuardado, type Capa } from "./capa";
import { voosDoDia } from "./voos";

const SP = "America/Sao_Paulo";
const em = (local: string) => localToUtc(local, SP);

let n = 0;
const voo = (
  origin: string,
  destination: string,
  sai: string,
  chega: string | null,
  mais: Partial<FlightRow> = {},
): FlightRow => ({
  id: `f${++n}`,
  booking_id: `b${n}`,
  airline: "G3",
  flight_number: "G31234",
  origin,
  destination,
  departs_at: em(sai),
  arrives_at: chega && em(chega),
  passenger: "NOME QUE NÃO VAI PARA O APARELHO",
  checkin_done: false,
  ...mais,
});

const ida = () => voo("SDU", "CGH", "2027-01-11T07:00", "2027-01-11T08:05");
/** Idas das semanas anteriores, uma por semana, nestes aeroportos de saída e chegada. */
const outras = (rotas: string[]) =>
  rotas.map((r, i) => {
    const [de, para] = r.split(">");
    const dia = new Date(Date.UTC(2027, 0, 4 - 7 * i)).toISOString().slice(0, 10);
    return voo(de, para, `${dia}T07:00`, `${dia}T08:05`);
  });

function tela(
  agora: string,
  flights: FlightRow[],
  opcoes: {
    canceladas?: string[];
    mudancas?: MudancaDeVoo[];
    casa?: string | null;
    vendedor?: string;
  } = {},
): Capa | null {
  const now = em(agora);
  const bookings = flights.map((f) => ({
    id: f.booking_id,
    status: opcoes.canceladas?.includes(f.booking_id)
      ? ("cancelled" as const)
      : ("active" as const),
    locator: "TESTE7",
    seller: opcoes.vendedor ?? null,
  }));
  const voos = voosDoDia({
    flights,
    bookings,
    mudancas: opcoes.mudancas ?? [],
    homeCity: opcoes.casa === undefined ? "Rio de Janeiro" : opcoes.casa,
    now,
  });
  return capaEm(voos, Date.parse(now));
}

describe("tela do dia do voo (tabela aprovada em 24/12)", () => {
  it("1. domingo à noite, voo segunda às 7h: o Início de sempre", () => {
    expect(tela("2027-01-10T21:00", [ida()])).toBeNull();
    expect(tela("2027-01-10T23:59", [ida()])).toBeNull();
  });

  it("2. segunda, a partir da meia-noite: só o voo", () => {
    const t = tela("2027-01-11T00:00", [ida()]);
    expect(t).toMatchObject({ dia: "Hoje, segunda 11/01", saiu: false, depois: [] });
    expect(t?.voo).toMatchObject({
      hora: "07:00",
      chegada: "08:05",
      de: { codigo: "SDU", nome: "Santos Dumont" },
      para: { codigo: "CGH", nome: "Congonhas" },
      quem: "Gol G3 1234",
      localizador: "TESTE7",
    });
  });

  it("3. check-in aberto e não feito: aberto até uma hora antes; feito não pede nada", () => {
    expect(tela("2027-01-11T05:00", [ida()])?.checkin).toBe("aberto");
    expect(tela("2027-01-11T06:00", [ida()])?.checkin).toBe("encerrado");
    expect(tela("2027-01-11T05:00", [{ ...ida(), checkin_done: true }])?.checkin).toBe("feito");
  });

  it("4. aeroporto diferente do de sempre, na saída e na chegada", () => {
    const sempre = outras(Array(6).fill("SDU>CGH"));
    const gig = voo("GIG", "CGH", "2027-01-11T07:10", "2027-01-11T08:20");
    expect(tela("2027-01-11T05:00", [...sempre, gig])?.diferente).toEqual([
      "Hoje é GALEÃO, não Santos Dumont",
    ]);
    const gru = voo("SDU", "GRU", "2027-01-11T07:10", "2027-01-11T08:20");
    expect(tela("2027-01-11T05:00", [...sempre, gru])?.diferente).toEqual([
      "Hoje chega em GUARULHOS, não em Congonhas",
    ]);
    const dois = voo("GIG", "GRU", "2027-01-11T07:10", "2027-01-11T08:20");
    expect(tela("2027-01-11T05:00", [...sempre, dois])?.diferente).toHaveLength(2);
    expect(tela("2027-01-11T05:00", [...sempre, dois])?.igual).toBeNull();
  });

  it("5. aeroportos de sempre", () => {
    const t = tela("2027-01-11T05:00", [...outras(Array(6).fill("SDU>CGH")), ida()]);
    expect(t?.igual).toBe("Mesmos aeroportos das suas outras idas");
    expect(t?.diferente).toEqual([]);
    const voltas = outras(Array(4).fill("CGH>SDU"));
    const volta = voo("CGH", "SDU", "2027-01-14T19:00", "2027-01-14T20:05");
    expect(tela("2027-01-14T12:00", [...voltas, volta])?.igual).toBe(
      "Mesmos aeroportos das suas outras voltas",
    );
    expect(tela("2027-01-14T12:00", [...voltas, volta], { casa: null })?.igual).toBe(
      "Mesmos aeroportos das suas outras viagens",
    );
  });

  it("6. menos de 4 viagens nesse sentido: nenhuma comparação", () => {
    for (const flights of [
      [...outras(Array(3).fill("SDU>CGH")), ida()],
      [
        ...outras(Array(3).fill("SDU>CGH")),
        voo("GIG", "CGH", "2027-01-11T07:10", "2027-01-11T08:20"),
      ],
    ]) {
      const t = tela("2027-01-11T05:00", flights);
      expect([t?.igual, t?.diferente]).toEqual([null, []]);
    }
  });

  it("quase sempre: pelo menos 4 das 6 viagens mais próximas, feitas ou compradas", () => {
    const gig = voo("GIG", "CGH", "2027-01-11T07:10", "2027-01-11T08:20");
    const quatro = outras(["SDU>CGH", "GIG>CGH", "SDU>CGH", "SDU>CGH", "GIG>CGH", "SDU>CGH"]);
    expect(tela("2027-01-11T05:00", [...quatro, gig])?.diferente).toHaveLength(1);
    const tres = outras(["SDU>CGH", "GIG>CGH", "SDU>CGH", "GIG>CGH", "GIG>CGH", "SDU>CGH"]);
    const t = tela("2027-01-11T05:00", [...tres, gig]);
    expect([t?.igual, t?.diferente]).toEqual([null, []]);
    // Só as 6 mais próximas contam: as antigas, em outro aeroporto, não.
    const antigas = outras([...Array(6).fill("SDU>CGH"), ...Array(9).fill("GIG>CGH")]);
    expect(tela("2027-01-11T05:00", [...antigas, gig])?.diferente).toHaveLength(1);
    // As já compradas para a frente contam.
    const futuras = [18, 25].map((d) =>
      voo("SDU", "CGH", `2027-01-${d}T07:00`, `2027-01-${d}T08:05`),
    );
    expect(
      tela("2027-01-11T05:00", [...outras(["SDU>CGH", "SDU>CGH"]), ...futuras, gig])?.diferente,
    ).toHaveLength(1);
  });

  it("a comparação deixa de fora cancelada, ônibus, conexão e o mesmo voo de outra pessoa", () => {
    const tres = outras(Array(3).fill("SDU>CGH"));
    const cancelada = voo("SDU", "CGH", "2026-12-07T07:00", "2026-12-07T08:05");
    const onibus = voo("SDU", "CGH", "2026-12-08T07:00", null, { airline: "BUS" });
    const repetido = { ...tres[0], id: "outra-pessoa", booking_id: "b-outra" };
    const conexao = [
      voo("SDU", "GRU", "2026-12-09T07:00", "2026-12-09T08:05"),
      voo("GRU", "SSA", "2026-12-09T10:00", "2026-12-09T12:05"),
    ];
    const t = tela("2027-01-11T05:00", [...tres, cancelada, onibus, repetido, ...conexao, ida()], {
      canceladas: [cancelada.booking_id],
    });
    expect([t?.igual, t?.diferente]).toEqual([null, []]);
  });

  it("7. um e-mail mudou este voo e ninguém conferiu", () => {
    const f = ida();
    const aviso = (key: string): MudancaDeVoo => ({
      key,
      titulo: "",
      texto: "",
      urgente: true,
      emails: ["e1"],
    });
    const com = (key: string) =>
      tela("2027-01-11T05:00", [f], { mudancas: [aviso(key)] })?.voo.mudanca;
    expect(com(`voo-mudou:${f.id}:2027-01-11T09:00`)).toBe("Este horário pode ter mudado.");
    expect(com(`voo-cancelado:outro:${f.id}`)).toBe("Este voo pode ter sido cancelado.");
    // "Compra protegida", linha 12 (24/12/2026): cancelado, o aviso leva às saídas.
    const voo = (key: string) => tela("2027-01-11T05:00", [f], { mudancas: [aviso(key)] })?.voo;
    expect(voo(`voo-cancelado:${f.id}`)?.ajuda).toBe(
      `/app/passagens/${f.booking_id}?ajuda=1&voo=${f.id}&caso=cancelado`,
    );
    expect(voo(`voo-mudou:${f.id}:2027-01-11T09:00`)?.ajuda).toBeUndefined();
    expect(com(`cancelamento-a-conferir:${f.booking_id}:e1`)).toBe(
      "Um e-mail fala em cancelamento desta passagem.",
    );
    expect(com("voo-mudou:outro:2027-01-11T09:00")).toBeNull();
    expect(mudancaDoVoo([], f, [f])).toBeNull();
  });

  it("7. duas pessoas no mesmo voo: o aviso de uma vale para a outra", () => {
    const a = ida();
    const b = { ...a, id: "segunda-pessoa", booking_id: a.booking_id };
    const m = [
      { key: `voo-cancelado:${a.id}`, titulo: "", texto: "", urgente: true, emails: ["e1"] },
    ];
    expect(mudancaDoVoo(m, b, [a, b])).toBe("Este voo pode ter sido cancelado.");
  });

  it("8. passou da hora de sair: só o previsto, nunca que está no horário", () => {
    const t = tela("2027-01-11T07:05", [ida()]);
    expect(t?.saiu).toBe(true);
    expect(t?.previsto).toBe("Saída prevista 07:00, chegada prevista 08:05");
    expect(tela("2027-01-11T07:05", [{ ...ida(), arrives_at: null }])?.previsto).toBe(
      "Saída prevista 07:00",
    );
    expect(JSON.stringify(t)).not.toMatch(/no hor[áa]rio/i);
  });

  it("9. uma hora depois da chegada prevista, o Início normal volta", () => {
    expect(tela("2027-01-11T09:04", [ida()])).not.toBeNull();
    expect(tela("2027-01-11T09:05", [ida()])).toBeNull();
    // Sem chegada informada, vale a duração do calendário do celular: 1 hora.
    expect(tela("2027-01-11T08:59", [{ ...ida(), arrives_at: null }])).not.toBeNull();
    expect(tela("2027-01-11T09:00", [{ ...ida(), arrives_at: null }])).toBeNull();
  });

  it("10. ida e volta no mesmo dia: a volta numa linha e, às 8h05, no lugar da ida", () => {
    const dois = [ida(), voo("CGH", "SDU", "2027-01-11T19:00", "2027-01-11T20:05")];
    const cedo = tela("2027-01-11T05:00", dois);
    expect(cedo?.voo.hora).toBe("07:00");
    expect(cedo?.depois.map((v) => v.hora)).toEqual(["19:00"]);
    expect(tela("2027-01-11T08:04", dois)?.voo.hora).toBe("07:00");
    const depois = tela("2027-01-11T08:05", dois);
    expect(depois?.voo.hora).toBe("19:00");
    expect(depois?.depois).toEqual([]);
  });

  it("11. ônibus segunda à 0h30: começa 6 horas antes, com o ponto de embarque", () => {
    const bus = voo("CGH", "SDU", "2027-01-11T00:30", null, {
      airline: "BUS",
      flight_number: null,
      origin_place: "Barra Funda",
      destination_place: "Leblon",
    });
    expect(tela("2027-01-10T18:29", [bus])).toBeNull();
    const t = tela("2027-01-10T18:30", [bus], { vendedor: "Empresa Teste" });
    expect(t?.dia).toBe("Amanhã, segunda 11/01");
    expect(t?.checkin).toBe("nenhum");
    expect(t?.voo).toMatchObject({
      onibus: true,
      hora: "00:30",
      embarque: "Barra Funda",
      desembarque: "Leblon",
      quem: "Empresa Teste",
    });
    // 6h30 de viagem e mais uma hora: até 8h.
    expect(tela("2027-01-11T07:59", [bus])).not.toBeNull();
    expect(tela("2027-01-11T08:00", [bus])).toBeNull();
  });

  it("12. sem internet: o que foi guardado na véspera mostra a mesma tela no dia", () => {
    const f = [...outras(Array(6).fill("SDU>CGH")), ida()];
    const voos = voosDoDia({
      flights: f,
      bookings: f.map((x) => ({
        id: x.booking_id,
        status: "active" as const,
        locator: "TESTE7",
        seller: null,
      })),
      mudancas: [],
      homeCity: "Rio de Janeiro",
      now: em("2027-01-10T20:00"),
    });
    const guardado = JSON.parse(JSON.stringify(voos));
    const agora = Date.parse(em("2027-01-11T05:12"));
    expect(capaEm(guardado, Date.parse(em("2027-01-10T20:00")))).toBeNull();
    expect(capaEm(guardado, agora)).toEqual(tela("2027-01-11T05:12", f));
    expect(JSON.stringify(guardado)).not.toContain("NOME");
    // A página sem internet leva esta mesma função, copiada como texto.
    const copia = new Function(`return ${capaEm.toString()}`)() as typeof capaEm;
    expect(copia(guardado, agora)).toEqual(capaEm(guardado, agora));
  });

  it("12. diz quando foi guardado, com o dia se não foi hoje", () => {
    // O teste roda em UTC; no aparelho, vale a hora dele.
    const agora = Date.parse("2027-01-11T06:00:00Z");
    expect(textoGuardado(Date.parse("2027-01-11T05:12:00Z"), agora)).toBe(
      "Sem internet. Guardado às 5h12",
    );
    expect(textoGuardado(Date.parse("2027-01-10T22:05:00Z"), agora)).toBe(
      "Sem internet. Guardado em 10/01 às 22h05",
    );
  });

  it("13. passagem cancelada nunca aparece", () => {
    const f = ida();
    expect(tela("2027-01-11T05:00", [f], { canceladas: [f.booking_id] })).toBeNull();
    const volta = voo("CGH", "SDU", "2027-01-11T19:00", "2027-01-11T20:05");
    expect(
      tela("2027-01-11T05:00", [ida(), volta], { canceladas: [volta.booking_id] })?.depois,
    ).toEqual([]);
  });
});

describe("achados da auditoria de 24/12", () => {
  const volta = () => voo("CGH", "SDU", "2027-01-11T19:00", "2027-01-11T20:05");

  it("o check-in aberto do outro voo do dia aparece na linha dele", () => {
    const [f, v] = [ida(), volta()];
    expect(tela("2027-01-11T06:10", [f, v])?.depois[0].situacao).toBe("aberto");
    expect(tela("2027-01-11T06:10", [f, { ...v, checkin_done: true }])?.depois[0].situacao).toBe(
      "feito",
    );
  });

  it("duas pessoas no mesmo voo: a ordem não troca quando uma faz o check-in", () => {
    const a = { ...ida(), id: "a", checkin_done: true };
    const b = { ...a, id: "b", booking_id: "outra", checkin_done: false };
    for (const lista of [
      [a, b],
      [b, a],
    ]) {
      const t = tela("2027-01-11T05:00", lista);
      expect([t?.voo.id, t?.depois[0].id, t?.depois[0].situacao]).toEqual(["a", "b", "aberto"]);
    }
  });

  it("o outro voo diz o dia quando não é o mesmo", () => {
    const noite = voo("SDU", "CGH", "2027-01-10T19:00", "2027-01-10T20:05");
    const madrugada = voo("CGH", "SDU", "2027-01-11T00:30", null, { airline: "BUS" });
    expect(tela("2027-01-10T18:40", [noite, madrugada])?.depois[0].outroDia).toBe("segunda 11/01");
    expect(tela("2027-01-11T05:00", [ida(), volta()])?.depois[0].outroDia).toBeNull();
  });

  it("cancelar a compra em dobro não põe o aviso na passagem boa", () => {
    const boa = ida();
    const dobro = { ...boa, id: "dobro", booking_id: "b-dobro" };
    const m = [{ key: "voo-cancelado:dobro", titulo: "", texto: "", urgente: true, emails: [] }];
    expect(mudancaDoVoo(m, boa, [boa, dobro])).toBeNull();
    expect(mudancaDoVoo(m, dobro, [boa, dobro])).toBe("Este voo pode ter sido cancelado.");
  });

  it("com anos de histórico, a conta continua rápida e guarda poucos voos", () => {
    const historico = Array.from({ length: 400 }, (_, i) => {
      const dia = new Date(Date.UTC(2027, 3, 1 - 3 * i)).toISOString().slice(0, 10);
      return voo("SDU", "CGH", `${dia}T07:00`, `${dia}T08:05`);
    });
    const antes = performance.now();
    const t = tela("2027-01-11T05:00", [...historico, ida()]);
    expect(t?.igual).not.toBeNull();
    // Antes do conserto passava de 2 segundos; a folga é para máquina lenta.
    expect(performance.now() - antes).toBeLessThan(500);
  });
});

describe("casos de borda", () => {
  it("vale a hora do aeroporto de saída, não a de Brasília", () => {
    // Manaus está uma hora atrás: a meia-noite de lá é 1h em Brasília.
    const mao = voo("MAO", "BSB", "2027-01-11T11:00", "2027-01-11T14:00");
    expect(tela("2027-01-11T00:59", [mao])).toBeNull();
    expect(tela("2027-01-11T01:00", [mao])?.voo.hora).toBe("10:00");
  });

  it("voo que atravessa a meia-noite não diz Hoje no dia seguinte", () => {
    const f = voo("GRU", "SSA", "2027-01-11T23:00", "2027-01-12T01:20");
    expect(tela("2027-01-11T23:30", [f])?.dia).toBe("Hoje, segunda 11/01");
    expect(tela("2027-01-12T00:10", [f])?.dia).toBe("segunda 11/01");
    expect(f && tela("2027-01-11T10:00", [f])?.voo.chegada).toBe("terça 01:20");
  });

  it("a próxima virada é o primeiro instante em que a tela muda", () => {
    const voos = (agora: string, f = [{ ...ida(), checkin_done: true }]) => ({
      lista: voosDoDia({
        flights: f,
        bookings: f.map((x) => ({
          id: x.booking_id,
          status: "active" as const,
          locator: null,
          seller: null,
        })),
        mudancas: [],
        homeCity: null,
        now: em(agora),
      }),
      agora: Date.parse(em(agora)),
    });
    const virada = (agora: string, f?: FlightRow[]) => {
      const v = voos(agora, f);
      const ms = proximaVirada(v.lista, v.agora);
      return ms && new Date(ms).toISOString();
    };
    expect(virada("2027-01-10T21:00")).toBe(em("2027-01-11T00:00"));
    expect(virada("2027-01-11T00:00")).toBe(em("2027-01-11T07:00"));
    expect(virada("2027-01-11T00:00", [ida()])).toBe(em("2027-01-11T06:00"));
    expect(virada("2027-01-11T07:00")).toBe(em("2027-01-11T08:05"));
    expect(virada("2027-01-11T08:05")).toBe(em("2027-01-11T09:05"));
    expect(virada("2027-01-11T09:05")).toBeNull();
  });
});
