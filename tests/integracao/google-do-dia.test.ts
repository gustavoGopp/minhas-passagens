// Dois monitores da mesma rota, um só direto e um com conexão, podem buscar a mesma data no
// mesmo dia: o que um guardou não apaga o do outro.
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { Offer } from "@/lib/prices/types";
import { admin, novaPessoa, type PessoaTeste } from "./apoio";

vi.mock("server-only", () => ({}));
const { guardarBuscasPorData } = await import("@/lib/prices/google-do-dia");

let ana: PessoaTeste;
beforeAll(async () => {
  ana = await novaPessoa("google-do-dia");
});
afterAll(async () => {
  if (ana) await admin().auth.admin.deleteUser(ana.id);
});

const DIA = "2027-05-03";
const voo = (time: string, transfers: number): Offer => ({
  date: DIA,
  time,
  origin: "SDU",
  destination: "CGH",
  airline: "G3",
  flightNumber: "G3 1001",
  priceCents: 25500,
  currency: "BRL",
  transfers,
  durationMin: 65,
  foundAt: null,
});
const opiniao = {
  faixa: { deCents: 28000, ateCents: 42000 },
  nivel: "low",
  historico: [{ dia: "2027-02-27", centavos: 31000 }],
};
const guardar = (soDireto: boolean, ofertas: Offer[], comOpiniao: boolean, userId = ana.id) =>
  guardarBuscasPorData(
    admin(),
    { userId, origin: "SDU", destination: "CGH", hoje: "2027-03-01" },
    [DIA],
    soDireto,
    {
      google: [{ date: DIA, respondeu: true, falhou: false, menorCents: null }],
      ofertasDoGoogle: ofertas,
      opinioesDoGoogle: new Map(comOpiniao ? [[DIA, opiniao]] : []),
    },
  );

it("a segunda busca do dia não apaga os voos nem a faixa típica da primeira", async () => {
  await guardar(false, [voo("07:10", 0), voo("09:00", 1)], true);
  await guardar(true, [voo("07:10", 0)], false);
  const { data } = await admin().from("google_do_dia").select("*").eq("user_id", ana.id).single();
  expect(data!.voos).toHaveLength(1);
  expect(data!.voos_com_conexao).toHaveLength(2);
  expect(data).toMatchObject({ faixa_de_cents: 28000, faixa_ate_cents: 42000, nivel: "low" });
  expect(data!.historico).toHaveLength(1);
});

it("se a gravação falha, a checagem segue: a falha vai para o registro", async () => {
  const semDono = "00000000-0000-4000-8000-000000000000";
  await expect(guardar(true, [voo("07:10", 0)], true, semDono)).resolves.toBeUndefined();
  const { data } = await admin()
    .from("registro_falhas")
    .select("id")
    .eq("origem", "precos:google-do-dia");
  expect(data!.length).toBeGreaterThan(0);
  await admin().from("registro_falhas").delete().eq("origem", "precos:google-do-dia");
});
