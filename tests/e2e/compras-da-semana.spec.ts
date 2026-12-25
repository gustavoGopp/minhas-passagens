// "Compras da semana" (15 exemplos aprovados pelo dono em 25/12/2026). As regras têm teste
// próprio (src/lib/semanas/compras.test.ts); aqui, a tela com o banco de verdade.
import { expect, test } from "@playwright/test";
import { diaDaLinhaNoInicio } from "../../src/lib/semanas/compras";
import {
  admin,
  apagarPessoa,
  conferirTela,
  emDias,
  entrar,
  novaPessoa,
  semearVoo,
  type Pessoa,
} from "./apoio";

const DIA_DA_SEMANA = { seg: 1, qui: 4, sex: 5 };

/** O próximo `dia` da semana a pelo menos `dias` dias daqui, no dia de Brasília. */
function proximo(dia: keyof typeof DIA_DA_SEMANA, dias: number): string {
  for (let d = dias; ; d++) {
    const data = emDias(d, 12).slice(0, 10);
    if (new Date(`${data}T12:00:00Z`).getUTCDay() === DIA_DA_SEMANA[dia]) return data;
  }
}
const depois = (iso: string, dias: number) =>
  new Date(Date.parse(`${iso}T12:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

async function monitor(p: Pessoa, origin: string, destination: string, dias: number[]) {
  const { data, error } = await admin()
    .from("price_monitors")
    .insert({
      user_id: p.id,
      kind: "weekly",
      origin,
      destination,
      rule: {
        kind: "weekly",
        slots: dias.map((weekday) => ({ weekday, from: "00:00", to: "23:59" })),
      },
      target_cents: 25000,
      margin_cents: 1000,
      active: true,
      last_checked_at: new Date().toISOString(),
      next_check_at: "2099-01-01T00:00:00Z",
    })
    .select("id")
    .single();
  expect(error).toBeNull();
  return data!.id as string;
}

async function preco(
  p: Pessoa,
  monitorId: string,
  dia: string,
  hora: string,
  reais: number,
  over: object = {},
) {
  const { error } = await admin()
    .from("price_observations")
    .insert({
      monitor_id: monitorId,
      user_id: p.id,
      flight_date: dia,
      departs_local: `${dia}T${hora}`,
      airline: "G3",
      flight_number: "G3 1001",
      price_cents: reais * 100,
      provider: "travelpayouts",
      observed_at: new Date().toISOString(),
      ...over,
    });
  expect(error).toBeNull();
}

test("Compras da semana: três no teto, nada, busca que falhou e a linha do Início", async ({
  page,
  context,
  baseURL,
}, info) => {
  const ana = await novaPessoa("Ana");
  try {
    const perfil = await admin()
      .from("profiles")
      .update({ home_city: "Rio de Janeiro" })
      .eq("id", ana.id);
    expect(perfil.error).toBeNull();
    const ida = await monitor(ana, "SDU", "CGH", [0, 1]);
    const volta = await monitor(ana, "CGH", "SDU", [4, 5]);
    // Longe de feriado não dá para garantir aqui; por isso o trecho par já está comprado.
    const quinta = proximo("qui", 70);
    const segunda = proximo("seg", 98);
    await semearVoo(ana, {
      localizador: "TESTEA",
      origem: "SDU",
      destino: "CGH",
      partidaUtc: `${depois(quinta, -3)}T10:00:00Z`,
    });
    await semearVoo(ana, {
      localizador: "TESTEB",
      origem: "CGH",
      destino: "SDU",
      partidaUtc: `${depois(segunda, 3)}T22:00:00Z`,
    });
    await preco(ana, volta, quinta, "19:05", 241);
    await preco(ana, volta, depois(quinta, 1), "10:00", 223, { airline: "AD" });
    // Com conexão, mais barato: não vale.
    await preco(ana, ida, segunda, "06:00", 150, { transfers: 1 });
    await preco(ana, ida, segunda, "07:00", 248, { airline: "LA", flight_number: "LA 3001" });
    await entrar(context, ana, baseURL!);

    await page.goto("/app/compras");
    await expect(page.getByRole("heading", { name: "2 dentro do teto" })).toBeVisible();
    await expect(page.getByText(/Até R\$\s260 cada uma\. As duas somam R\$\s489\./)).toBeVisible();
    const daVolta = page.getByRole("link", { name: /São Paulo → Rio/ });
    await expect(daVolta).toContainText(`qui ${ddmm(quinta)} às 19:05`);
    await expect(daVolta).toContainText(
      /Na sexta às 10:00 custa R\$\s18 a menos e dá 15 horas a menos em casa\./,
    );
    await expect(daVolta).toHaveAttribute("href", /^\/app\/comprar\?.*voo=G31001/);
    await expect(page.getByRole("link", { name: /Rio → São Paulo/ })).toContainText(/R\$\s248/);
    await expect(page.getByRole("heading", { name: "Ainda faltam" })).toBeVisible();
    await conferirTela(page, info, "compras-1-no-teto");

    // A linha do Início só existe no domingo e na segunda.
    await page.goto("/app");
    await expect(page.getByRole("heading", { level: 1, name: "Início" })).toBeVisible();
    await expect(page.getByText("Ver as próximas semanas")).toBeVisible();
    await expect(page.getByRole("link", { name: /Compras da semana: 2 dentro/ })).toHaveCount(
      diaDaLinhaNoInicio(new Date().toISOString(), "America/Sao_Paulo") ? 1 : 0,
    );

    // Teto menor: nada, e o mais perto.
    const menor = await admin()
      .from("price_monitors")
      .update({ target_cents: 20000 })
      .eq("user_id", ana.id);
    expect(menor.error).toBeNull();
    await page.goto("/app/compras");
    await expect(page.getByRole("heading", { name: "Hoje, nada para comprar" })).toBeVisible();
    await expect(page.getByText(/R\$\s13 acima do teto\./)).toBeVisible();
    await conferirTela(page, info, "compras-2-nada");

    const falhou = await admin()
      .from("price_monitors")
      .update({ last_error: "Todas as consultas falharam." })
      .eq("id", volta);
    expect(falhou.error).toBeNull();
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "Hoje não consegui ver os preços da volta" }),
    ).toBeVisible();
    await expect(page.getByText("nada para comprar")).toHaveCount(0);
    await conferirTela(page, info, "compras-3-nao-vi");
  } finally {
    await apagarPessoa(ana);
  }
});
