// A madrugada de 24/12/2026. A leitura falhou três vezes, pelo menos uma por 403 do Gmail,
// provável limite de pedidos. Naquela noite ela se recuperou sozinha. A história prova que uma
// compra que chega nessa hora não se perde: no código de antes do PR 171, a recusa ao abrir o
// e-mail era tratada como defeito dele, e ele nunca mais era lido.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { comecarODia, emailComVoo } from "./lia";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("@/lib/extract/extract", async (original) => ({
  ...(await original<typeof import("@/lib/extract/extract")>()),
  extractBookings: (await import("./lia")).iaDeMentira,
}));

const compra = emailComVoo({
  id: "compra-da-noite",
  de: "Azul <noreply@voeazul.com.br>",
  assunto: "Confirmação da sua reserva LIANOI",
  chegou: "2026-12-23T23:20",
  voo: { origem: "SDU", destino: "CGH", partida: "2027-01-11T07:00" },
  reserva: { locator: "LIANOI", total_amount: 250 },
});

describe("24/12, madrugada: o Gmail recusa pedidos por excesso", () => {
  let lia: Awaited<ReturnType<typeof comecarODia>>;

  beforeAll(async () => {
    lia = await comecarODia({
      comeca: "2026-12-23T23:00",
      emails: [compra],
      gmailRecusa: [
        { de: "2026-12-23T23:30", ate: "2026-12-24T00:30", oQue: "conteudo" },
        { de: "2026-12-24T00:30", ate: "2026-12-24T01:30", oQue: "tudo" },
      ],
    });
  });
  afterAll(() => lia?.acabou());

  it("a recusa fica registrada, com o motivo, e nada mais dá errado", async () => {
    await lia.viverAte("2026-12-24T01:00");
    const recusa = "Gmail respondeu 403 (rateLimitExceeded)";
    expect(new Set(await lia.falhasDaLeitura())).toEqual(new Set([recusa]));
  });

  it("quando o Gmail volta, a compra é lida sem ninguém pedir", async () => {
    await lia.viverAte("2026-12-24T02:00");
    expect(await lia.emImportar()).toEqual(["LIANOI"]);
    expect(await lia.emailsSemResposta()).toEqual([]);
  });

  it("o aviso espera a manhã: nada de madrugada, um só depois das 7h", async () => {
    await lia.viverAte("2026-12-24T06:30");
    expect(lia.noCelular()).toEqual([]);
    await lia.viverAte("2026-12-24T08:00");
    expect(lia.noCelular()).toEqual([expect.stringMatching(/^Passagens novas no Gmail/)]);
  });
});
