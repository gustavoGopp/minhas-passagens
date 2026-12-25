// Um erro de dezembro de 2026. A companhia mudou um voo comprado por agência, que estava sem código no app,
// e o app não ligava o e-mail à passagem (PR 173). Dia, voo e horários são inventados.
// Regra 1 da tabela "passagens sempre certas", aprovada pelo dono em 24/12.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { comecarODia, emailComVoo } from "./lia";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("@/lib/extract/extract", async (original) => ({
  ...(await original<typeof import("@/lib/extract/extract")>()),
  extractBookings: (await import("./lia")).iaDeMentira,
}));

const mudanca = emailComVoo({
  id: "voo-mudou",
  de: "Azul <noreply@voeazul.com.br>",
  assunto: "Seu voo foi alterado",
  chegou: "2026-12-10T10:10",
  voo: { origem: "SDU", destino: "CGH", partida: "2027-01-20T11:30" },
  reserva: { locator: "LIAMUD" },
});

describe("A companhia muda um voo que Lia cadastrou sem código", () => {
  let lia: Awaited<ReturnType<typeof comecarODia>>;

  beforeAll(async () => {
    lia = await comecarODia({ comeca: "2026-12-10T09:00", emails: [mudanca] });
    await lia.jaTinha(
      { seller: "Loja de Viagens", channel: "agency", amount_cents: 17500 },
      { origem: "SDU", destino: "CGH", partida: "2027-01-20T08:15" },
    );
  });
  afterAll(() => lia?.acabou());

  it("em uma hora o celular pergunta se o voo mudou, com o antes e o depois, uma vez só", async () => {
    await lia.viverAte("2026-12-10T11:10");
    const mensagens = lia.noCelular().filter((m) => m.startsWith("Seu voo mudou? SDU → CGH"));
    expect(mensagens).toHaveLength(1);
    expect(mensagens[0]).toContain("Antes: qua 20/01 às 08:15. Depois: qua 20/01 às 11:30.");
    // E não é anunciada como passagem nova.
    expect(lia.noCelular().filter((m) => m.startsWith("Passagens novas"))).toEqual([]);
  });
});
