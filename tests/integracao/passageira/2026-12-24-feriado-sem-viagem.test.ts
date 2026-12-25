// O erro corrigido em 24/12/2026 (PR 176): não havia como dizer "não viajo nesta semana", e o app
// cobrava a compra mesmo assim. A história põe a marca numa semana de feriado, com outra semana de
// feriado logo depois, para as duas regras valerem juntas sem uma apagar a outra.
// Regras: sem-viagem.test.ts e feriados.test.ts (src/lib/semanas), aprovadas pelo dono em 24/12.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { comecarODia } from "./lia";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));

describe("24/12: Lia não viaja na semana do aniversário de São Paulo", () => {
  let lia: Awaited<ReturnType<typeof comecarODia>>;

  beforeAll(async () => {
    // Sexta. Segunda, 25/01, é feriado em São Paulo; o Carnaval cai em 08 e 09/02.
    lia = await comecarODia({ comeca: "2027-01-22T20:00", emails: [] });
    await lia.temRotina();
    await lia.naoViaja("Rio de Janeiro", "São Paulo", "2027-01-24");
    await lia.naoViaja("São Paulo", "Rio de Janeiro", "2027-01-28");
  });
  afterAll(() => lia?.acabou());

  it("o resumo de domingo sai uma vez e só cobra as duas semanas em que ela viaja", async () => {
    await lia.viverAte("2027-01-24T12:00");
    const resumos = lia.noCelular().filter((m) => m.startsWith("Sua semana"));
    expect(resumos).toHaveLength(1);
    // Quatro semanas: a marcada e a do Carnaval ficam fora; sobram 31/01 e 14/02, ida e volta.
    expect(resumos[0]).toMatch(/^Sua semana: nenhuma viagem, faltam 4 trechos\n/);
  });

  it("nada no resumo fala dos dias da semana marcada", () => {
    const [resumo] = lia.noCelular().filter((m) => m.startsWith("Sua semana"));
    // "24/01 a 30/01" é o título do bloco de viagens, que não existe sem viagem.
    expect(resumo).not.toMatch(/2[4-9]\/01/);
  });
});
