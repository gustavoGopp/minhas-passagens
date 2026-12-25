// O dia 22/12/2026. A leitura automática do Gmail parou e ninguém soube por dois dias: 1.154
// e-mails na fila e nenhuma falha registrada (PRs 171 e 172). A causa provável, que esta
// história revive: um e-mail apagado de vez antes de o app olhar para ele prendia todos os outros.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { comecarODia, emailComVoo } from "./lia";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("@/lib/extract/extract", async (original) => ({
  ...(await original<typeof import("@/lib/extract/extract")>()),
  extractBookings: (await import("./lia")).iaDeMentira,
}));

const ida = emailComVoo({
  id: "compra-da-ida",
  de: "Azul <noreply@voeazul.com.br>",
  assunto: "Confirmação da sua reserva LIAIDA",
  chegou: "2026-12-22T09:10",
  voo: { origem: "SDU", destino: "CGH", partida: "2027-01-11T07:00" },
  reserva: { locator: "LIAIDA", total_amount: 250 },
});
const volta = emailComVoo({
  id: "compra-da-volta",
  de: "Azul <noreply@voeazul.com.br>",
  assunto: "Confirmação da sua reserva LIAVOL",
  chegou: "2026-12-22T14:10",
  voo: { origem: "CGH", destino: "SDU", partida: "2027-01-14T19:00" },
  reserva: { locator: "LIAVOL", total_amount: 250 },
});
const apagado = {
  id: "apagado-de-vez",
  de: "Loja Fictícia <loja@example.com>",
  assunto: "Seu pedido saiu para entrega",
  corpo: "Este texto nunca é lido.",
  chegou: "2026-12-22T09:05",
  apagado: "2026-12-22T09:20",
};

describe("22/12: Lia apaga um e-mail antes de o app olhar", () => {
  let lia: Awaited<ReturnType<typeof comecarODia>>;

  beforeAll(async () => {
    lia = await comecarODia({ comeca: "2026-12-22T08:00", emails: [apagado, ida, volta] });
  });
  afterAll(() => lia?.acabou());

  it("a compra da manhã, que chegou junto do apagado, aparece em Importar", async () => {
    await lia.viverAte("2026-12-22T10:30");
    expect(await lia.emImportar()).toEqual(["LIAIDA"]);
  });

  it("a compra da tarde também aparece: a leitura não parou", async () => {
    await lia.viverAte("2026-12-22T15:30");
    expect(await lia.emImportar()).toEqual(["LIAIDA", "LIAVOL"]);
  });

  it("o celular avisa uma vez por compra achada", () => {
    expect(lia.noCelular()).toEqual([
      expect.stringMatching(/^Passagens novas no Gmail/),
      expect.stringMatching(/^Passagens novas no Gmail/),
    ]);
  });

  it("nada fica na fila, e o e-mail que ela mesma apagou não vira pendência nem falha", async () => {
    expect(await lia.emailsSemResposta()).toEqual([]);
    expect(await lia.falhasDaLeitura()).toEqual([]);
  });
});
