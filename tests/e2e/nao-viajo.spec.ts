// Sétima entrega: marcar "Não viajo" na tela das 8 semanas e desfazer.
import { expect, test } from "@playwright/test";
import { admin, apagarPessoa, conferirTela, emDias, entrar, novaPessoa, semearVoo } from "./apoio";

test("Não viajo: marca a semana, aparece no Início e desfaz", async ({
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
    // O Início só mostra as semanas a quem já tem passagem.
    await semearVoo(ana, {
      localizador: "TESTE7",
      origem: "SDU",
      destino: "SSA",
      partidaUtc: emDias(90, 9),
    });
    await entrar(context, ana, baseURL!);
    await page.goto("/app/semanas");
    // A segunda semana da lista: ida e volta por comprar, seja qual for o dia de hoje.
    const semana = page.getByRole("main").getByRole("listitem").nth(1);
    const semanaDoAviso = page.getByRole("main").getByRole("listitem").first();
    await expect(semana.getByText(/^Falta,/)).toHaveCount(2);
    await semana.getByText("Não viajo", { exact: false }).first().click();
    await conferirTela(page, info, "nao-viajo-1-escolha");
    await semana.getByRole("button", { name: /^Nos dois trechos/ }).click();
    await expect(semana.getByRole("button", { name: /^Desfazer/ })).toHaveCount(2);
    await expect(semana.getByText(/^Falta,/)).toHaveCount(0);
    await conferirTela(page, info, "nao-viajo-2-marcada");

    await page.goto("/app");
    const noInicio = page.getByRole("region", { name: "Próximas semanas" });
    await noInicio.getByText("Ver as próximas semanas").click();
    await expect(noInicio.getByText("Não viajo")).toHaveCount(2);
    await expect(noInicio.getByRole("button")).toHaveCount(0);
    await conferirTela(page, info, "nao-viajo-3-inicio");

    await page.goto("/app/semanas");
    // O botão "Não viajo" de um aviso abre só a semana dele, com as escolhas à vista.
    const domingo = new Date();
    domingo.setUTCDate(domingo.getUTCDate() + 21 - domingo.getUTCDay());
    await page.goto(`/app/semanas?dia=${domingo.toISOString().slice(0, 10)}`);
    await expect(page.getByRole("main").getByRole("listitem")).toHaveCount(1);
    await expect(semanaDoAviso.getByRole("button", { name: /^Nos dois trechos/ })).toBeVisible();
    await expect(page.getByRole("link", { name: "Já comprei a ida" })).toBeVisible();
    await conferirTela(page, info, "nao-viajo-4-do-aviso");
    await semanaDoAviso.getByRole("button", { name: /^Só na volta/ }).click();
    await expect(semanaDoAviso.getByRole("button", { name: /^Desfazer a volta/ })).toBeVisible();
    await expect(page.getByRole("link", { name: "Já comprei a volta" })).toHaveCount(0);
    // Dia sem sentido no endereço: a lista de sempre.
    await page.goto("/app/semanas?dia=2020-01-01");
    await expect(page.getByRole("main").getByRole("listitem").nth(1)).toBeVisible();

    await page.goto("/app/semanas");
    await semana.getByRole("button", { name: /^Desfazer a volta/ }).click();
    await expect(semana.getByText(/^Falta,/)).toHaveCount(1);
    await expect(semana.getByRole("button", { name: /^Desfazer a ida/ })).toHaveCount(1);
  } finally {
    await apagarPessoa(ana);
  }
});
