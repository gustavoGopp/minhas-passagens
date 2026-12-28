// O que cabe no teto, o que passa dele e a busca que falhou, em Viagens. "Compras da semana"
// (15 exemplos aprovados em 25/12/2026) deixou de ser tela em 26/12/2026: o resumo de domingo
// continua com as regras dela (src/lib/semanas/compras.test.ts), e o preço está em cada semana.
import { expect, test } from "@playwright/test";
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
      provider: "serpapi",
      observed_at: new Date().toISOString(),
      ...over,
    });
  expect(error).toBeNull();
}

test("Viagens: dentro do teto, acima dele e a busca que falhou", async ({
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

    // O endereço antigo, que está em e-mail já enviado, abre em Viagens.
    await page.goto("/app/compras?semanas=todas");
    await expect(page).toHaveURL(/\/app\/viagens\?semanas=todas$/);
    const daVolta = page.locator(`a[href^="/app/trecho/volta-${quinta}"]`);
    // Quinta com voo no teto; na sexta, mais barato: a linha mostra o menor.
    await expect(daVolta).toContainText(/Dentro do teto.*R\$\s223/);
    const daIda = page.locator(`a[href^="/app/trecho/ida-${depois(segunda, -1)}"]`);
    // O voo com conexão, mais barato, não vale.
    await expect(daIda).toContainText(/Latam.*Dentro do teto.*R\$\s248/i);
    await conferirTela(page, info, "viagens-1-no-teto");

    // Dentro do trecho: a compra do mais barato e o outro dia, com o preço dele.
    await daVolta.click();
    await expect(page.getByRole("link", { name: "Comprar na Azul" })).toHaveAttribute(
      "href",
      /^\/app\/comprar\?/,
    );
    await expect(
      page.getByRole("region", { name: "Também serve" }).getByRole("link"),
    ).toHaveAttribute("href", /^\/app\/comprar\?.*voo=G31001/);

    // Teto menor: os mesmos preços, agora acima dele.
    const menor = await admin()
      .from("price_monitors")
      .update({ target_cents: 20000 })
      .eq("user_id", ana.id);
    expect(menor.error).toBeNull();
    await page.goto("/app/viagens?semanas=todas");
    await expect(daVolta).toContainText(/R\$\s223/);
    await expect(daVolta).not.toContainText("teto");
    await expect(page.getByText(/não consegui ver os preços/)).toHaveCount(0);

    const falhou = await admin()
      .from("price_monitors")
      .update({ last_error: "Todas as consultas falharam." })
      .eq("id", volta);
    expect(falhou.error).toBeNull();
    await page.reload();
    await expect(page.getByText("Hoje não consegui ver os preços da volta.")).toBeVisible();
    await conferirTela(page, info, "viagens-2-nao-vi");

    // Dá para parar a busca da rotina e ligar de novo, sem perder o histórico.
    await daVolta.click();
    await expect(page.getByRole("heading", { level: 1, name: "Falta a volta" })).toBeVisible();
    // O Next guarda a tela anterior, escondida: vale o que está à vista.
    await expect(
      page.getByText(/A fonte de preços não respondeu/).filter({ visible: true }),
    ).toHaveCount(1);
    await page.getByText("Ver o preço agora").click();
    await page.getByRole("link", { name: /Ver tudo desta busca/ }).click();
    await expect(page.getByRole("link", { name: "Mudar a rotina" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Apagar" })).toBeVisible();
    await conferirTela(page, info, "viagens-3-busca-da-rotina");
    const ligado = async () =>
      (await admin().from("price_monitors").select("active").eq("id", volta).single()).data?.active;
    await page.getByRole("button", { name: "Pausar" }).click();
    await expect.poll(ligado).toBe(false);
    await page.goto("/app/viagens");
    await page.getByText("Ver 1 parada").click();
    await page
      .getByRole("region", { name: "Fora da rotina" })
      .getByRole("link", { name: /Pausado/ })
      .click();
    await page.getByRole("button", { name: "Retomar" }).click();
    await expect.poll(ligado).toBe(true);
  } finally {
    await apagarPessoa(ana);
  }
});

// "Google toda manhã, grátis" (dono, 28/12/2026): o preço diz que é do Google e de quando, e
// "Compre" só com voo visto hoje.
test("Rotina: o preço do Google de hoje, o de ontem e o que ainda não tem voo", async ({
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
    await monitor(ana, "SDU", "CGH", [0, 1]);
    const volta = await monitor(ana, "CGH", "SDU", [4, 5]);
    const hoje = new Date().toISOString();
    const ontem = new Date(Date.now() - 86_400_000).toISOString();
    const quintas = [70, 77, 84, 91].map((d) => proximo("qui", d));
    const linhas = [
      { dia: quintas[0], reais: 304, em: hoje },
      { dia: quintas[1], reais: 242, em: hoje },
      { dia: quintas[2], reais: 241, em: ontem },
    ];
    const guardado = await admin()
      .from("google_do_dia")
      .insert(
        linhas.map(({ dia, reais, em }) => ({
          user_id: ana.id,
          origin: "CGH",
          destination: "SDU",
          flight_date: dia,
          visto_em: em.slice(0, 10),
          no_horario: { centavos: reais * 100, em, filtro: "0,23||direto" },
        })),
      );
    expect(guardado.error).toBeNull();
    await preco(ana, volta, quintas[3], "19:05", 240);
    // A fonte grátis, mais barata, não aparece na rotina.
    await preco(ana, volta, quintas[0], "19:05", 150, { provider: "travelpayouts" });
    await entrar(context, ana, baseURL!);

    await page.goto("/app/viagens?semanas=todas");
    const linha = (n: number) => page.locator(`a[href^="/app/trecho/volta-${quintas[n]}"]`);
    await expect(linha(0)).toContainText(/Google, hoje às \d+h/);
    await expect(linha(0)).toContainText(/R\$\s304/);
    await expect(linha(0)).not.toContainText("Compre");
    await expect(linha(1)).toContainText("Falta ver o voo");
    await expect(linha(1)).not.toContainText("Compre");
    await expect(linha(2)).toContainText("Google, ontem");
    await expect(linha(2)).toContainText("Espere");
    await expect(linha(3)).toContainText("Compre");
    await expect(page.getByText(/confira o preço/i)).toHaveCount(0);
    await conferirTela(page, info, "viagens-4-google");

    await linha(1).click();
    await expect(page.getByText("O preço é do Google, de hoje")).toBeVisible();
    await expect(page.getByRole("link", { name: /Procurar no Google Voos/ })).toBeVisible();
    await conferirTela(page, info, "viagens-5-sem-voo");
    await page.goto(`/app/trecho/volta-${quintas[3]}`);
    await expect(page.getByRole("link", { name: "Comprar na Gol" })).toBeVisible();
    await conferirTela(page, info, "viagens-6-compre");
  } finally {
    await apagarPessoa(ana);
  }
});
