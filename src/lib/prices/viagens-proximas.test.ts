import { describe, expect, it } from "vitest";
import {
  comAlvo,
  escolherViagem,
  lerMarcaPerto,
  marcaPerto,
  naFaixaProxima,
  viagensDeOnibus,
  type ViagemProxima,
  type Vista,
} from "./viagens-proximas";

// Regra aprovada pelo dono em 25/12/2026 (cartão "Uma viagem por dia"): o Google olha uma
// viagem por dia entre as dos próximos 60 dias com ônibus ou que ainda faltam comprar.
// Cada "linha N" é uma linha da tabela que ele viu. As linhas que dependem de banco (avião
// comprado, "Não viajo", aviso, preço do Google, teto do mês) estão em
// tests/integracao/viagens-proximas.test.ts.
const HOJE = "2026-12-28";
const RIO_SP = { origin: "SDU", destination: "CGH" };
const SP_RIO = { origin: "CGH", destination: "SDU" };
const volta4fev: ViagemProxima = { ...SP_RIO, datas: ["2027-02-04", "2027-02-05"] };
const ida24jan: ViagemProxima = { ...RIO_SP, datas: ["2027-01-24", "2027-01-25"] };
const ida17jan: ViagemProxima = { ...RIO_SP, datas: ["2027-01-17", "2027-01-18"] };
const vista = (v: ViagemProxima, dia: string, ...cents: (number | null)[]): Vista[] =>
  v.datas.map((date, i) => ({ ...v, date, dia, cents: cents[i] ?? null }));

describe("qual viagem olhar hoje", () => {
  it("linha 1: a que nunca foi vista vai primeiro; entre duas, a mais próxima", () => {
    const vistas = vista(ida24jan, "2026-12-20", 34500);
    expect(escolherViagem([ida24jan, volta4fev], vistas, HOJE)).toEqual(volta4fev);
    expect(escolherViagem([volta4fev, ida17jan], [], HOJE)).toEqual(ida17jan);
  });

  it("linhas 2 e 3: vista há 4 dias por R$ 345 volta; a de R$ 930 espera uma vez livre", () => {
    const vistas = [
      ...vista(ida24jan, "2026-12-24", 34500, 75900),
      ...vista(ida17jan, "2026-12-24", 93000, 108100),
    ];
    expect(escolherViagem([ida17jan, ida24jan], vistas, HOJE)).toEqual(ida24jan);
    // Mesmo vista há mais tempo, a cara espera.
    const antiga = [
      ...vista(ida24jan, "2026-12-24", 34500),
      ...vista(ida17jan, "2026-12-10", 93000),
    ];
    expect(escolherViagem([ida17jan, ida24jan], antiga, HOJE)).toEqual(ida24jan);
  });

  it("linhas 2 e 3: vista há 3 dias por R$ 345, a vez fica livre para a cara", () => {
    const vistas = [
      ...vista(ida24jan, "2026-12-25", 34500),
      ...vista(ida17jan, "2026-12-27", 93000),
    ];
    expect(escolherViagem([ida17jan, ida24jan], vistas, HOJE)).toEqual(ida17jan);
    expect(escolherViagem([ida24jan], vistas, HOJE)).toBeNull();
  });

  it("R$ 400 ainda é das que voltam a cada 4 dias; um centavo acima, não", () => {
    const em = (cents: number) => [
      ...vista(ida24jan, "2026-12-24", cents),
      ...vista(ida17jan, "2026-12-20", 93000),
    ];
    expect(escolherViagem([ida17jan, ida24jan], em(40000), HOJE)).toEqual(ida24jan);
    expect(escolherViagem([ida17jan, ida24jan], em(40001), HOJE)).toEqual(ida17jan);
  });

  it("vale o menor preço da última vez, não o de antes", () => {
    const vistas = [
      ...vista(ida24jan, "2026-12-10", 30000),
      ...vista(ida24jan, "2026-12-24", 93000, 95000),
      ...vista(ida17jan, "2026-12-23", 90000),
    ];
    expect(escolherViagem([ida24jan, ida17jan], vistas, HOJE)).toEqual(ida17jan);
  });

  it("sem voo nos horários dele é como cara; o outro sentido no mesmo dia não conta", () => {
    const semVoo = vista(ida24jan, "2026-12-20", null, null);
    expect(
      escolherViagem(
        [ida24jan, ida17jan],
        [...semVoo, ...vista(ida17jan, "2026-12-24", 39000)],
        HOJE,
      ),
    ).toEqual(ida17jan);
    const contrario = { ...ida24jan, ...SP_RIO };
    expect(escolherViagem([ida24jan], vista(contrario, "2026-12-27", 30000), HOJE)).toEqual(
      ida24jan,
    );
  });

  it("com 3 dias (feriado colado), 2 por vez, começando pelos que esperam há mais tempo", () => {
    const tres = { ...RIO_SP, datas: ["2027-01-24", "2027-01-25", "2027-01-26"] };
    expect(escolherViagem([tres], [], HOJE)?.datas).toEqual(["2027-01-24", "2027-01-25"]);
    const vistas = vista({ ...tres, datas: tres.datas.slice(0, 2) }, "2026-12-24", 34500);
    expect(escolherViagem([tres], vistas, HOJE)?.datas).toEqual(["2027-01-24", "2027-01-26"]);
  });

  it("busca que falhou não conta como vista: passa a vez por um dia e volta", () => {
    const falhou = vista(ida17jan, "2026-12-27").map((x) => ({ ...x, falhou: true }));
    expect(escolherViagem([ida17jan, volta4fev], falhou, HOJE)).toEqual(volta4fev);
    expect(escolherViagem([ida17jan], falhou, HOJE)).toEqual(ida17jan);
    // Vista por R$ 345 há 4 dias e falhou ontem: hoje vai a cara, amanhã ela volta.
    const vistas = [
      ...vista(ida17jan, "2026-12-24", 34500),
      ...falhou,
      ...vista(ida24jan, "2026-12-20", 93000),
    ];
    expect(escolherViagem([ida17jan, ida24jan], vistas, HOJE)).toEqual(ida24jan);
    expect(escolherViagem([ida17jan, ida24jan], vistas, "2026-12-29")).toEqual(ida17jan);
  });

  it("sem viagem, nada", () => expect(escolherViagem([], [], HOJE)).toBeNull());
});

