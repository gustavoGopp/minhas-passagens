// O risco fechado em 24/12/2026 (issue 39, item A7): com o banco fora do ar, o vigia morria junto,
// porque lia do próprio banco o e-mail do dono e a chave de envio. O app parava e ninguém sabia.
// A história também cobra a volta: o que chegou durante a queda não pode se perder.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { comecarODia, emailComVoo } from "./lia";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("@/lib/extract/extract", async (original) => ({
  ...(await original<typeof import("@/lib/extract/extract")>()),
  extractBookings: (await import("./lia")).iaDeMentira,
}));

const compra = (codigo: string, chegou: string, partida: string) =>
  emailComVoo({
    id: `compra-${codigo}`,
    de: "Azul <noreply@voeazul.com.br>",
    assunto: `Confirmação da sua reserva ${codigo}`,
    chegou,
    voo: { origem: "SDU", destino: "CGH", partida },
    reserva: { locator: codigo, total_amount: 250 },
  });

describe("24/12: o banco cai na hora em que o vigia passa", () => {
  let lia: Awaited<ReturnType<typeof comecarODia>>;

  beforeAll(async () => {
    vi.stubEnv("CRON_SECRET", "segredo-ficticio");
    vi.stubEnv("DONO_EMAIL", "lia@example.com");
    vi.stubEnv("RESEND_API_KEY", "chave-ficticia");
    lia = await comecarODia({
      comeca: "2026-12-24T07:00",
      bancoFora: { de: "2026-12-24T08:15", ate: "2026-12-24T11:15" },
      emails: [
        compra("LIAUM1", "2026-12-24T07:10", "2027-01-11T07:00"),
        compra("LIADOI", "2026-12-24T09:10", "2027-01-18T07:00"),
      ],
    });
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await lia?.acabou();
  });

  it("antes da queda, a primeira compra aparece em Importar", async () => {
    await lia.viverAte("2026-12-24T08:00");
    expect(await lia.emImportar()).toEqual(["LIAUM1"]);
  });

  it("com o banco fora, o vigia ainda avisa por e-mail", async () => {
    await lia.viverAte("2026-12-24T09:30");
    expect(await lia.vigiaPassa()).toBe(503);
    expect(lia.alertasPorEmail()).toEqual([
      "lia@example.com: Minhas Passagens: o banco não responde",
    ]);
  });

  it("quando o banco volta, a compra que chegou no meio da queda aparece, sem repetir a outra", async () => {
    await lia.viverAte("2026-12-24T12:30");
    expect(await lia.emImportar()).toEqual(["LIADOI", "LIAUM1"]);
    expect(await lia.emailsSemResposta()).toEqual([]);
  });

  it("o celular avisa uma vez por compra, sem repetir nada depois da queda", () => {
    expect(lia.noCelular()).toEqual([
      expect.stringMatching(/^Passagens novas no Gmail/),
      expect.stringMatching(/^Passagens novas no Gmail/),
    ]);
  });
});
