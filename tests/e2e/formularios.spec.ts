// Depois de salvar (ou de um erro), o que está na tela é o que a pessoa escolheu. O React
// limpa o formulário no fim da ação e os menus voltavam para a opção antiga: salvar de novo
// gravaria essa opção sem ninguém ver.
import { expect, test } from "@playwright/test";
import { admin, apagarPessoa, emDias, entrar, novaPessoa, semearVoo, type Pessoa } from "./apoio";

let ana: Pessoa;

test.beforeEach(async ({ context, baseURL }) => {
  ana = await novaPessoa("Ana");
  await entrar(context, ana, baseURL!);
});
test.afterEach(() => apagarPessoa(ana));

test("Perfil: a cidade nova continua na tela depois de salvar", async ({ page }) => {
  await page.goto("/app/perfil");
  const casa = page.getByLabel("Cidade onde você mora");
  const estado = page.locator('select[name="uf"]');
  const cidade = page.locator('select[name="holiday_city"]');
  await casa.selectOption("São Paulo");
  await estado.selectOption("SP");
  await cidade.selectOption("SP-SP");
  await page.getByRole("button", { name: "Salvar", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Perfil salvo.");
  await expect(casa).toHaveValue("São Paulo");
  await expect(estado).toHaveValue("SP");
  await expect(cidade).toHaveValue("SP-SP");

  // Salvar de novo, sem recarregar, não volta para a cidade antiga.
  await page.getByLabel("Nome").fill("Ana de Novo");
  await page.getByRole("button", { name: "Salvar", exact: true }).click();
  const gravado = async () => {
    const { data } = await admin()
      .from("profiles")
      .select("display_name, home_city, uf, holiday_city")
      .eq("id", ana.id)
      .single();
    return data;
  };
  await expect.poll(gravado).toEqual({
    display_name: "Ana de Novo",
    home_city: "São Paulo",
    uf: "SP",
    holiday_city: "SP-SP",
  });
});

test("Créditos: com erro, nada do que foi preenchido se perde; ao registrar, limpa", async ({
  page,
}) => {
  await page.goto("/app/creditos");
  const tipo = page.getByLabel("Tipo");
  const valor = page.getByLabel("Valor (R$)");
  const empresa = page.getByLabel("Companhia ou agência");
  await tipo.selectOption("refund");
  await valor.fill("abc");
  await empresa.fill("Empresa Fictícia");
  await page.getByRole("button", { name: "Registrar" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
  await expect(tipo).toHaveValue("refund");
  await expect(valor).toHaveValue("abc");
  await expect(empresa).toHaveValue("Empresa Fictícia");

  await valor.fill("150");
  await page.getByRole("button", { name: "Registrar" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Registrado." })).toBeVisible();
  await expect(valor).toHaveValue("");
  await expect(tipo).toHaveValue("credit");
  await expect(page.getByLabel("Validade")).toBeVisible();
  const { data } = await admin()
    .from("refunds_credits")
    .select("kind, amount_cents")
    .eq("user_id", ana.id);
  expect(data).toEqual([{ kind: "refund", amount_cents: 15000 }]);
});

test("Monitor: com erro, os menus ficam como a pessoa deixou", async ({ page }) => {
  await page.goto("/app/monitor/novo");
  const tipo = page.getByLabel("Tipo");
  const unidade = page.getByLabel("Unidade da margem");
  await page.getByLabel("Origem").fill("CGH");
  await page.getByLabel("Destino").fill("SDU");
  await tipo.selectOption("holiday");
  await unidade.selectOption("pct");
  await page.getByLabel("Preço-alvo (R$)").fill("abc");
  await page.getByRole("button", { name: "Acompanhar o preço" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Preço-alvo");
  await expect(tipo).toHaveValue("holiday");
  await expect(unidade).toHaveValue("pct");
});

test("Feriado próprio: com erro ou data que não existe, o que foi digitado fica", async ({
  page,
}) => {
  await page.goto("/app/calendario");
  const nome = page.getByLabel("Nome do feriado");
  const tipo = page.getByLabel("Tipo", { exact: true });
  await page.getByText("Adicionar feriado ou data").first().click();
  await nome.fill("X");
  await tipo.selectOption("optional");
  await page.getByRole("button", { name: "Adicionar", exact: true }).click();
  await expect(page.getByText("Dê um nome ao feriado")).toBeVisible();
  await expect(nome).toHaveValue("X");
  await expect(tipo).toHaveValue("optional");

  await nome.fill("Aniversário Fictício");
  await page.getByRole("button", { name: "Adicionar", exact: true }).click();
  await expect(page.getByText("Feriado adicionado.")).toBeVisible();
  await expect(nome).toHaveValue("");
});

/** Uma passagem achada no Gmail, à espera na tela de importar. */
async function achar(locator: string, dias: number) {
  const recebido = emDias(-1, 9);
  const m = await admin()
    .from("mail_messages")
    .insert({
      user_id: ana.id,
      provider_message_id: `formularios-${ana.id.slice(0, 8)}-${locator}`,
      sender_domain: "agencia.example.com",
      received_at: recebido,
      status: "extracted",
      class: "confirmation",
    })
    .select("id")
    .single();
  if (m.error) throw m.error;
  const { error } = await admin()
    .from("import_candidates")
    .insert({
      user_id: ana.id,
      message_id: m.data.id,
      received_at: recebido,
      draft: {
        locator,
        airline: "G3",
        seller: "",
        channel: "airline",
        amount: "300,00",
        currency: "BRL",
        miles: "",
        taxes: "",
        purchased_on: "",
        tag: "personal",
        status: "active",
        source: "email",
        notes: "",
        legs: [
          {
            airline: "G3",
            flight_number: "",
            origin: "SDU",
            destination: "CGH",
            departure_local: `${emDias(dias, 9).slice(0, 10)}T09:00`,
            arrival_local: "",
            passenger: "",
          },
        ],
      },
    });
  if (error) throw error;
}

test("Importar: a passagem desmarcada continua desmarcada depois de importar as outras", async ({
  page,
}) => {
  const conta = await admin()
    .from("mail_accounts")
    .insert({ user_id: ana.id, provider: "gmail", status: "active" });
  if (conta.error) throw conta.error;
  await achar("TESTEA", 20);
  await achar("TESTEB", 40);
  await page.goto("/app/passagens/importar");
  const caixas = page.getByRole("checkbox", { name: /SDU → CGH/ });
  await expect(caixas).toHaveCount(2);
  await caixas.last().uncheck();
  await page.getByRole("button", { name: "Importar marcadas" }).click();
  await expect(caixas).toHaveCount(1);
  await expect(caixas).not.toBeChecked();
});

test("Ônibus: com erro, a lista colada fica para corrigir", async ({ page }) => {
  await page.goto("/app/passagens/onibus");
  const lista = page.getByLabel("Passagens de ônibus");
  await lista.fill("isto não é uma passagem");
  await page.getByRole("button", { name: "Gravar passagens" }).click();
  await expect(page.getByText("Nada foi gravado")).toBeVisible();
  await expect(lista).toHaveValue("isto não é uma passagem");
});

test("Paguei com crédito: depois de registrar, o valor sugerido é o que falta", async ({
  page,
}) => {
  const id = await semearVoo(ana, {
    localizador: "TESTECRED",
    origem: "SDU",
    destino: "CGH",
    partidaUtc: emDias(20, 9),
  });
  const creditos = ["Maior", "Menor"].map((provider, i) => ({
    user_id: ana.id,
    kind: "credit",
    provider,
    amount_cents: i ? 30000 : 50000,
    issued_on: emDias(-10, 12).slice(0, 10),
  }));
  const { error } = await admin().from("refunds_credits").insert(creditos);
  if (error) throw error;
  await page.goto(`/app/passagens/${id}`);
  await page.locator("summary", { hasText: "Paguei com crédito" }).click();
  const credito = page.getByLabel("Crédito usado");
  const valor = page.getByLabel("Valor usado (R$)");
  await credito.selectOption({
    label: await credito.locator("option", { hasText: "Menor" }).innerText(),
  });
  await expect(valor).toHaveValue("300,00");
  await valor.fill("250");
  await page
    .locator("details", { has: credito })
    .getByRole("button", { name: "Registrar" })
    .click();
  await expect(page.getByText(/^Registrado\./)).toBeVisible();
  // A passagem custou R$ 450: faltam R$ 200, seja qual for o crédito escolhido.
  await expect(valor).toHaveValue(/^(200,00|50,00)$/);
  await expect(credito.locator("option:checked")).toContainText(
    (await valor.inputValue()) === "200,00" ? "Maior" : "Menor",
  );
});
