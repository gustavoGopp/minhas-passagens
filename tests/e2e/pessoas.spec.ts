// A aba Pessoas nas telas (14 exemplos aprovados pelo dono em 27/12/2026): criar a busca da mãe,
// ver o preço, comprar, encerrar, e nada disso no Início, em Viagens ou em Dinheiro.
import { expect, test } from "@playwright/test";
import { admin, apagarPessoa, conferirTela, emDias, entrar, novaPessoa } from "./apoio";

const dia = (n: number) => emDias(n, 12).slice(0, 10);
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

test("Pessoas: a busca da mãe, do pedido até a compra, fora da rotina", async ({
  page,
  context,
  baseURL,
}, info) => {
  const ana = await novaPessoa("Ana");
  const db = admin();
  try {
    const chave = await db.from("user_integrations").insert({
      user_id: ana.id,
      provider: "travelpayouts",
      encrypted_key: "ficticia",
      key_hint: "teste",
    });
    if (chave.error) throw chave.error;
    await entrar(context, ana, baseURL!);
    const tela = page.getByRole("main").filter({ visible: true });

    await page.goto("/app/pessoas");
    await expect(tela.getByRole("heading", { name: "Vai comprar para alguém?" })).toBeVisible();
    await conferirTela(page, info, "pessoas-vazia");

    // O erro diz o que falta e não apaga o que já foi escrito.
    await tela.getByRole("link", { name: "Criar a primeira busca" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Nova busca" })).toBeVisible();
    await tela.getByLabel("Para quem").fill("Mãe");
    await tela.getByLabel("De", { exact: true }).fill("São Paulo");
    await tela.getByLabel("Para", { exact: true }).fill("Salvador");
    await tela.getByLabel("Ida").fill(dia(40));
    await tela.getByLabel("Volta (opcional)").fill(dia(45));
    await tela.getByLabel("Pode variar").selectOption("2");
    await tela.getByLabel(/Até quanto/).fill("450");
    await tela.getByRole("button", { name: "Acompanhar o preço" }).click();
    await expect(tela.getByRole("alert")).toContainText("mais de um aeroporto");
    await expect(tela.getByLabel("Para quem")).toHaveValue("Mãe");
    await expect(tela.getByLabel("Pode variar")).toHaveValue("2");
    await conferirTela(page, info, "pessoas-nova");
    await tela.getByLabel("De", { exact: true }).fill("GIG");
    await tela.getByRole("button", { name: "Acompanhar o preço" }).click();

    await expect(page.getByText("Busca salva.")).toBeVisible();
    await expect(page).toHaveURL(/\/app\/pessoas(\?salvo=1)?$/);
    const ida = tela.getByRole("link", { name: /Rio.*Salvador/ });
    const volta = tela.getByRole("link", { name: /Salvador.*Rio/ });
    await expect(tela.getByRole("heading", { level: 2, name: "Mãe" })).toBeVisible();
    await expect(ida).toContainText(`a ${ddmm(dia(42))}, o dia mais barato`);
    await expect(ida).toContainText("Ainda sem preço");
    await expect(volta).toBeVisible();

    // A checagem do dia, como o agendador grava.
    const lidas = await db
      .from("price_monitors")
      .select("id, origin, destination")
      .eq("user_id", ana.id);
    if (lidas.error) throw lidas.error;
    for (const m of lidas.data) {
      const daIda = m.origin === "GIG";
      const checagem = await db
        .from("price_checks")
        .insert({
          user_id: ana.id,
          monitor_id: m.id,
          provider: "travelpayouts",
          target_dates: 5,
          dates_matched: 2,
          min_price_cents: daIda ? 43000 : 47000,
        })
        .select("id")
        .single();
      if (checagem.error) throw checagem.error;
      const voos = await db.from("price_observations").insert(
        [0, 1].map((i) => ({
          user_id: ana.id,
          monitor_id: m.id,
          check_id: checagem.data.id,
          provider: "travelpayouts",
          origin: m.origin,
          destination: m.destination,
          flight_date: dia((daIda ? 40 : 45) + i),
          departs_local: `${dia((daIda ? 40 : 45) + i)}T09:40`,
          airline: "G3",
          flight_number: "2040",
          price_cents: (daIda ? 43000 : 47000) + i * 5000,
        })),
      );
      if (voos.error) throw voos.error;
      const visto = await db
        .from("price_monitors")
        .update({ last_checked_at: new Date().toISOString() })
        .eq("id", m.id);
      if (visto.error) throw visto.error;
    }
    await page.goto("/app/pessoas");
    await expect(ida).toContainText(/R\$\s430/);
    await expect(ida).toContainText("Dentro do teto");
    await expect(volta).toContainText(/R\$\s20 acima do teto/);
    await conferirTela(page, info, "pessoas-lista");

    // Nada disso aparece no que é de quem usa o app.
    for (const endereco of ["/app", "/app/viagens", "/app/dinheiro"]) {
      await page.goto(endereco);
      await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })).toBeVisible();
      await page.waitForLoadState("networkidle");
      await expect(tela).not.toContainText(/Mãe|Salvador|SSA/);
    }

    await page.goto("/app/pessoas");
    await ida.click();
    await expect(page.getByText("Para Mãe")).toBeVisible();
    await expect(tela.getByRole("link", { name: "Comprar", exact: true })).toHaveAttribute(
      "href",
      /^\/app\/comprar\?/,
    );
    await expect(tela.getByText(/Avisa até R\$\s450, por pessoa/)).toBeVisible();
    await conferirTela(page, info, "pessoas-busca");
    const endereco = page.url();

    // O endereço de trecho leva à tela dela.
    await page.goto(endereco.replace("/pessoas/", "/trecho/"));
    await expect(page).toHaveURL(endereco);

    // Mudar o teto deste sentido.
    await tela.getByRole("link", { name: "Editar" }).click();
    await expect(tela.getByRole("textbox", { name: "Dia" })).toHaveValue(dia(40));
    await expect(tela.getByLabel("Pode variar")).toHaveValue("2");
    await conferirTela(page, info, "pessoas-editar");
    await tela.getByLabel(/Até quanto/).fill("400");
    await tela.getByRole("button", { name: "Salvar" }).click();
    await expect(tela.getByText(/R\$\s30 acima do teto/)).toBeVisible();

    await tela.getByRole("button", { name: "Já comprei" }).click();
    await expect(tela.getByText("Comprada", { exact: true })).toBeVisible();
    await expect(tela.getByRole("button", { name: "Voltar a olhar" })).toBeVisible();
    await tela.getByRole("link", { name: "Pessoas" }).click();
    await expect(volta).toBeVisible();
    await expect(ida).toBeHidden();
    await tela.getByText("Ver 1 encerrada").click();
    await expect(ida).toContainText("Comprada");
    await conferirTela(page, info, "pessoas-encerradas");

    // Apagar pergunta antes e volta à aba.
    await volta.click();
    page.once("dialog", (d) => d.accept());
    await tela.getByRole("button", { name: "Apagar" }).click();
    await expect(page).toHaveURL(/\/app\/pessoas$/);
    await expect(volta).toHaveCount(0);
  } finally {
    await apagarPessoa(ana);
  }
});
