// A exportação da conta traz todas as linhas da pessoa, mesmo acima das 1.000 que o Supabase
// devolve por leitura, e só as dela.
import { afterAll, beforeAll, expect, it } from "vitest";
import { EXTRA_EXPORT_COLUMNS } from "@/lib/account/export-tables";
import { lerTudo } from "@/lib/account/ler-tudo";
import { addDays } from "@/lib/holidays/dates";
import { admin, novaPessoa, type PessoaTeste } from "./apoio";

let ana: PessoaTeste;
let bia: PessoaTeste;

beforeAll(async () => {
  [ana, bia] = [await novaPessoa("exporta-ana"), await novaPessoa("exporta-bia")];
});
afterAll(async () => {
  for (const p of [ana, bia]) if (p) await admin().auth.admin.deleteUser(p.id);
});

const linhas = (p: PessoaTeste, quantas: number) =>
  Array.from({ length: quantas }, (_, i) => ({
    user_id: p.id,
    origin: "SDU",
    destination: "CGH",
    flight_date: addDays("2027-01-01", i),
    visto_em: "2026-12-26",
    menor_cents: 30000,
  }));

it("2.001 preços: nenhum fica de fora, nenhum se repete e nenhum é de outra pessoa", async () => {
  for (const l of [linhas(ana, 2001), linhas(bia, 3)])
    expect((await admin().from("google_do_dia").insert(l)).error).toBeNull();
  const lidas = (await lerTudo(ana.cliente, "google_do_dia", "*", ana.id)) as {
    flight_date: string;
    user_id: string;
  }[];
  expect(lidas).toHaveLength(2001);
  expect(new Set(lidas.map((l) => l.flight_date)).size).toBe(2001);
  expect(lidas.every((l) => l.user_id === ana.id)).toBe(true);
});

it("a própria pessoa consegue ler todas as tabelas da exportação", async () => {
  for (const [tabela, colunas] of Object.entries(EXTRA_EXPORT_COLUMNS))
    expect(Array.isArray(await lerTudo(ana.cliente, tabela, colunas, ana.id)), tabela).toBe(true);
});
