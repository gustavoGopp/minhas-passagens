// Sétima entrega: marcar "Não viajo" em Viagens e desfazer.
import { expect, test } from "@playwright/test";
import { admin, apagarPessoa, conferirTela, emDias, entrar, novaPessoa, semearVoo } from "./apoio";

test("Não viajo: marca a ida, depois a volta, e desfaz", async ({
  page,
  context,
  baseURL,
}, info) => {
  const ana = await novaPessoa("Ana");
  try {
    for (const [origin, destination, dias] of [
      ["SDU", "CGH", [0, 1]],
      ["CGH", "SDU", [4, 5]],
    ] as const) {
      const { error } = await admin()
        .from("price_monitors")
        .insert({
          user_id: ana.id,
          kind: "weekly",
          origin,
          destination,
          rule: {
            kind: "weekly",
            slots: dias.map((weekday) => ({ weekday, from: "00:00", to: "23:59" })),
          },
          target_cents: 25000,
          active: true,
        });
      expect(error).toBeNull();
    }
    // Uma viagem marcada: a tela de quem já usa o app.
    await semearVoo(ana, {
      localizador: "TESTE7",
      origem: "SDU",
      destino: "SSA",
      partidaUtc: emDias(90, 9),
    });
    await entrar(context, ana, baseURL!);
    await page.goto("/app/viagens");
    // A segunda semana com ida e volta por comprar, seja qual for o dia de hoje.
    const falta = page.locator("[data-semana=falta]").filter({ hasText: "Faltam a ida e a volta" });
    // Marcada, a semana muda de nome ("07 a 08/01"); o lugar dela na lista, não.
    const dias = await falta.nth(1).getByRole("heading").innerText();
    const nomes = await page.locator("[data-semana]").allInnerTexts();
    const semana = page.locator("[data-semana]").nth(nomes.findIndex((n) => n.includes(dias)));
    await semana.getByText("Não viajo", { exact: false }).first().click();
    await conferirTela(page, info, "nao-viajo-1-escolha");
    await semana.getByRole("button", { name: /^Só na ida/ }).click();
    await expect(semana.getByRole("link", { name: /^Ida/ })).toHaveCount(0);
    await expect(semana.getByRole("link", { name: /^Volta/ })).toHaveCount(1);
    // Só a volta falta: "Não viajo" vira um toque só, e a semana recolhe numa linha.
    await semana.getByRole("button", { name: /^Não viajo/ }).click();
    await expect(semana).toHaveAttribute("data-semana", "folga");
    await expect(semana).toContainText("Você não viaja");
    await conferirTela(page, info, "nao-viajo-2-marcada");

    await semana.getByRole("button", { name: /^Desfazer/ }).click();
    await expect(semana).toHaveAttribute("data-semana", "falta");
    await expect(semana.getByRole("link", { name: /^(Ida|Volta)/ })).toHaveCount(2);

    // O botão "Não viajo" de um aviso abre só a semana dele, com as escolhas à vista.
    const domingo = new Date();
    domingo.setUTCDate(domingo.getUTCDate() + 21 - domingo.getUTCDay());
    await page.goto(`/app/semanas?dia=${domingo.toISOString().slice(0, 10)}`);
    const doAviso = page.locator("[data-semana]");
    await expect(doAviso).toHaveCount(1);
    await expect(doAviso.getByRole("button", { name: /^Nos dois trechos/ })).toBeVisible();
    await expect(page.getByRole("link", { name: "Já comprei a ida" })).toBeVisible();
    await conferirTela(page, info, "nao-viajo-3-do-aviso");
    await doAviso.getByRole("button", { name: /^Só na volta/ }).click();
    await expect(doAviso.getByRole("button", { name: /^Desfazer/ })).toBeVisible();
    await expect(page.getByRole("link", { name: "Já comprei a volta" })).toHaveCount(0);
    // Dia sem sentido no endereço: a lista de sempre.
    await page.goto("/app/semanas?dia=2020-01-01");
    await expect(page.locator("[data-semana]")).toHaveCount(8);
  } finally {
    await apagarPessoa(ana);
  }
});