describe("quais viagens entram", () => {
  const trecho = (airline: string, dia: string, hora: string, status = "active") => ({
    ...RIO_SP,
    airline,
    departs_at: `${dia}T${hora}:00-03:00`,
    status,
  });

  it("ônibus: o dia dele e o seguinte; cancelado não conta", () => {
    expect(viagensDeOnibus([trecho("BUS", "2027-01-04", "22:50")])).toEqual([
      { ...RIO_SP, datas: ["2027-01-04", "2027-01-05"] },
    ]);
    expect(viagensDeOnibus([trecho("BUS", "2027-01-31", "23:00", "cancelled")])).toEqual([]);
  });

  it("linha 4: com o avião da mesma viagem comprado, o ônibus não pede busca", () => {
    const onibus = trecho("BUS", "2027-01-17", "22:50");
    expect(viagensDeOnibus([onibus, trecho("AD", "2027-01-18", "07:10")])).toEqual([]);
    expect(viagensDeOnibus([onibus, trecho("AD", "2027-01-24", "07:10")])).toHaveLength(1);
    expect(
      viagensDeOnibus([onibus, trecho("AD", "2027-01-18", "07:10", "cancelled")]),
    ).toHaveLength(1);
  });

  it("só de amanhã até antes do dia em que o calendário do Google começa (60 dias)", () => {
    const v = (...datas: string[]) => ({ ...RIO_SP, datas });
    expect(naFaixaProxima([v("2026-12-28", "2026-12-29")], HOJE)).toEqual([v("2026-12-29")]);
    // Com um dos dias ainda fora, a viagem espera: vista pela metade, contaria como vista.
    expect(naFaixaProxima([v("2027-02-25", "2027-02-26")], HOJE)).toEqual([]);
    expect(naFaixaProxima([v("2027-02-24", "2027-02-25")], HOJE)).toHaveLength(1);
    expect(naFaixaProxima([v("2027-02-26")], HOJE)).toEqual([]);
  });

  it("só datas que algum monitor da mesma rota olha; a mesma viagem não entra duas vezes", () => {
    const alvos = new Set(["SDU|CGH|2027-01-24"]);
    expect(comAlvo([ida24jan, ida24jan, ida17jan], alvos)).toEqual([
      { ...RIO_SP, datas: ["2027-01-24"] },
    ]);
  });
});

it("a marca gravada na busca guarda o menor preço e não se confunde com a de voo distante", () => {
  expect(lerMarcaPerto(marcaPerto(null))).toEqual({ perto: true, cents: null });
  expect(lerMarcaPerto(marcaPerto(34500))).toEqual({ perto: true, cents: 34500 });
  for (const f of [null, "busca por data; calendario_centavos=31000", "prices"])
    expect(lerMarcaPerto(f)).toEqual({ perto: false, cents: null });
});
