// "Abrir o voo" e "Preço mudou" (regras 11 e 12, aprovadas pelo dono em 24/12/2026), com o
// banco de verdade e a SerpApi falsa.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  admin,
  entrarComo,
  instalarRedeFalsa,
  json,
  novaPessoa,
  rede,
  type PessoaTeste,
} from "./apoio";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", async () => {
  const { pessoaDaSessao } = await import("./apoio");
  return { createSupabaseServerClient: async () => pessoaDaSessao().cliente };
});

const { abrirCompra } = await import("@/lib/comprar/abrir");
const { saveIntegration } = await import("@/lib/integrations/repo");

const AGORA = "2027-03-01T12:00:00Z";
const VOO = { origin: "SDU", destination: "CGH", date: "2027-03-08", numero: "G31001" };
const pedido = { url: "https://www.google.com/travel/clk/f", post_data: "u=ficticio" };
const fonte = { conta: 200, saldo: 100, status: 200, opcoes: [] as unknown[] };
const pessoas: PessoaTeste[] = [];

beforeAll(() =>
  instalarRedeFalsa({
    "serpapi.com": (url: URL) =>
      url.pathname === "/account.json"
        ? json({ total_searches_left: fonte.saldo }, fonte.conta)
        : json({ booking_options: fonte.opcoes }, fonte.status),
  }),
);
beforeEach(() => {
  Object.assign(fonte, {
    conta: 200,
    saldo: 100,
    status: 200,
    opcoes: [
      { together: { book_with: "Gol", airline: true, price: 275, booking_request: pedido } },
    ],
  });
  rede.chamadas = [];
});
afterAll(async () => {
  vi.unstubAllGlobals();
  for (const p of pessoas) await admin().auth.admin.deleteUser(p.id);
});

async function pessoa(comChave = true) {
  const p = await novaPessoa("abrir");
  pessoas.push(p);
  entrarComo(p);
  if (comChave) await saveIntegration(p.id, "serpapi", "chave-serpapi-ficticia", true);
  return p;
}
const contadas = async (p: PessoaTeste) =>
  (await p.cliente.from("buscas_de_compra").select("motivo")).data;
const buscas = () => rede.para("serpapi.com").filter((c) => c.url.includes("/search.json"));

describe("abrir a compra de um voo", () => {
  it("devolve quem vende, o preço de agora e o formulário; conta uma busca", async () => {
    const p = await pessoa();
    expect(await abrirCompra(p.id, VOO, AGORA)).toEqual({
      tipo: "achou",
      opcao: {
        vendedor: "Gol",
        companhia: true,
        cents: 27500,
        url: pedido.url,
        campos: [["u", "ficticio"]],
      },
      agencias: [],
    });
    expect(await contadas(p)).toEqual([{ motivo: "abrir" }]);
  });
  it("agência bem mais barata vem junto, na mesma busca", async () => {
    const p = await pessoa();
    const kiwi = { book_with: "Kiwi.com", price: 230, booking_request: pedido };
    fonte.opcoes.push({ together: kiwi });
    expect(await abrirCompra(p.id, VOO, AGORA)).toMatchObject({
      opcao: { vendedor: "Gol" },
      agencias: [{ vendedor: "Kiwi.com", companhia: false, cents: 23000 }],
    });
    expect(buscas()).toHaveLength(1);
  });
  it("sem opção de compra para o voo: diz que não achou", async () => {
    const p = await pessoa();
    fonte.opcoes = [];
    expect(await abrirCompra(p.id, VOO, AGORA)).toEqual({ tipo: "sem-opcao" });
  });
  it("sem chave, sem busca sobrando ou Google fora do ar: cada um com o seu motivo", async () => {
    expect(await abrirCompra((await pessoa(false)).id, VOO, AGORA)).toEqual({ tipo: "sem-chave" });
    const p = await pessoa();
    fonte.saldo = 5;
    expect(await abrirCompra(p.id, VOO, AGORA)).toEqual({ tipo: "sem-busca" });
    expect(buscas()).toEqual([]);
    expect(await contadas(p)).toEqual([]);
    fonte.saldo = 100;
    fonte.conta = 401;
    expect(await abrirCompra(p.id, VOO, AGORA)).toEqual({ tipo: "chave-recusada" });
    fonte.conta = 200;
    fonte.status = 500;
    expect(await abrirCompra(p.id, VOO, AGORA)).toEqual({ tipo: "falhou" });
  });
});
