import { describe, expect, it } from "vitest";
import { dataParaMonitor, lerDia, marcasDoMes, nomeDoDia } from "./dia";

describe("dia aberto no endereço", () => {
  it("aceita uma data que existe", () => {
    expect(lerDia("2026-12-24")).toEqual({ dia: "2026-12-24" });
    expect(lerDia("2028-02-29")).toEqual({ dia: "2028-02-29" });
  });

  it("sem dia no endereço, nenhum dia aberto", () => {
    expect(lerDia(undefined)).toBeNull();
    expect(lerDia("")).toBeNull();
  });

  it("data que não existe ou escrita errada é recusada com mensagem", () => {
    for (const t of ["2027-02-31", "2026-02-29", "2026-13-01", "2026-12-32", "24/12/2026", "x"])
      expect(lerDia(t)).toEqual({ erro: "Essa data não existe" });
  });

  it("ano fora do calendário é recusado", () => {
    expect(lerDia("1899-12-31")).toEqual({ erro: "Essa data não existe" });
    expect(lerDia("2201-01-01")).toEqual({ erro: "Essa data não existe" });
  });

  it("nome do dia por extenso", () => {
    expect(nomeDoDia("2026-12-24")).toBe("quinta, 24 de dezembro de 2026");
    expect(nomeDoDia("2027-01-03")).toBe("domingo, 3 de janeiro de 2027");
  });
});

const voo = (
  id: string,
  origin: string,
  destination: string,
  departs_at: string,
  airline = "G3",
) => ({
  id,
  origin,
  destination,
  departs_at,
  airline,
});
const feriado = (
  name: string,
  date: string,
  kind: "holiday" | "optional" | "observance" = "holiday",
  source = "br_national",
  endDate = date,
) => ({ name, date, endDate, kind, source });

describe("marcas de cada dia do mês", () => {
  const marcas = marcasDoMes({
    ano: 2026,
    mes: 12,
    viagens: [
      voo("f1", "SDU", "CGH", "2026-12-24T12:00:00.000Z"),
      // 23:30 de 31/12 em Brasília (02:30 UTC de 01/01): fica em dezembro.
      voo("f2", "CGH", "SDU", "2027-01-01T02:30:00.000Z"),
      voo("b1", "CGH", "SDU", "2026-12-18T01:00:00.000Z", "BUS"),
      voo("f3", "SDU", "CGH", "2026-11-30T12:00:00.000Z"),
    ],
    feriados: [
      feriado("Natal", "2026-12-25"),
      feriado("Véspera de Natal", "2026-12-24", "optional"),
      feriado("Aniversário da empresa", "2026-12-11", "observance", "custom"),
      feriado("Chanucá", "2026-12-04", "observance", "jewish", "2026-12-12"),
    ],
    problemas: [
      { key: "dia:2026-12-21", texto: "2 reservas em seg 21/12" },
      { key: "credit:c1", texto: "Crédito Gol de R$ 300,00 vence 20/12" },
    ],
  });

  it("o voo aparece no dia local da partida, com hora e rota", () => {
    expect(marcas.get("2026-12-24")?.viagens).toEqual([
      { id: "f1", hora: "09:00", rota: "SDU → CGH", onibus: false },
    ]);
    expect(marcas.get("2026-12-31")?.viagens.map((v) => v.hora)).toEqual(["23:30"]);
    expect(marcas.has("2026-11-30")).toBe(false);
  });

  it("ônibus da noite fica no dia em que sai", () => {
    expect(marcas.get("2026-12-17")?.viagens).toEqual([
      { id: "b1", hora: "22:00", rota: "CGH → SDU", onibus: true },
    ]);
  });

  it("feriado, facultativo e data sua com o nome; datas de outros calendários ficam de fora", () => {
    expect(marcas.get("2026-12-25")?.feriado).toBe("Natal");
    expect(marcas.get("2026-12-24")?.facultativo).toBe("Véspera de Natal");
    expect(marcas.get("2026-12-11")?.sua).toBe("Aniversário da empresa");
    expect(marcas.get("2026-12-05")).toBeUndefined();
  });

  it("problema do dia em poucas palavras", () => {
    expect(marcas.get("2026-12-21")?.problema).toBe("2 reservas");
  });
});

describe("monitor a partir de uma data", () => {
  const hoje = "2026-12-01";

  it("dia futuro abre o monitor com semanas que alcançam a data", () => {
    expect(dataParaMonitor("2026-12-02", hoje)).toEqual({ dia: "2026-12-02", semanas: 1 });
    expect(dataParaMonitor("2026-12-24", hoje)).toEqual({ dia: "2026-12-24", semanas: 4 });
    expect(dataParaMonitor("2027-11-30", hoje)).toEqual({ dia: "2027-11-30", semanas: 52 });
  });

  it("hoje, dia que já passou e dia a mais de um ano não abrem", () => {
    for (const d of ["2026-12-01", "2026-11-30", "2027-12-01", "2028-06-01"])
      expect(dataParaMonitor(d, hoje)).toBeNull();
  });

  it("sem data ou com data que não existe, nada", () => {
    for (const d of [undefined, "", "2027-02-31", "24/12/2026"])
      expect(dataParaMonitor(d, hoje)).toBeNull();
  });
});
