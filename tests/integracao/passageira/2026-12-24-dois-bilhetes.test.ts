// O erro corrigido em 24/12/2026: com dois bilhetes pagos para o mesmo voo, um no app e o outro
// só no Gmail, o app não dizia nada (PR 173). Voo, agências e valores são inventados.
// Regra 2 da tabela "passagens sempre certas", aprovada pelo dono em 24/12.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { comecarODia, emailComVoo } from "./lia";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("@/lib/extract/extract", async (original) => ({
  ...(await original<typeof import("@/lib/extract/extract")>()),
  extractBookings: (await import("./lia")).iaDeMentira,
}));

const voo = { origem: "CGH", destino: "SDU", partida: "2027-01-21T18:40" };
const segundo = emailComVoo({
  id: "segundo-bilhete",
  de: "Agência Fictícia <reservas@example.com>",
  assunto: "Confirmação da sua reserva LIADOI",
  chegou: "2026-12-24T10:10",
  voo,
  reserva: { locator: "LIADOI", seller: "Agência Fictícia", channel: "agency", total_amount: 250 },
});

describe("24/12: Lia compra o mesmo voo duas vezes", () => {
  let lia: Awaited<ReturnType<typeof comecarODia>>;

  beforeAll(async () => {
    lia = await comecarODia({ comeca: "2026-12-24T09:00", emails: [segundo] });
    await lia.jaTinha({ seller: "Loja de Viagens", channel: "agency", amount_cents: 17500 }, voo);
  });
  afterAll(() => lia?.acabou());

  it("em uma hora o celular avisa, com os dois valores, uma vez só", async () => {
    await lia.viverAte("2026-12-24T11:10");
    const mensagens = lia.noCelular().filter((m) => m.startsWith("Dois bilhetes pagos"));
    expect(mensagens).toHaveLength(1);
    const texto = mensagens[0].replace(/\u00a0/g, " ");
    expect(texto).toContain("Loja de Viagens (R$ 175,00) e Agência Fictícia (R$ 250,00)");
  });
});
