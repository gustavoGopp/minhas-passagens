// Ajustes: a rotina escrita uma vez ("App mais simples", doze exemplos aprovados pelo dono em
// 26/12/2026) e as linhas que dizem como cada ajuste está.
import { expect, test } from "@playwright/test";
import { admin, apagarPessoa, conferirTela, entrar, novaPessoa } from "./apoio";

test("Sua rotina: escrever, errar o teto, salvar e mudar a volta num lugar só", async ({
  page,
  baseURL,
}, info) => {
  const p = await novaPessoa("Rotina");
  const gravados = async () => {
    const { data, error } = await admin()
      .from("price_monitors")
      .select("id, origin, horizon_weeks, target_cents, margin_cents, rule")
      .eq("user_id", p.id)
      .order("created_at");
    if (error) throw error;
    return data;
  };
  try {
    await entrar(page.context(), p, baseURL!);
    await page.goto("/app/ajustes");
    await page.getByRole("link", { name: "Escrever minha rotina" }).click();
    await expect(page.getByRole("heading", { level: 1 }).last()).toHaveText("Sua rotina");
    const teto = page.getByLabel("Teto por passagem (R$)");
    const salvar = page.getByRole("button", { name: "Salvar", exact: true });

    for (const dia of ["Ida domingo", "Ida segunda", "Volta quinta", "Volta sexta"])
      await page.getByRole("button", { name: dia }).click();
    await page.getByLabel("Ida domingo, a partir de").fill("12:00");
    await page.getByLabel("Ida segunda, até").fill("08:00");

    // O que não dá para entender é recusado com a frase, e nada se perde na tela.
    await teto.fill("1,234");
    await salvar.click();
    await expect(page.locator("form").getByRole("alert")).toContainText("Teto: ");
    await expect(teto).toHaveValue("1,234");
    expect(await gravados()).toEqual([]);

    await teto.fill("250");
    await page.getByLabel("Aceita até (R$)").fill("260");
    await conferirTela(page, info, "rotina-1-escrita");
    await salvar.click();
    await expect(page).toHaveURL(/\/app\/ajustes$/);
    await expect(page.getByRole("status").filter({ hasText: "Ajustes salvos." })).toBeVisible();
    await expect(page.getByRole("region", { name: "Sua rotina" })).toContainText(
      /Vai domingo depois das 12h ou segunda até 8h\..*Paga até R\$\s250\./,
    );
    const antes = await gravados();
    expect(antes.map((m) => [m.origin, m.horizon_weeks, m.target_cents, m.margin_cents])).toEqual([
      ["SDU", 21, 25000, 1000],
      ["CGH", 21, 25000, 1000],
    ]);

    // A volta passa de quinta e sexta para quarta: a ida e o teto não mudam.
    await page.getByRole("link", { name: "Mudar a rotina" }).click();
    for (const dia of ["quinta", "sexta", "quarta"])
      await page.getByRole("button", { name: `Volta ${dia}` }).click();
    await page.getByLabel("Volta quarta, a partir de").fill("18:00");
    await salvar.click();
    await expect(page.getByRole("region", { name: "Sua rotina" })).toContainText(
      "Volta quarta depois das 18h",
    );
    const depois = await gravados();
    expect(depois.map((m) => m.id)).toEqual(antes.map((m) => m.id));
    expect(depois[0].rule).toEqual(antes[0].rule);
    expect(depois[1].rule.slots).toEqual([{ weekday: 3, from: "18:00", to: "23:59" }]);

    // O app anota que as telas foram abertas: só o nome e o dia.
    const telas = async () => {
      const { data } = await admin().from("telas_abertas").select("tela").eq("user_id", p.id);
      return (data ?? []).map((t) => t.tela).sort();
    };
    await expect.poll(telas).toEqual(["ajustes", "rotina"]);
  } finally {
    await apagarPessoa(p);
  }
});

test("Ajustes diz como cada um está, e “Você” desenha o silêncio", async ({
  page,
  baseURL,
}, info) => {
  const p = await novaPessoa("Ajustes");
  try {
    const { error } = await admin()
      .from("profiles")
      .update({ home_city: "São Paulo", quiet_hours_start: "22:30", quiet_hours_end: "06:00" })
      .eq("id", p.id);
    if (error) throw error;
    await entrar(page.context(), p, baseURL!);
    await page.goto("/app/conta");
    for (const linha of [
      /^Gmail Não conectado/,
      /^Avisos Nenhum aviso chega agora/,
      /^Você e feriados São Paulo, silêncio das 22h30 às 6h/,
    ])
      await expect(page.getByRole("link", { name: linha })).toBeVisible();
    await conferirTela(page, info, "ajustes-com-situacao");

    await page.getByRole("link", { name: /^Você e feriados/ }).click();
    const faixas = page.locator("[data-silencio]");
    await expect(faixas).toHaveCount(2);
    // Do meio-dia às 14h o silêncio cabe num dia só: uma faixa.
    await page.getByLabel("Começa às").fill("12:00");
    await page.getByLabel("Termina às").fill("14:00");
    await expect(faixas).toHaveCount(1);
    await page.getByRole("checkbox", { name: /Pontos facultativos/ }).uncheck();
    await page.getByRole("button", { name: "Salvar" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Perfil salvo." })).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Começa às")).toHaveValue("12:00");
    await expect(page.getByRole("checkbox", { name: /Pontos facultativos/ })).not.toBeChecked();
  } finally {
    await apagarPessoa(p);
  }
});
