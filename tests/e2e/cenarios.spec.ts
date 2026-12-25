// Cenários de aceitação C1 a C7 (tests/aceitacao/cenarios.md), no app de verdade.
// O título de cada teste começa com o código e o título do cenário aprovado.
import { createHash, randomBytes } from "node:crypto";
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

let pessoas: Pessoa[] = [];
async function pessoa(nome: string) {
  const p = await novaPessoa(nome);
  pessoas.push(p);
  return p;
}
test.afterEach(async () => {
  for (const p of pessoas) await apagarPessoa(p);
  pessoas = [];
});

const MESES = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

/** "AAAA-MM-DDTHH:MM" daqui a `dias` dias (campo de data e hora do formulário). */
function localDaqui(dias: number, hora: string) {
  const d = new Date(Date.now() + dias * 86_400_000).toISOString().slice(0, 10);
  return `${d}T${hora}`;
}

async function preencherTrecho(
  page: import("@playwright/test").Page,
  i: number,
  t: { de?: string; para?: string; partida: string; chegada: string },
) {
  if (t.de) await page.getByLabel("De", { exact: true }).nth(i).fill(t.de);
  if (t.para) await page.getByLabel("Para", { exact: true }).nth(i).fill(t.para);
  await page.getByLabel("Partida (hora local)").nth(i).fill(t.partida);
  await page.getByLabel("Chegada (hora local)").nth(i).fill(t.chegada);
}

test("C1 — Entrar só pelo Google", async ({ page, context, baseURL }, info) => {
  await page.goto("/app/passagens");
  await expect(page).toHaveURL(/\/login/);
  await expect(page.locator('input[type="password"], input[type="email"]')).toHaveCount(0);
  const google = page.getByRole("button", { name: /Google/ });
  await expect(google).toHaveCount(1);
  await conferirTela(page, info, "c1-entrada");

  // O clique leva ao Google. A navegação é parada antes de sair do computador.
  let destino = "";
  await page.route("**/auth/v1/authorize**", async (rota) => {
    destino = rota.request().url();
    await rota.fulfill({ status: 200, contentType: "text/html", body: "<title>parado</title>" });
  });
  await google.click();
  await expect.poll(() => destino).toContain("provider=google");

  const ana = await pessoa("Ana");
  await entrar(context, ana, baseURL!);
  await page.goto("/login");
  await expect(page).toHaveURL(/\/app\/?$/);
});

test("C2 — Passagem em reais", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  await entrar(context, ana, baseURL!);
  await page.goto("/app/passagens/nova");
  await page
    .getByRole("combobox", { name: "Companhia", exact: true })
    .selectOption({ label: "Azul" });
  await page.getByLabel("Localizador").fill("TESTE2");
  await preencherTrecho(page, 0, {
    de: "SDU",
    para: "CGH",
    partida: localDaqui(30, "07:00"),
    chegada: localDaqui(30, "08:05"),
  });
  await page.getByRole("button", { name: "+ Adicionar trecho (volta ou conexão)" }).click();
  await preencherTrecho(page, 1, {
    partida: localDaqui(33, "19:00"),
    chegada: localDaqui(33, "20:05"),
  });

  // Valor ambíguo: recusado com mensagem, nada salvo.
  const valor = page.getByRole("textbox", { name: "Valor pago" });
  await valor.fill("1,234");
  await page.getByRole("button", { name: "Salvar passagem" }).click();
  await expect(page.locator("form").getByRole("alert")).toHaveText(
    "Informe um valor em reais, como 1.250,50",
  );
  await expect(page).toHaveURL(/\/nova/);
  const nada = await admin().from("bookings").select("id").eq("user_id", ana.id);
  expect(nada.data).toEqual([]);

  await valor.fill("1.000,00");
  await page.getByRole("button", { name: "Salvar passagem" }).click();
  await expect(page).toHaveURL(/\/app\/passagens\/[0-9a-f-]{36}$/);
  await expect(page.getByText("R$ 1.000,00").first()).toBeVisible();
  // A passagem salva abre para olhar: os dois trechos aparecem, na ordem.
  await expect(page.getByRole("region", { name: /^Ida/ })).toContainText("SDU → CGH");
  await expect(page.getByRole("region", { name: /^Volta/ })).toContainText("CGH → SDU");
  const salvas = await admin()
    .from("bookings")
    .select("amount_cents, flights(origin, destination)")
    .eq("user_id", ana.id);
  expect(salvas.data).toHaveLength(1);
  expect(salvas.data![0].amount_cents).toBe(100000);
  expect(salvas.data![0].flights).toHaveLength(2);
  await conferirTela(page, info, "c2-passagem-salva");
});

test("C3 — Aeroporto desconhecido", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  await entrar(context, ana, baseURL!);
  await page.goto("/app/passagens/nova");
  await page
    .getByRole("combobox", { name: "Companhia", exact: true })
    .selectOption({ label: "Azul" });
  await page.getByLabel("Localizador").fill("TESTE3");
  await page.getByRole("textbox", { name: "Valor pago" }).fill("300,00");
  await preencherTrecho(page, 0, {
    de: "ZZZ",
    para: "CGH",
    partida: localDaqui(20, "07:00"),
    chegada: localDaqui(20, "09:00"),
  });
  await expect(page.getByText(/Não conheço o aeroporto ZZZ/)).toBeVisible();
  await page.getByRole("button", { name: "Salvar passagem" }).click();
  await expect(page).toHaveURL(/\/nova/);
  // A captura espera o envio terminar: o botão "Salvando…" esmaecido é passageiro.
  await expect(page.getByRole("button", { name: "Salvar passagem" })).toBeEnabled();
  await conferirTela(page, info, "c3-aeroporto-desconhecido");
  const antes = await admin().from("bookings").select("id").eq("user_id", ana.id);
  expect(antes.data).toEqual([]);

  await page.getByLabel("Conferi os horários").check();
  await page.getByRole("button", { name: "Salvar passagem" }).click();
  await expect(page).toHaveURL(/\/app\/passagens\/[0-9a-f-]{36}$/);
  const depois = await admin().from("bookings").select("id").eq("user_id", ana.id);
  expect(depois.data).toHaveLength(1);
});

test("C4 — Próximo voo", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  await semearVoo(ana, {
    localizador: "TESTE4",
    origem: "SDU",
    destino: "CGH",
    partidaUtc: emDias(3, 10),
  });
  await entrar(context, ana, baseURL!);
  await page.goto("/app");
  const cartao = page.getByLabel("Próximo voo: SDU para CGH");
  await expect(cartao).toBeVisible();
  await expect(cartao).toContainText("10:00");
  await conferirTela(page, info, "c4-proximo-voo");
});

test("C5 — Monitor de preço", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  await entrar(context, ana, baseURL!);
  await page.goto("/app/monitor/novo");
  await page.getByLabel("Origem").fill("SDU");
  await page.getByLabel("Destino").fill("CGH");
  await page.getByLabel("Preço-alvo (R$)").fill("250");
  await page.getByRole("button", { name: "Criar monitor" }).click();
  await expect(page).toHaveURL(/\/app\/monitor\/[0-9a-f-]{36}$/);
  await page.goto("/app/monitor");
  await expect(page.getByText(/SDU\s*→\s*CGH/).first()).toBeVisible();
  await expect(page.getByText(/R\$\s*250/).first()).toBeVisible();
  const salvos = await admin().from("price_monitors").select("target_cents").eq("user_id", ana.id);
  expect(salvos.data).toEqual([{ target_cents: 25000 }]);
  await conferirTela(page, info, "c5-monitores");
});

test("C6 — Sem internet", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  await semearVoo(ana, {
    localizador: "TESTE6",
    origem: "SDU",
    destino: "CGH",
    partidaUtc: emDias(3, 10),
  });
  await entrar(context, ana, baseURL!);
  await page.goto("/app");
  await expect(page.getByLabel("Próximo voo: SDU para CGH")).toBeVisible();
  // O app guarda os próximos voos e registra o service worker na primeira visita.
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).length)).toBeGreaterThan(0);

  await context.setOffline(true);
  await page.goto("/app");
  await expect(page.getByText(/Sem conexão/)).toBeVisible();
  await expect(page.getByText("SDU").first()).toBeVisible();
  await conferirTela(page, info, "c6-sem-internet");
  await context.setOffline(false);
});

test("C7 — Cada um vê o seu", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  const bruno = await pessoa("Bruno");
  const idDaAna = await semearVoo(ana, {
    localizador: "TESTE7",
    origem: "SDU",
    destino: "CGH",
    partidaUtc: emDias(5, 9),
  });
  await semearVoo(bruno, {
    localizador: "TESTE8",
    origem: "CGH",
    destino: "SDU",
    partidaUtc: emDias(6, 18),
  });
  await entrar(context, bruno, baseURL!);
  // A lista de Bruno (no início) mostra a passagem dele e nada da Ana.
  await page.goto("/app");
  await expect(page.getByLabel("Próximo voo: CGH para SDU")).toBeVisible();
  await expect(page.getByText("TESTE8").first()).toBeVisible();
  await expect(page.getByText("TESTE7")).toHaveCount(0);
  // O endereço da passagem da Ana dá "não encontrada", sem nenhum dado dela.
  await page.goto(`/app/passagens/${idDaAna}`);
  await expect(page.getByText(/pode ter sido apagado/)).toBeVisible();
  await expect(page.getByText("TESTE7")).toHaveCount(0);
  await conferirTela(page, info, "c7-passagem-de-outra-pessoa");
});

test("C11 — Passagem de ônibus", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  await entrar(context, ana, baseURL!);
  await page.goto("/app/passagens/nova");
  await page.getByLabel("Localizador").fill("TESTE11");
  // O primeiro campo "Companhia" é o da passagem (o outro é o de cada trecho).
  await page
    .locator("label", { hasText: /^Companhia/ })
    .first()
    .locator("select")
    .selectOption({ label: "Ônibus" });
  // Ônibus não tem número de voo nem companhia por trecho.
  await expect(page.getByLabel("Voo", { exact: true })).toHaveCount(0);
  await page.getByLabel("De", { exact: true }).fill("CGH");
  await page.getByLabel("Para", { exact: true }).fill("SDU");
  await page.getByLabel("Partida (hora local)").fill(localDaqui(30, "22:50"));
  await page.getByLabel("Ponto de embarque").fill("Barra Funda");
  await page.getByLabel("Ponto de desembarque").fill("Leblon");
  await page.getByRole("button", { name: "Salvar passagem" }).click();
  await expect(page).toHaveURL(/\/app\/passagens\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: /Ônibus/ })).toBeVisible();

  const salvos = await admin()
    .from("flights")
    .select("airline, origin, destination, origin_place, destination_place")
    .eq("user_id", ana.id);
  expect(salvos.data).toEqual([
    {
      airline: "BUS",
      origin: "CGH",
      destination: "SDU",
      origin_place: "Barra Funda",
      destination_place: "Leblon",
    },
  ]);

  await page.goto("/app");
  const cartao = page.getByLabel("Próximo ônibus: CGH para SDU");
  await expect(cartao).toBeVisible();
  await expect(cartao).toContainText("22:50");
  await expect(cartao).toContainText("Barra Funda");
  await expect(cartao).toContainText("Leblon");
  await expect(cartao).toContainText("Sem check-in");
  await expect(page.getByRole("button", { name: /check-in/i })).toHaveCount(0);
  await conferirTela(page, info, "c11-proximo-onibus");
});

// Apoio ao C11: várias passagens de ônibus coladas de uma vez (sem IA).
test("Lista de ônibus colada", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  await entrar(context, ana, baseURL!);
  await page.goto("/app/passagens/onibus");
  const dia = (dias: number) => {
    const [a, m, d] = localDaqui(dias, "00:00").slice(0, 10).split("-");
    return `${d}/${m}/${a}`;
  };
  const lista = page.getByLabel("Passagens de ônibus (uma por linha)");
  await lista.fill(`${dia(20)} 22:50 | CGH > SDU | Barra Funda\n`);
  await page.getByRole("button", { name: "Gravar passagens" }).click();
  await expect(page.locator("form").getByRole("alert")).toContainText(
    "Linha 1: Escreva os pontos como embarque",
  );
  expect((await admin().from("bookings").select("id").eq("user_id", ana.id)).data).toEqual([]);

  await lista.fill(
    [
      `${dia(20)} 22:50 | CGH > SDU | Barra Funda > Leblon | TESTE12 | Viação Fictícia`,
      `${dia(23)} 22:50 | SDU > CGH | Leblon > Monumento às Bandeiras | TESTE13 | Viação Fictícia`,
    ].join("\n"),
  );
  await page.getByRole("button", { name: "Gravar passagens" }).click();
  await expect(page.getByRole("status")).toContainText("2 passagens gravadas");
  await conferirTela(page, info, "lista-de-onibus-gravada");

  await page.goto("/app");
  await expect(page.getByLabel("Próximo ônibus: CGH para SDU")).toBeVisible();
  await expect(page.getByText("Leblon → Monumento às Bandeiras")).toBeVisible();
  await conferirTela(page, info, "lista-de-onibus-no-inicio");
});

test("C13 — Apagar pede confirmação", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  const db = admin();
  const idDaPassagem = await semearVoo(ana, {
    localizador: "TESTE13",
    origem: "SDU",
    destino: "CGH",
    partidaUtc: emDias(9, 10),
  });
  const monitor = await db
    .from("price_monitors")
    .insert({
      user_id: ana.id,
      name: "Monitor fictício",
      kind: "weekly",
      origin: "SDU",
      destination: "CGH",
      rule: { kind: "weekly", slots: [{ weekday: 1, from: "00:00", to: "08:00" }] },
      target_cents: 25000,
    })
    .select("id")
    .single();
  if (monitor.error) throw monitor.error;
  const credito = await db.from("refunds_credits").insert({
    user_id: ana.id,
    kind: "credit",
    provider: "Companhia Fictícia",
    amount_cents: 30000,
    remaining_cents: 30000,
  });
  if (credito.error) throw credito.error;
  // A chave é fictícia e nunca é lida: a tela só mostra que existe uma.
  const chave = await db.from("user_integrations").insert({
    user_id: ana.id,
    provider: "travelpayouts",
    encrypted_key: "chave-ficticia-de-teste",
    key_hint: "…FIC",
  });
  if (chave.error) throw chave.error;
  await entrar(context, ana, baseURL!);

  const quantos = async (tabela: string) => {
    const r = await db.from(tabela).select("id").eq("user_id", ana.id);
    if (r.error) throw r.error;
    return r.data.length;
  };
  /** Toca no botão e responde à pergunta. Devolve o texto dela ("" se o app não perguntou). */
  const tocar = async (nome: string, resposta: "desistir" | "confirmar") => {
    let pergunta = "";
    const responder = (d: import("@playwright/test").Dialog) => {
      pergunta = d.message();
      void (resposta === "confirmar" ? d.accept() : d.dismiss());
    };
    page.once("dialog", responder);
    await page.getByRole("button", { name: nome, exact: true }).click();
    page.off("dialog", responder);
    return pergunta;
  };

  // Passagem: o app pergunta; desistindo, nada é apagado.
  await page.goto(`/app/passagens/${idDaPassagem}`);
  expect(await tocar("Apagar", "desistir")).toContain("Apagar esta passagem");
  await expect(page).toHaveURL(new RegExp(`/app/passagens/${idDaPassagem}$`));
  expect(await quantos("bookings")).toBe(1);
  await conferirTela(page, info, "c13-passagem-continua");
  expect(await tocar("Apagar", "confirmar")).toContain("Apagar esta passagem");
  await expect(page).toHaveURL(/\/app\/?$/);
  expect(await quantos("bookings")).toBe(0);

  // Monitor.
  await page.goto(`/app/monitor/${monitor.data.id}`);
  expect(await tocar("Apagar", "desistir")).toContain("Apagar este monitor");
  await expect(page).toHaveURL(new RegExp(`/app/monitor/${monitor.data.id}$`));
  expect(await quantos("price_monitors")).toBe(1);
  expect(await tocar("Apagar", "confirmar")).toContain("Apagar este monitor");
  await expect(page).toHaveURL(/\/app\/monitor\/?$/);
  expect(await quantos("price_monitors")).toBe(0);

  // Crédito.
  await page.goto("/app/creditos");
  expect(await tocar("Apagar", "desistir")).toContain("Apagar este registro");
  expect(await quantos("refunds_credits")).toBe(1);
  expect(await tocar("Apagar", "confirmar")).toContain("Apagar este registro");
  await expect.poll(() => quantos("refunds_credits")).toBe(0);

  // Chave de API.
  await page.goto("/app/integracoes");
  expect(await tocar("Remover chave", "desistir")).toContain("Remover esta chave");
  expect(await quantos("user_integrations")).toBe(1);
  expect(await tocar("Remover chave", "confirmar")).toContain("Remover esta chave");
  await expect.poll(() => quantos("user_integrations")).toBe(0);
});

test("C14 — Dia do calendário", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  const partida = emDias(5, 7);
  const idDaPassagem = await semearVoo(ana, {
    localizador: "TESTE14",
    origem: "SDU",
    destino: "CGH",
    partidaUtc: partida,
  });
  // Dia local (Brasília) da partida.
  const dia = new Date(Date.parse(partida) - 3 * 3_600_000).toISOString().slice(0, 10);
  const [ano, mes] = [Number(dia.slice(0, 4)), Number(dia.slice(5, 7))];
  const nomeDoMes = `${MESES[mes - 1]} de ${ano}`;
  await entrar(context, ana, baseURL!);

  await page.goto(`/app/calendario?ano=${ano}&mes=${mes}`);
  await expect(page.getByRole("heading", { name: nomeDoMes, exact: true })).toBeVisible();
  await page.getByRole("link", { name: /Voo de SDU para CGH às 07:00/ }).click();
  await expect(page).toHaveURL(new RegExp(`dia=${dia}`));

  const painel = page.getByRole("region", { name: /, \d+ de .+ de \d{4}$/ });
  await expect(painel.getByRole("link", { name: "Ver passagem" })).toHaveAttribute(
    "href",
    `/app/passagens/${idDaPassagem}`,
  );
  await expect(painel.getByRole("link", { name: "Monitorar preço nesta data" })).toHaveAttribute(
    "href",
    `/app/monitor/novo?data=${dia}`,
  );
  await expect(painel.getByText("Adicionar feriado ou data")).toBeVisible();
  await conferirTela(page, info, "c14-dia-do-calendario");

  // O voltar do navegador fecha o dia, no mesmo mês.
  await page.goBack();
  await expect(painel).toHaveCount(0);
  await expect(page.getByRole("heading", { name: nomeDoMes, exact: true })).toBeVisible();

  await page.goto(`/app/calendario?dia=${ano + 1}-02-31`);
  await expect(page.getByText("Essa data não existe")).toBeVisible();
  await expect(painel).toHaveCount(0);
});

test("C15 — Monitor de preço a partir de uma data", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  // Dia local de Brasília daqui a `n` dias.
  const diaLocal = (n: number) =>
    new Date(Date.now() + n * 86_400_000 - 3 * 3_600_000).toISOString().slice(0, 10);
  const dia = diaLocal(10);
  const painel = page.getByRole("region", { name: /, \d+ de .+ de \d{4}$/ });
  const acao = painel.getByRole("link", { name: "Monitorar preço nesta data" });
  const monitores = () => admin().from("price_monitors").select("kind, rule").eq("user_id", ana.id);
  await entrar(context, ana, baseURL!);

  await page.goto(`/app/calendario?dia=${dia}`);
  await acao.click();
  await expect(page).toHaveURL(new RegExp(`/app/monitor/novo\\?data=${dia}$`));
  // O Next guarda a tela anterior escondida na página: só os campos visíveis contam.
  await expect(page.getByLabel("Tipo").filter({ visible: true })).toHaveValue("dates");
  await expect(page.getByLabel("De", { exact: true }).filter({ visible: true })).toHaveValue(dia);
  await conferirTela(page, info, "c15-monitor-na-data");
  expect((await monitores()).data).toEqual([]);

  await page.getByRole("button", { name: "Criar monitor" }).click();
  await expect(page).toHaveURL(/\/app\/monitor\/[0-9a-f-]{36}$/);
  const salvos = (await monitores()).data ?? [];
  expect(salvos).toHaveLength(1);
  expect(salvos[0].kind).toBe("dates");
  expect(salvos[0].rule.ranges[0]).toMatchObject({ start: dia, end: dia });

  // Ontem, hoje e daqui a mais de um ano: o dia abre, sem a ação.
  for (const n of [-1, 0, 366]) {
    await page.goto(`/app/calendario?dia=${diaLocal(n)}`);
    await expect(painel).toBeVisible();
    await expect(acao).toHaveCount(0);
  }
});

// Apoio à repaginação (não é cenário de aceitação): o menu da A3.
test("Menu principal", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  await entrar(context, ana, baseURL!);
  const celular = info.project.name.startsWith("celular");
  const menu = page.getByRole("navigation", { name: "Principal" });

  await page.goto("/app");
  await expect(page.getByRole("heading", { level: 1, name: "Início" })).toBeVisible();
  await expect(menu.getByRole("link")).toHaveText(
    celular
      ? ["Início", "Preços", "Calendário", "Gastos", "Mais"]
      : ["Início", "Passagens", "Preços", "Calendário", "Gastos", "Créditos", "Mais"],
  );
  await expect(menu.getByRole("link", { name: "Início" })).toHaveAttribute("aria-current", "page");
  if (!celular) {
    await expect(page.getByRole("link", { name: "Nova passagem" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Importar do Gmail" })).toBeVisible();
  }
  await conferirTela(page, info, "menu-inicio");

  // Créditos tem lugar no menu do computador; no celular ele fica em "Mais".
  await page.goto("/app/creditos");
  await expect(menu.getByRole("link", { name: celular ? "Mais" : "Créditos" })).toHaveAttribute(
    "aria-current",
    "page",
  );
});

// Apoio à repaginação (não é cenário de aceitação): a lista de Passagens tem todas as
// viagens, não só as 10 últimas que o Início mostrava.
test("Lista de passagens", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  for (let i = 0; i < 12; i++)
    await semearVoo(ana, {
      localizador: `TESTEP${String(i).padStart(2, "0")}`,
      origem: i % 2 ? "CGH" : "SDU",
      destino: i % 2 ? "SDU" : "CGH",
      partidaUtc: emDias(-3 - i * 4, 9),
    });
  for (const [loc, dias] of [
    ["TESTEF1", 5],
    ["TESTEF2", 9],
  ] as const)
    await semearVoo(ana, {
      localizador: loc,
      origem: "SDU",
      destino: "CGH",
      partidaUtc: emDias(dias, 7),
    });
  await entrar(context, ana, baseURL!);

  await page.goto("/app/passagens");
  await expect(page.getByRole("heading", { level: 1, name: "Passagens" })).toBeVisible();
  const proximas = page.getByRole("region", { name: "Próximas" });
  const anteriores = page.getByRole("region", { name: /^Anteriores/ });
  await expect(proximas.getByRole("link")).toHaveCount(2);
  await expect(anteriores.getByRole("link")).toHaveCount(12);
  await expect(anteriores.getByRole("heading", { name: /12/ })).toBeVisible();
  await expect(proximas.getByText("SDU → CGH").first()).toBeVisible();
  await conferirTela(page, info, "lista-de-passagens");

  // Cada linha abre a passagem.
  await proximas.getByRole("link").first().click();
  await expect(page).toHaveURL(/\/app\/passagens\/[0-9a-f-]{36}$/);
});

// Apoio à repaginação (não é cenário de aceitação): o Início da A3 em três blocos.
test("Início", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  for (const [loc, de, para, dias] of [
    ["TESTEI1", "SDU", "CGH", 1],
    ["TESTEI2", "CGH", "SDU", 4],
    ["TESTEI3", "SDU", "CGH", 10],
    ["TESTEI4", "SDU", "CGH", 10],
    ["TESTEI5", "CGH", "SDU", 12],
  ] as const)
    await semearVoo(ana, {
      localizador: loc,
      origem: de,
      destino: para,
      partidaUtc: emDias(dias, 7),
    });
  await entrar(context, ana, baseURL!);

  await page.goto("/app");
  // Voo de amanhã na Gol: check-in aberto, um só botão cheio, amarelo.
  const proximo = page.getByRole("region", { name: "Próximo voo: SDU para CGH" });
  await expect(proximo.getByRole("link", { name: "Fazer check-in na Gol" })).toBeVisible();
  await expect(proximo.getByRole("button", { name: "Copiar o localizador TESTEI1" })).toBeVisible();
  await expect(proximo).toContainText("Amanhã");

  // A compra repetida e o conflito do mesmo dia viram uma linha só.
  const precisa = page.getByRole("region", { name: "Precisa de você" });
  await expect(precisa.getByRole("link")).toHaveCount(1);
  await expect(precisa.getByRole("link")).toContainText(/2 reservas em .* Conferir/);

  // Depois: as próximas 4 viagens e o caminho para todas.
  const depois = page.getByRole("region", { name: "Depois" });
  await expect(depois.getByRole("listitem")).toHaveCount(4);
  await expect(page.getByRole("link", { name: "Ver todas as viagens" })).toHaveAttribute(
    "href",
    "/app/passagens",
  );
  await expect(page.getByRole("link", { name: /Configuração: \d de 5 passos/ })).toBeVisible();
  await conferirTela(page, info, "inicio");

  // "Já fiz o check-in" troca o botão por "Check-in feito", com "Desfazer".
  await proximo.getByRole("button", { name: "Já fiz o check-in" }).click();
  await expect(proximo).toContainText("Check-in feito");
  await expect(proximo.getByRole("link", { name: /Fazer check-in/ })).toHaveCount(0);
  await proximo.getByRole("button", { name: "Desfazer" }).click();
  await expect(proximo.getByRole("link", { name: "Fazer check-in na Gol" })).toBeVisible();
});

// Segunda entrega (não é cenário de aceitação): a rotina de quem mora no Rio, semana a
// semana. Tabela 1: https://claude.ai/artifact/8JpEQ9XFrDbfo8ito1tdGT
test("Próximas semanas", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  const db = admin();
  // Daqui a quantos dias é o domingo que abre a semana depois da que vem.
  const hoje = new Date(emDias(0, 12)).getUTCDay();
  const domingo = 14 - hoje;
  const dia = (n: number) => emDias(domingo + n, 12).slice(0, 10);
  const curto = (n: number) => `${dia(n).slice(8, 10)}/${dia(n).slice(5, 7)}`;
  const monitor = async (origin: string, destination: string, dias: number[]) => {
    const r = await db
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
        next_check_at: "2099-01-01T00:00:00Z",
      })
      .select("id")
      .single();
    if (r.error) throw r.error;
    return r.data.id as string;
  };
  await monitor("SDU", "CGH", [0, 1]);
  const volta = await monitor("CGH", "SDU", [4, 5]);
  const checagem = await db
    .from("price_checks")
    .insert({
      monitor_id: volta,
      user_id: ana.id,
      provider: "travelpayouts",
      min_price_cents: 24000,
    })
    .select("id")
    .single();
  if (checagem.error) throw checagem.error;
  const precos = await db.from("price_observations").insert(
    [24000, 31000].map((price_cents, i) => ({
      monitor_id: volta,
      check_id: checagem.data.id,
      user_id: ana.id,
      flight_date: dia(4 + i),
      departs_local: `${dia(4 + i)}T20:10`,
      airline: "G3",
      price_cents,
      provider: "travelpayouts",
    })),
  );
  if (precos.error) throw precos.error;
  await semearVoo(ana, {
    localizador: "TESTES1",
    origem: "SDU",
    destino: "CGH",
    partidaUtc: emDias(domingo + 1, 7),
  });
  await semearVoo(ana, {
    localizador: "TESTES2",
    origem: "CGH",
    destino: "SSA",
    partidaUtc: emDias(domingo + 3, 12),
  });
  await entrar(context, ana, baseURL!);

  await page.goto("/app");
  const semanas = page.getByRole("region", { name: "Próximas semanas" });
  await expect(page.getByRole("region", { name: "Depois" })).toHaveCount(0);
  // A frase fica na frente; as semanas, atrás de um toque.
  await expect(semanas.getByRole("listitem")).toHaveCount(0);
  await semanas.getByText("Ver as próximas semanas").click();
  await expect(semanas.getByRole("listitem")).toHaveCount(4);
  const semana = semanas.getByRole("listitem").filter({ hasText: `${curto(0)} a ${curto(6)}` });
  await expect(semana.getByRole("link", { name: /^Ida/ })).toContainText(
    `seg ${curto(1)} às 07:00`,
  );
  await expect(semana.getByRole("link", { name: /^Ida/ })).toContainText("Comprada");
  const falta = semana.getByRole("link", { name: /^Volta/ });
  await expect(falta).toContainText(/Falta, .*qui .* às 20:10.*Menor preço: R\$\s240/);
  await expect(semana.getByRole("link", { name: /SSA/ })).toHaveCount(1);
  await conferirTela(page, info, "inicio-com-semanas");

  await falta.click();
  await expect(page).toHaveURL(new RegExp(`/app/monitor/${volta}$`));

  await page.goto("/app/semanas");
  await expect(page.getByRole("heading", { level: 1, name: "Próximas semanas" })).toBeVisible();
  await expect(page.getByRole("main").getByRole("listitem")).toHaveCount(8);
  await conferirTela(page, info, "proximas-semanas");
});

// Quem não tem monitor semanal vê o que fazer, em vez de uma lista vazia.
test("Próximas semanas sem monitor", async ({ page, context, baseURL }, info) => {
  await entrar(context, await pessoa("Ana"), baseURL!);
  await page.goto("/app/semanas");
  await expect(page.getByRole("link", { name: "Novo monitor" }).last()).toBeVisible();
  await conferirTela(page, info, "proximas-semanas-sem-monitor");
});

// Apoio à repaginação (não é cenário de aceitação): a passagem abre para olhar, e o
// formulário fica em "Editar".
test("Passagem para olhar", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  const id = await semearVoo(ana, {
    localizador: "TESTEV1",
    origem: "SDU",
    destino: "CGH",
    partidaUtc: emDias(1, 7),
  });
  await entrar(context, ana, baseURL!);

  await page.goto(`/app/passagens/${id}`);
  await expect(page.getByRole("heading", { level: 1, name: "Passagem" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Gol, só ida" })).toBeVisible();
  await expect(page.getByRole("region", { name: /^Ida, amanhã/ })).toContainText("SDU → CGH");
  await expect(page.getByRole("link", { name: "Fazer check-in na Gol" })).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await conferirTela(page, info, "passagem-para-olhar");

  await page.getByRole("link", { name: "Editar" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/passagens/${id}/editar$`));
  await expect(page.getByLabel("Localizador").filter({ visible: true })).toHaveValue("TESTEV1");
  await page.getByRole("button", { name: "Salvar alterações" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/passagens/${id}$`));
  await expect(page.getByRole("heading", { level: 1, name: "Passagem" })).toBeVisible();
});

// Apoio à repaginação (não é cenário de aceitação): "Nova passagem" mais curta.
test("Nova passagem mais curta", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  await entrar(context, ana, baseURL!);

  await page.goto("/app/passagens/nova");
  const principal = page.getByRole("main");
  await expect(principal.getByRole("link", { name: "Importar do Gmail" })).toHaveAttribute(
    "href",
    "/app/passagens/importar",
  );
  await expect(principal.getByRole("tab", { name: "Manual" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  // O que é menos usado na compra fica recolhido até a pessoa abrir.
  await expect(page.getByLabel("Onde comprou")).toBeHidden();
  await expect(page.getByLabel("Observações")).toBeHidden();
  await page.getByText("Mais sobre a compra").click();
  await expect(page.getByLabel("Onde comprou")).toBeVisible();
  await expect(page.getByLabel("Observações")).toBeVisible();
  await conferirTela(page, info, "nova-passagem");

  // O topo do Início não repete "Importar do Gmail": no celular ele fica dentro de "Nova
  // passagem". Com uma viagem marcada (sem o convite de conta nova, que tem o seu link) e
  // depois de a tela carregar, nada de "Importar do Gmail" na área principal.
  await semearVoo(ana, {
    localizador: "TESTEN1",
    origem: "SDU",
    destino: "CGH",
    partidaUtc: emDias(5, 7),
  });
  await page.goto("/app");
  await expect(page.getByRole("region", { name: "Próximo voo: SDU para CGH" })).toBeVisible();
  await expect(principal.getByRole("link", { name: "Importar do Gmail" })).toHaveCount(0);
});

test("C16 — Achar uma passagem", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  for (let i = 0; i < 12; i++)
    await semearVoo(ana, {
      localizador: `TESTEA${String(i).padStart(2, "0")}`,
      origem: i % 2 ? "CGH" : "SDU",
      destino: i % 2 ? "SDU" : "CGH",
      partidaUtc: emDias(-3 - i * 4, 9),
    });
  await semearVoo(ana, {
    localizador: "TESTEF9",
    origem: "SDU",
    destino: "CGH",
    partidaUtc: emDias(6, 7),
  });
  await semearVoo(ana, {
    localizador: "TESTES1",
    origem: "GIG",
    destino: "SSA",
    partidaUtc: emDias(20, 9),
  });
  await entrar(context, ana, baseURL!);
  const busca = page.getByRole("searchbox", {
    name: "Buscar por localizador, aeroporto ou companhia",
  });
  const proximas = page.getByRole("region", { name: "Próximas" });
  const anteriores = page.getByRole("region", { name: /^Anteriores/ });

  // Sem busca: todas as antigas, não só as 10 últimas.
  await page.goto("/app/passagens");
  await expect(anteriores.getByRole("link")).toHaveCount(12);

  // Pelo localizador.
  await busca.fill("testea03");
  await busca.press("Enter");
  await expect(page).toHaveURL(/\?q=testea03$/);
  await expect(anteriores.getByRole("link")).toHaveCount(1);
  await expect(proximas).toHaveCount(0);

  // Pelo aeroporto: código ou cidade.
  await page.goto("/app/passagens?q=SSA");
  await expect(page.getByRole("link", { name: /GIG → SSA/ })).toHaveCount(1);
  await expect(page.getByRole("link", { name: /SDU → CGH|CGH → SDU/ })).toHaveCount(0);
  await page.goto("/app/passagens?q=salvador");
  await expect(page.getByRole("link", { name: /GIG → SSA/ })).toHaveCount(1);

  // Pela companhia: as 14 são da Gol.
  await page.goto("/app/passagens?q=gol");
  await expect(page.getByRole("link", { name: /→/ }).filter({ hasText: "Gol" })).toHaveCount(14);
  await conferirTela(page, info, "c16-busca");

  // Nada combina: a tela diz isso e oferece limpar.
  await page.goto("/app/passagens?q=azul");
  await expect(page.getByText("Nada encontrado para “azul”.")).toBeVisible();
  await page.getByRole("link", { name: "Limpar busca" }).click();
  await expect(page).toHaveURL(/\/app\/passagens$/);
  await expect(anteriores.getByRole("link")).toHaveCount(12);
  await expect(proximas.getByRole("link")).toHaveCount(2);
});

/** Controles e campos do conteúdo menores que 44 px, ou campo com letra menor que 16 px. */
async function toquesPequenos(page: import("@playwright/test").Page) {
  return page.evaluate(() => {
    const sel = "main a, main button, main input:not([type=hidden]), main select, main summary";
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(sel))) {
      if (!el.offsetParent) continue;
      const caixa =
        el instanceof HTMLInputElement && el.type === "checkbox" ? el.closest("label") : el;
      const r = (caixa ?? el).getBoundingClientRect();
      const nome = (el.getAttribute("aria-label") || el.textContent || el.tagName).trim();
      if (r.height < 44 || r.width < 44)
        out.push(`${nome} ${Math.round(r.width)}×${Math.round(r.height)}`);
      if (
        el.matches("input:not([type=checkbox]), select") &&
        parseFloat(getComputedStyle(el).fontSize) < 16
      )
        out.push(`${nome}: letra menor que 16 px`);
    }
    return out;
  });
}

// M1 da auditoria de telas: o erro ao salvar diz qual campo, marca o campo e põe o foco nele.
test("Formulário de passagem: erro junto do campo", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  await entrar(context, ana, baseURL!);
  await page.goto("/app/passagens/nova");
  await page
    .getByRole("combobox", { name: "Companhia", exact: true })
    .selectOption({ label: "Azul" });
  const salvar = page.getByRole("button", { name: "Salvar passagem" });
  const de = page.getByLabel("De", { exact: true });
  const para = page.getByLabel("Para", { exact: true });

  await salvar.click();
  // Embaixo do campo, a mensagem diz qual é; no fim do formulário, a mensagem de sempre (C2).
  const motivo = "Use o código de 3 letras do aeroporto (ex.: SDU)";
  const erro = `Trecho 1, De: ${motivo}`;
  await expect(page.getByRole("alert").filter({ hasText: motivo })).toHaveText(motivo);
  await expect(page.getByText(erro, { exact: true })).toBeVisible();
  await expect(de).toBeFocused();
  await expect(de).toHaveAttribute("aria-invalid", "true");
  await expect(de).toHaveAccessibleDescription(erro);
  await expect(para).not.toHaveAttribute("aria-invalid", "true");
  await conferirTela(page, info, "erro-no-campo");

  // Outro erro, outro campo: a marca sai do primeiro e vai para o novo.
  await de.fill("SDU");
  await para.fill("SDU");
  await page.getByLabel("Partida (hora local)").fill(`${new Date().getFullYear() + 1}-03-10T08:00`);
  await salvar.click();
  await expect(page.getByText(/^Trecho 1, Para: Origem e destino/)).toBeVisible();
  await expect(para).toBeFocused();
  await expect(para).toHaveAttribute("aria-invalid", "true");
  await expect(de).not.toHaveAttribute("aria-invalid", "true");
});

// M2 da auditoria de telas: no Manual a companhia começa sem escolha e precisa ser escolhida.
test("Nova passagem: a companhia começa sem escolha", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  await entrar(context, ana, baseURL!);
  await page.goto("/app/passagens/nova");
  const companhia = page.getByRole("combobox", { name: "Companhia", exact: true });
  await expect(companhia).toHaveValue("");
  await expect(companhia.locator("option").first()).toHaveText("Escolha a companhia");
  await preencherTrecho(page, 0, {
    de: "SDU",
    para: "CGH",
    partida: localDaqui(15, "07:00"),
    chegada: localDaqui(15, "08:05"),
  });
  const salvar = page.getByRole("button", { name: "Salvar passagem" });
  await salvar.click();
  await expect(page.getByRole("alert").filter({ hasText: "Escolha a companhia." })).toHaveText(
    "Escolha a companhia.",
  );
  await expect(companhia).toBeFocused();
  await expect(companhia).toHaveAttribute("aria-invalid", "true");
  await expect(companhia).toHaveAccessibleDescription("Companhia: Escolha a companhia.");
  await conferirTela(page, info, "companhia-sem-escolha");
  const nada = await admin().from("bookings").select("id").eq("user_id", ana.id);
  expect(nada.data).toEqual([]);

  await companhia.selectOption({ label: "Gol" });
  await salvar.click();
  await expect(page).toHaveURL(/\/app\/passagens\/[0-9a-f-]{36}$/);
  const salvas = await admin()
    .from("bookings")
    .select("airline, flights(airline)")
    .eq("user_id", ana.id);
  expect(salvas.data).toEqual([{ airline: "G3", flights: [{ airline: "G3" }] }]);
});

// M3 da auditoria de telas: "Rio" em De pergunta o aeroporto em vez de virar "RIO".
test("Nova passagem: cidade no lugar do código", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  await entrar(context, ana, baseURL!);
  await page.goto("/app/passagens/nova");
  await page
    .getByRole("combobox", { name: "Companhia", exact: true })
    .selectOption({ label: "Azul" });
  const de = page.getByLabel("De", { exact: true });
  await de.fill("rio");
  await expect(de).toHaveValue("RIO");
  await expect(page.getByText("RIO não é código de aeroporto. Qual destes?")).toBeVisible();
  const opcoes = page.getByRole("group", { name: "RIO não é código de aeroporto. Qual destes?" });
  await expect(opcoes.getByRole("button")).toHaveText([/^SDU/, /^GIG/, /^RBR/]);
  // A pergunta substitui o aviso de aeroporto desconhecido: "RIO" não é aeroporto.
  await expect(page.getByText(/Não conheço o aeroporto RIO/)).toHaveCount(0);
  await page.getByLabel("Para", { exact: true }).fill("CGH");
  await page.getByLabel("Partida (hora local)").fill(localDaqui(25, "07:00"));
  await conferirTela(page, info, "cidade-no-campo");

  // Salvar sem escolher: recusado, com o campo marcado.
  const salvar = page.getByRole("button", { name: "Salvar passagem" });
  await salvar.click();
  const motivo = "RIO não é código de aeroporto. Toque no aeroporto certo, embaixo do campo.";
  await expect(page.getByRole("alert").filter({ hasText: motivo })).toHaveText(motivo);
  await expect(de).toBeFocused();
  await expect(de).toHaveAttribute("aria-invalid", "true");
  const nada = await admin().from("bookings").select("id").eq("user_id", ana.id);
  expect(nada.data).toEqual([]);

  // Um toque troca o texto pelo código.
  await opcoes.getByRole("button", { name: /^SDU/ }).click();
  await expect(de).toHaveValue("SDU");
  await expect(page.getByText("RIO não é código de aeroporto. Qual destes?")).toHaveCount(0);
  await salvar.click();
  await expect(page).toHaveURL(/\/app\/passagens\/[0-9a-f-]{36}$/);
  const voos = await admin().from("flights").select("origin, destination").eq("user_id", ana.id);
  expect(voos.data).toEqual([{ origin: "SDU", destination: "CGH" }]);
});

// Leves L3, L5 e L6 da auditoria de telas, na Nova passagem.
test("Nova passagem: chave, dica de ônibus e mais sobre a compra", async ({
  page,
  context,
  baseURL,
}, info) => {
  const ana = await pessoa("Ana");
  await entrar(context, ana, baseURL!);
  const celular = info.project.name.startsWith("celular");
  await page.goto("/app/passagens/nova");
  const principal = page.getByRole("main");
  const dica = principal.getByText(/^Ônibus: escolha/);

  // L6: no Manual fica só o link da lista de ônibus; a dica é das outras abas.
  await expect(principal.getByRole("tab", { name: "Manual" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(
    principal.getByRole("link", { name: "Colar uma lista de passagens de ônibus" }),
  ).toBeVisible();
  await expect(dica).toHaveCount(0);

  // L5: a explicação de "Mais sobre a compra" fica embaixo do título, que cabe numa linha.
  const titulo = principal.getByText("Mais sobre a compra", { exact: true });
  const explicacao = principal.getByText("Onde comprou, vendedor, etiqueta e observações");
  const t = (await titulo.boundingBox())!;
  const e = (await explicacao.boundingBox())!;
  expect(e.y).toBeGreaterThanOrEqual(t.y + t.height - 1);
  expect(t.height).toBeLessThan(30);
  await conferirTela(page, info, "nova-passagem-manual");

  // L3: sem a chave da Anthropic, o caminho para cadastrá-la é uma linha de 44 px.
  await principal.getByRole("tab", { name: "Print ou PDF" }).click();
  await expect(dica).toBeVisible();
  const chave = principal.getByRole("link", { name: "Cadastrar chave em Integrações" });
  await expect(chave).toHaveAttribute("href", "/app/integracoes");
  expect((await chave.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  if (celular) expect(await toquesPequenos(page)).toEqual([]);
  await conferirTela(page, info, "nova-passagem-sem-chave");
  await principal.getByRole("tab", { name: "Colar texto" }).click();
  await expect(dica).toBeVisible();
});

// Apoio à repaginação (não é cenário de aceitação): o formulário de monitor.
test("Formulário de monitor", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  await entrar(context, ana, baseURL!);
  await page.goto("/app/monitor/novo");
  const tipo = page.getByLabel("Tipo").filter({ visible: true });

  // Datas fixas: o dia da semana aparece embaixo da data.
  await tipo.selectOption("dates");
  const dia = new Date(Date.now() + 10 * 86_400_000 - 3 * 3_600_000).toISOString().slice(0, 10);
  const semana = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"][
    new Date(`${dia}T12:00:00Z`).getUTCDay()
  ];
  await page.getByLabel("De", { exact: true }).filter({ visible: true }).fill(dia);
  await expect(
    page.getByText(`${semana}, ${dia.slice(8, 10)}/${dia.slice(5, 7)}`).first(),
  ).toBeVisible();

  // Feriadão: um horário para cada dia, já com os da ponte aérea.
  await tipo.selectOption("holiday");
  await expect(page.getByRole("group", { name: "Véspera" })).toBeVisible();
  await expect(page.getByRole("group", { name: "1º dia" })).toBeVisible();
  await page.getByText("Mais opções").click();
  if (info.project.name.startsWith("celular")) expect(await toquesPequenos(page)).toEqual([]);
  await conferirTela(page, info, "monitor-formulario-feriadao");

  await page.getByRole("button", { name: "Criar monitor" }).click();
  await expect(page).toHaveURL(/\/app\/monitor\/[0-9a-f-]{36}$/);
  const salvos = await admin().from("price_monitors").select("kind, rule").eq("user_id", ana.id);
  expect(salvos.data).toEqual([
    {
      kind: "holiday",
      rule: {
        kind: "holiday",
        leg: "outbound",
        window: { from: "18:00", to: "23:59" },
        secondWindow: { from: "00:00", to: "13:00" },
      },
    },
  ]);
});

test("C17 — Monitorar todos os feriadões", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  await entrar(context, ana, baseURL!);
  const sugestao = page.getByRole("button", { name: /Feriadões sem monitor/ });
  const monitores = () =>
    admin().from("price_monitors").select("kind, origin, destination, rule").eq("user_id", ana.id);

  await page.goto("/app/monitor");
  await expect(sugestao).toBeVisible();
  await expect(sugestao).toContainText("Monitorar todos");
  await sugestao.click();
  await expect(page.getByRole("status")).toContainText("2 monitores criados");
  await expect(sugestao).toHaveCount(0);
  const criados = (await monitores()).data ?? [];
  expect(criados).toHaveLength(2);
  expect(criados.map((m) => [m.kind, m.origin, m.destination, m.rule.leg]).sort()).toEqual([
    ["holiday", "CGH", "SDU", "outbound"],
    ["holiday", "SDU", "CGH", "return"],
  ]);
  await expect(page.getByText("Feriadões: ida SP → RJ")).toBeVisible();
  await expect(page.getByText("Feriadões: volta RJ → SP")).toBeVisible();
  await conferirTela(page, info, "c17-feriadoes-criados");

  await page.getByRole("button", { name: "Desfazer" }).click();
  await expect(page).toHaveURL(/\/app\/monitor$/);
  await expect(sugestao).toBeVisible();
  expect((await monitores()).data).toEqual([]);
});

// Apoio à repaginação (não é cenário de aceitação): a lista de Preços.
test("Lista de Preços", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  const db = admin();
  const diaLocal = (n: number) =>
    new Date(Date.now() + n * 86_400_000 - 3 * 3_600_000).toISOString().slice(0, 10);
  const monitor = async (row: Record<string, unknown>) => {
    const r = await db
      .from("price_monitors")
      .insert({ user_id: ana.id, margin_cents: 5000, ...row })
      .select("id")
      .single();
    if (r.error) throw r.error;
    return r.data.id as string;
  };
  const semanal = {
    kind: "weekly",
    rule: { kind: "weekly", slots: [{ weekday: 1, from: "00:00", to: "08:00" }] },
  };
  const noAlvo = await monitor({
    ...semanal,
    name: "Ponte aérea RJ → SP",
    origin: "SDU",
    destination: "CGH",
    target_cents: 25000,
  });
  await monitor({
    ...semanal,
    name: "Ponte aérea SP → RJ",
    origin: "CGH",
    destination: "SDU",
    target_cents: 28000,
  });
  await monitor({
    ...semanal,
    name: "Pausado fictício",
    origin: "GIG",
    destination: "SSA",
    target_cents: 90000,
    active: false,
  });
  const checagem = await db
    .from("price_checks")
    .insert({
      user_id: ana.id,
      monitor_id: noAlvo,
      provider: "travelpayouts",
      target_dates: 8,
      min_price_cents: 23900,
    })
    .select("id")
    .single();
  if (checagem.error) throw checagem.error;
  const obs = await db.from("price_observations").insert({
    user_id: ana.id,
    monitor_id: noAlvo,
    check_id: checagem.data.id,
    provider: "travelpayouts",
    flight_date: diaLocal(6),
    departs_local: `${diaLocal(6)}T06:10:00`,
    airline: "G3",
    price_cents: 23900,
  });
  if (obs.error) throw obs.error;
  await entrar(context, ana, baseURL!);

  // Sem a chave da fonte, a sugestão diz onde colar e os monitores dizem que falta.
  await page.goto("/app/monitor");
  await expect(page.getByRole("link", { name: /Configurar/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Ponte aérea RJ → SP/ })).toContainText(
    "Falta a chave",
  );

  // Com a chave (fictícia, nunca lida aqui): cada monitor com a situação em palavras.
  const chave = await db.from("user_integrations").insert({
    user_id: ana.id,
    provider: "travelpayouts",
    encrypted_key: "ficticia",
    key_hint: "…test",
    status: "active",
  });
  if (chave.error) throw chave.error;
  await page.reload();
  await expect(page.getByRole("link", { name: /Configurar/ })).toHaveCount(0);
  const linhaNoAlvo = page.getByRole("link", { name: /Ponte aérea RJ → SP/ });
  await expect(linhaNoAlvo).toContainText(/No alvo de R\$\s*250/);
  await expect(linhaNoAlvo).toContainText(/R\$\s*239/);
  await expect(linhaNoAlvo).toContainText("às 06:10, Gol.");
  await expect(page.getByRole("link", { name: /Ponte aérea SP → RJ/ })).toContainText(
    "Sem checagem ainda",
  );
  await expect(page.getByRole("link", { name: /Pausado fictício/ })).toContainText("Pausado");
  if (info.project.name.startsWith("celular")) expect(await toquesPequenos(page)).toEqual([]);
  await conferirTela(page, info, "precos-lista");

  // Com os feriadões monitorados, o Calendário diz "Monitorando" e não oferece criar outro.
  await page.getByRole("button", { name: /Feriadões sem monitor/ }).click();
  await expect(page.getByRole("status")).toContainText("2 monitores criados");
  await page.goto("/app/calendario");
  const feriadoes = page.getByRole("region", { name: "Próximos feriadões" });
  await expect(feriadoes.getByRole("button", { name: "Monitorar este feriadão" })).toHaveCount(0);
});

// G2 da auditoria de telas: a checagem que falhou aparece em português, com o que fazer,
// na lista e dentro do monitor; o erro técnico continua gravado como estava.
test("Monitor que falhou: frase em português", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  const db = admin();
  const chave = await db.from("user_integrations").insert({
    user_id: ana.id,
    provider: "travelpayouts",
    encrypted_key: "chave-ficticia-de-teste",
    key_hint: "…FIC",
  });
  if (chave.error) throw chave.error;
  const monitor = async (name: string, last_error: string, last_checked_at?: string) => {
    const r = await db
      .from("price_monitors")
      .insert({
        user_id: ana.id,
        name,
        kind: "weekly",
        rule: { kind: "weekly", slots: [{ weekday: 1, from: "00:00", to: "08:00" }] },
        origin: "SDU",
        destination: "CGH",
        target_cents: 25000,
        margin_cents: 5000,
        last_error,
        last_checked_at,
      })
      .select("id")
      .single();
    if (r.error) throw r.error;
    return r.data.id as string;
  };
  const recusada = await monitor(
    "Chave recusada",
    "Travelpayouts HTTP 401: Unauthorized",
    "2026-12-03T14:16:00Z",
  );
  await monitor("Fonte fora do ar", "Falha na consulta: fetch failed");
  await entrar(context, ana, baseURL!);

  await page.goto("/app/monitor");
  const linhas = page.getByRole("region", { name: "Seus monitores" }).getByRole("listitem");
  await expect(linhas.filter({ hasText: "Chave recusada" })).toContainText(
    "A fonte de preços recusou a chave. Cadastre outra em Integrações.",
  );
  await expect(linhas.filter({ hasText: "Fonte fora do ar" })).toContainText(
    "A fonte de preços não respondeu. O app tenta de novo na próxima checagem.",
  );
  await expect(page.getByText(/HTTP 401|Unauthorized|fetch failed/)).toHaveCount(0);

  await page.goto(`/app/monitor/${recusada}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Chave recusada");
  await expect(page.getByRole("main")).toContainText(
    "A fonte de preços recusou a chave. Cadastre outra em Integrações.",
  );
  await expect(page.getByText(/HTTP 401|Unauthorized/)).toHaveCount(0);
  // M5: "Preços agora" diz quando falhou, sem "Ainda não houve checagem".
  await expect(page.getByRole("region", { name: "Preços agora" })).toContainText(
    "A última checagem, em qui 03/12 às 11:16, falhou. Nenhum preço novo.",
  );
  await expect(page.getByText("Ainda não houve checagem")).toHaveCount(0);
  await conferirTela(page, info, "monitor-falhou");

  // Só a tela muda: o banco guarda o erro técnico, para diagnóstico.
  const gravado = await db.from("price_monitors").select("last_error").eq("id", recusada).single();
  expect(gravado.data).toEqual({ last_error: "Travelpayouts HTTP 401: Unauthorized" });
});

// M4 da auditoria de telas: com os dois sentidos criados, o atalho não convida a duplicar.
test("Novo monitor: ponte aérea já criada", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  await entrar(context, ana, baseURL!);
  await page.goto("/app/monitor/novo");
  const criar = page.getByRole("button", { name: "Criar ponte aérea semanal" });
  await expect(criar).toBeVisible();

  const sentidos = [
    {
      name: "Ponte aérea RJ → SP",
      origin: "SDU",
      destination: "CGH",
      rule: {
        kind: "weekly",
        slots: [
          { weekday: 1, from: "00:00", to: "08:00" },
          { weekday: 0, from: "12:00", to: "23:59" },
        ],
      },
    },
    {
      name: "Ponte aérea SP → RJ",
      origin: "CGH",
      destination: "SDU",
      rule: {
        kind: "weekly",
        slots: [
          { weekday: 4, from: "18:00", to: "23:59" },
          { weekday: 5, from: "00:00", to: "13:00" },
        ],
      },
    },
  ];
  const gravados = await admin()
    .from("price_monitors")
    .insert(
      sentidos.map((m) => ({
        ...m,
        user_id: ana.id,
        kind: "weekly",
        target_cents: 25000,
        margin_cents: 5000,
      })),
    );
  if (gravados.error) throw gravados.error;

  await page.reload();
  // Espera a tela carregar (o atalho do piloto fica) antes de conferir que o botão sumiu.
  await expect(
    page.getByRole("link", { name: "Conferir quantas datas a fonte grátis cobre" }),
  ).toBeVisible();
  await expect(criar).toHaveCount(0);
  const jaTem = page.getByRole("link", {
    name: "Você já monitora a ponte aérea nos dois sentidos",
  });
  await expect(jaTem).toHaveAttribute("href", "/app/monitor");
  await conferirTela(page, info, "ponte-ja-criada");
});

// M6 da auditoria de telas: pelo teclado, o primeiro Tab oferece pular o menu.
test("Teclado: pular para o conteúdo", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  await entrar(context, ana, baseURL!);
  for (const [i, tela] of ["/app", "/app/passagens"].entries()) {
    await page.goto(tela);
    // Espera a tela terminar de carregar: com o conteúdo ainda em "Carregando…", não há
    // item com foco depois do pulo, e o Tab sai da página.
    await expect(page.getByRole("main").getByRole("link").first()).toBeVisible();
    await page.keyboard.press("Tab");
    const pular = page.getByRole("link", { name: "Pular para o conteúdo" });
    await expect(pular).toBeFocused();
    await expect(pular).toBeInViewport();
    if (i === 0) await conferirTela(page, info, "pular-conteudo");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    // O próximo item com foco é da tela, não do menu.
    const foco = page.locator(":focus");
    await expect(foco).toHaveCount(1);
    expect(await foco.evaluate((el) => Boolean(el.closest("nav")))).toBe(false);
    expect(await foco.evaluate((el) => Boolean(el.closest("#conteudo")))).toBe(true);
  }
});

// Apoio à repaginação (não é cenário de aceitação): a tela de um monitor.
test("Monitor por dentro", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  const db = admin();
  const dia = new Date(Date.now() + 6 * 86_400_000 - 3 * 3_600_000).toISOString().slice(0, 10);
  const monitor = await db
    .from("price_monitors")
    .insert({
      user_id: ana.id,
      name: "Ponte aérea RJ → SP",
      kind: "weekly",
      origin: "SDU",
      destination: "CGH",
      rule: { kind: "weekly", slots: [{ weekday: 1, from: "00:00", to: "08:00" }] },
      target_cents: 25000,
      margin_cents: 5000,
    })
    .select("id")
    .single();
  if (monitor.error) throw monitor.error;
  const id = monitor.data.id as string;
  for (const [horas, preco] of [
    [30, 26400],
    [2, 23900],
  ] as const) {
    const c = await db
      .from("price_checks")
      .insert({
        user_id: ana.id,
        monitor_id: id,
        provider: "travelpayouts",
        checked_at: new Date(Date.now() - horas * 3_600_000).toISOString(),
        target_dates: 8,
        dates_matched: 1,
        min_price_cents: preco,
      })
      .select("id")
      .single();
    if (c.error) throw c.error;
    const o = await db.from("price_observations").insert({
      user_id: ana.id,
      monitor_id: id,
      check_id: c.data.id,
      provider: "travelpayouts",
      flight_date: dia,
      departs_local: `${dia}T06:10:00`,
      airline: "G3",
      flight_number: "G3 1020",
      price_cents: preco,
      near_holiday: true,
      // O Travelpayouts devolve o link do Aviasales; a página abre o Google Flights.
      booking_url: "https://www.aviasales.com/search/SDU0911CGH1?t=teste",
    });
    if (o.error) throw o.error;
  }
  const chave = await db.from("user_integrations").insert({
    user_id: ana.id,
    provider: "travelpayouts",
    encrypted_key: "ficticia",
    key_hint: "…test",
    status: "active",
  });
  if (chave.error) throw chave.error;
  await entrar(context, ana, baseURL!);

  await page.goto(`/app/monitor/${id}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Ponte aérea RJ → SP");
  await expect(page.getByText(/No alvo/).first()).toBeVisible();
  await expect(page.getByText("avisa “perto do alvo” até")).toBeVisible();
  await expect(page.getByText(/1 de 8 datas com preço nos seus horários/)).toBeVisible();
  // Pedido do dono (03/12): mesmo com o preço vindo do Travelpayouts, os dois links
  // de compra da página abrem o Google Flights, com a rota e a data.
  const googleFlights = new RegExp(
    `^https://www\\.google\\.com/travel/flights\\?q=Voos\\+de\\+SDU\\+para\\+CGH\\+em\\+${dia}\\+`,
  );
  const comprar = page.getByRole("link", { name: /Ver onde comprar/ });
  await expect(comprar).toBeVisible();
  await expect(comprar).toHaveAttribute("href", googleFlights);
  const linha = page.getByRole("region", { name: "Preço por data" }).getByRole("link");
  await expect(linha).toHaveCount(1);
  await expect(linha).toHaveAttribute("href", googleFlights);
  await expect(linha).toContainText("às 06:10");
  await expect(linha).toContainText("Feriado perto: o preço tende a subir");
  for (const jargao of ["requisições", "provedor", "±"]) {
    await expect(page.getByText(jargao)).toHaveCount(0);
  }
  if (info.project.name.startsWith("celular")) expect(await toquesPequenos(page)).toEqual([]);
  await conferirTela(page, info, "monitor-por-dentro");
});

// Apoio à repaginação (não é cenário de aceitação): a tela Mais.
test("Tela Mais", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  await entrar(context, ana, baseURL!);
  await page.goto("/app/conta");
  const grupo = (nome: string) => page.getByRole("region", { name: nome });

  // Três grupos; Passagens na primeira linha; Gastos fica só no menu.
  await expect(grupo("Dia a dia").getByRole("link")).toHaveText([
    /Passagens/,
    /Créditos e reembolsos/,
    /Notificações/,
  ]);
  await expect(grupo("Ajustes").getByRole("link")).toHaveText([
    /Perfil e preferências/,
    /Integrações.*Gmail e chaves da Anthropic e da fonte de preços/,
    /Calendário no celular/,
  ]);
  await expect(
    grupo("Seus dados").getByRole("link", { name: /Exportar meus dados/ }),
  ).toBeVisible();
  await expect(grupo("Seus dados").getByRole("button", { name: "Sair" })).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: "Gastos" })).toHaveCount(0);

  // "Apagar conta" fica recolhido; aberto, pede APAGAR e não apaga com outra palavra.
  const campo = page.getByLabel("Digite APAGAR para confirmar");
  await expect(campo).toBeHidden();
  if (info.project.name.startsWith("celular")) expect(await toquesPequenos(page)).toEqual([]);
  await conferirTela(page, info, "mais");
  await page.locator("summary", { hasText: "Apagar conta" }).click();
  await expect(campo).toBeVisible();
  await campo.fill("sim");
  await page.getByRole("button", { name: "Apagar conta" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    "Digite APAGAR para confirmar.",
  );
  expect((await admin().auth.admin.getUserById(ana.id)).data.user).not.toBeNull();
  if (info.project.name.startsWith("celular")) expect(await toquesPequenos(page)).toEqual([]);
});

// Apoio (não é cenário de aceitação): o endereço do calendário no celular responde
// sem login. Com o link certo, o calendário; com outro, "não encontrado".
test("Endereço do calendário", async ({ request }) => {
  const ana = await pessoa("Ana");
  await semearVoo(ana, {
    localizador: "TESTECAL",
    origem: "SDU",
    destino: "CGH",
    partidaUtc: emDias(6, 9),
  });
  const token = randomBytes(32).toString("base64url");
  const linha = await admin()
    .from("calendar_feeds")
    .insert({ user_id: ana.id, token_hash: createHash("sha256").update(token).digest("hex") });
  if (linha.error) throw linha.error;

  const ok = await request.get(`/api/calendario/${token}.ics`, { maxRedirects: 0 });
  expect(ok.status()).toBe(200);
  expect(ok.headers()["content-type"]).toContain("text/calendar");
  expect(ok.headers()["cache-control"]).toContain("no-store");
  const corpo = await ok.text();
  expect(corpo).toContain("SUMMARY:SDU → CGH");
  expect(corpo).not.toContain("TESTECAL");

  const outro = randomBytes(32).toString("base64url");
  const nada = await request.get(`/api/calendario/${outro}.ics`, { maxRedirects: 0 });
  expect(nada.status()).toBe(404);
});

test("C18 — Calendário no celular", async ({ page, context, request, baseURL }, info) => {
  const ana = await pessoa("Ana");
  await semearVoo(ana, {
    localizador: "TESTE18",
    origem: "SDU",
    destino: "CGH",
    partidaUtc: emDias(6, 9),
  });
  const cancelada = await semearVoo(ana, {
    localizador: "TESTE18C",
    origem: "GIG",
    destino: "SSA",
    partidaUtc: emDias(9, 9),
  });
  const r = await admin().from("bookings").update({ status: "cancelled" }).eq("id", cancelada);
  if (r.error) throw r.error;
  await entrar(context, ana, baseURL!);
  const link = page.getByRole("textbox", { name: "Seu link" });

  await page.goto("/app/calendario");
  await page.getByRole("link", { name: /Ver os voos no calendário do celular/ }).click();
  await expect(page).toHaveURL(/\/app\/calendario\/celular$/);
  await page.getByRole("button", { name: "Gerar link" }).click();
  const primeiro = await link.inputValue();
  expect(primeiro).toMatch(/\/api\/calendario\/[A-Za-z0-9_-]{43}\.ics$/);

  // O calendário do celular lê o link: os voos ativos, sem os cancelados.
  const lido = await request.get(primeiro);
  expect(lido.status()).toBe(200);
  const ics = await lido.text();
  expect(ics).toContain("SUMMARY:SDU → CGH");
  expect(ics).not.toContain("GIG → SSA");
  if (info.project.name.startsWith("celular")) expect(await toquesPequenos(page)).toEqual([]);
  await conferirTela(page, info, "c18-calendario-no-celular");

  // Link novo: o antigo para de funcionar.
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Gerar novo link" }).click();
  await expect(link).not.toHaveValue(primeiro);
  const segundo = await link.inputValue();
  expect((await request.get(primeiro)).status()).toBe(404);
  expect((await request.get(segundo)).status()).toBe(200);
});

/** Dia de Brasília daqui a `dias` dias, "AAAA-MM-DD". */
const diaDaqui = (dias: number) =>
  new Date(Date.now() + dias * 86_400_000 - 3 * 3_600_000).toISOString().slice(0, 10);

// Apoio à repaginação (não é cenário de aceitação): Gastos e Créditos.
test("Gastos e Créditos", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  const db = admin();
  const celular = info.project.name.startsWith("celular");
  const passagem = await semearVoo(ana, {
    localizador: "TESTEGC1",
    origem: "SDU",
    destino: "CGH",
    partidaUtc: emDias(8, 7),
  });
  await semearVoo(ana, {
    localizador: "TESTEGC2",
    origem: "SDU",
    destino: "CGH",
    partidaUtc: emDias(15, 7),
  });
  const registros = await db.from("refunds_credits").insert([
    {
      user_id: ana.id,
      booking_id: passagem,
      kind: "refund",
      provider: "Gol",
      amount_cents: 20000,
      issued_on: diaDaqui(0),
    },
    {
      user_id: ana.id,
      kind: "credit",
      provider: "Azul",
      amount_cents: 50000,
      remaining_cents: 30000,
      issued_on: diaDaqui(-30),
      expires_on: diaDaqui(10),
    },
    {
      user_id: ana.id,
      kind: "credit",
      provider: "LATAM",
      amount_cents: 99900,
      issued_on: diaDaqui(-400),
      expires_on: diaDaqui(-5),
    },
  ]);
  if (registros.error) throw registros.error;
  await entrar(context, ana, baseURL!);

  // Gastos: o total do ano em destaque, os meses e as rotas em linhas, sem tabela.
  await page.goto("/app/gastos");
  const ano = diaDaqui(0).slice(0, 4);
  const doAno = page.getByRole("region", { name: `Em ${ano}` });
  await expect(doAno).toContainText("R$ 700,00");
  await expect(doAno).toContainText("Pago R$ 900,00, menos R$ 200,00 de reembolso.");
  await expect(page.getByRole("region", { name: "Por mês da compra" })).toContainText(`de ${ano}`);
  await expect(page.getByRole("region", { name: "Preço médio por trecho" })).toContainText(
    "SDU → CGH",
  );
  await expect(page.locator("main table")).toHaveCount(0);
  if (celular) expect(await toquesPequenos(page)).toEqual([]);
  await conferirTela(page, info, "gastos");

  // Créditos: caminho de volta, saldo para usar e cada registro com situação em palavra.
  await page.goto("/app/creditos");
  await expect(page.getByRole("link", { name: "Mais" }).first()).toBeVisible();
  const saldo = page.getByRole("region", { name: "Para usar" });
  await expect(saldo).toContainText("R$ 300,00");
  await expect(saldo).toContainText("O próximo vence em 10 dias: Azul, R$ 300,00.");
  const lista = page.getByRole("region", { name: "Registros" }).getByRole("listitem");
  await expect(lista).toHaveCount(3);
  await expect(lista.filter({ hasText: "Azul" })).toContainText("Vence em 10 dias");
  await expect(lista.filter({ hasText: "LATAM" })).toContainText("Vencido");
  await expect(lista.filter({ hasText: "Gol" })).toContainText("Recebido");
  await expect(
    lista.filter({ hasText: "Gol" }).getByRole("link", { name: "Ver passagem" }),
  ).toHaveAttribute("href", `/app/passagens/${passagem}`);
  if (celular) expect(await toquesPequenos(page)).toEqual([]);
  await conferirTela(page, info, "creditos");

  // Atualizar o saldo de um crédito, recolhido na linha.
  await lista
    .filter({ hasText: "Azul" })
    .locator("summary", { hasText: "Atualizar saldo" })
    .click();
  await page.getByRole("textbox", { name: "Saldo restante" }).fill("100,00");
  await page.getByRole("button", { name: "Salvar saldo" }).click();
  await expect(saldo).toContainText("R$ 100,00");

  // Registrar um crédito novo: o único botão cheio da tela.
  await page.getByRole("textbox", { name: "Valor (R$)" }).fill("150,00");
  await page.getByRole("textbox", { name: "Companhia ou agência" }).fill("Gol");
  await page.getByRole("button", { name: "Registrar" }).click();
  await expect(page.getByRole("status")).toHaveText("Registrado.");
  await expect(saldo).toContainText("R$ 250,00");

  // Dentro da passagem: os registros dela, com a mesma situação.
  await page.goto(`/app/passagens/${passagem}`);
  const daPassagem = page.getByRole("region", { name: "Reembolsos e créditos desta passagem" });
  await expect(daPassagem.getByRole("listitem")).toHaveCount(1);
  await expect(daPassagem).toContainText("Recebido");
  await expect(daPassagem.getByRole("link", { name: "Ver passagem" })).toHaveCount(0);
  if (celular) expect(await toquesPequenos(page)).toEqual([]);
});

// Apoio à repaginação (não é cenário de aceitação): Perfil, Notificações e Integrações.
test("Ajustes: Perfil, Notificações e Integrações", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  const db = admin();
  const celular = info.project.name.startsWith("celular");
  const avisos = await db.from("notification_log").insert([
    {
      user_id: ana.id,
      event_key: "teste-1",
      title: "Check-in aberto: SDU → CGH",
      channels: ["telegram", "push"],
      status: "sent",
      attempts: 1,
    },
    {
      user_id: ana.id,
      event_key: "teste-2",
      title: "Crédito vencendo: Azul",
      channels: [],
      status: "failed",
      attempts: 6,
    },
  ]);
  if (avisos.error) throw avisos.error;
  const chave = await db.from("user_integrations").insert({
    user_id: ana.id,
    provider: "travelpayouts",
    encrypted_key: "chave-ficticia-de-teste",
    key_hint: "…FIC",
  });
  if (chave.error) throw chave.error;
  await entrar(context, ana, baseURL!);
  const voltarParaMais = async () => {
    if (celular)
      await expect(page.getByRole("link", { name: "Mais", exact: true }).first()).toBeVisible();
  };

  // Perfil: caminho de volta, campos de 44 px e "Salvar" como único botão cheio.
  await page.goto("/app/perfil");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Perfil e preferências");
  await voltarParaMais();
  await page.getByRole("textbox", { name: "Nome" }).fill("Ana Fictícia");
  await page.getByRole("checkbox", { name: /Pontos facultativos/ }).check();
  if (celular) expect(await toquesPequenos(page)).toEqual([]);
  await conferirTela(page, info, "perfil");
  await page.getByRole("button", { name: "Salvar", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Perfil salvo.");
  const perfil = await db
    .from("profiles")
    .select("display_name, show_optional_holidays")
    .eq("id", ana.id)
    .single();
  expect(perfil.data).toEqual({ display_name: "Ana Fictícia", show_optional_holidays: true });

  // Notificações: os canais em linhas, com a situação; os últimos avisos com palavra.
  // O e-mail ligado antes, sem chave: "Salvar" não pode desligá-lo.
  const email = await db.from("profiles").update({ notify_email: true }).eq("id", ana.id);
  if (email.error) throw email.error;
  await page.goto("/app/notificacoes");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Notificações");
  await voltarParaMais();
  const canais = page.getByRole("region", { name: "Onde avisar" }).getByRole("listitem");
  await expect(canais).toHaveCount(3);
  await expect(canais.filter({ hasText: "Telegram" })).toContainText(
    "Não configurado nesta instalação",
  );
  await expect(canais.filter({ hasText: "E-mail" })).toContainText("Falta a chave de e-mail");
  const ultimos = page.getByRole("region", { name: "Últimos avisos" }).getByRole("listitem");
  await expect(ultimos.filter({ hasText: "Check-in aberto" })).toContainText(
    "Entregue pelo Telegram e no celular",
  );
  await expect(ultimos.filter({ hasText: "Crédito vencendo" })).toContainText(
    "Não entregue depois de 6 tentativas",
  );
  // Canal que não pode entregar (G3 da auditoria de telas): a caixa fica desmarcada e
  // travada, com o motivo; nesta instalação de teste não há bot, chave de push nem de e-mail.
  for (const nome of ["Telegram", "Notificação no celular", "E-mail"]) {
    const caixa = page.getByRole("checkbox", { name: nome });
    await expect(caixa).toBeDisabled();
    await expect(caixa).not.toBeChecked();
  }
  await expect(canais.filter({ hasText: "Notificação no celular" })).toContainText(
    "Não configurado nesta instalação",
  );
  await expect(
    page.getByRole("status").filter({ hasText: "Nenhum aviso vai chegar agora" }),
  ).toBeVisible();
  if (celular) expect(await toquesPequenos(page)).toEqual([]);
  await conferirTela(page, info, "notificacoes");
  // "Salvar" com as caixas travadas não apaga o que a pessoa escolheu antes.
  await page.getByRole("button", { name: "Salvar", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Preferências salvas" })).toBeVisible();
  const prefs = await db
    .from("profiles")
    .select("notify_telegram, notify_push, notify_email")
    .eq("id", ana.id)
    .single();
  expect(prefs.data).toEqual({ notify_telegram: true, notify_push: true, notify_email: true });

  // Integrações: Gmail no alto; cada chave numa linha, com a situação em palavra.
  await page.goto("/app/integracoes");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Integrações");
  await voltarParaMais();
  await expect(page.getByRole("region", { name: "Gmail" })).toContainText("Não conectado");
  const chaves = page.getByRole("region", { name: "Chaves" }).getByRole("listitem");
  // O SerpApi fica recolhido em "Outras fontes de preços (opcionais)" (dono, 02/12).
  // A Duffel saiu do app em 03/12 (PR 6 do plano de 02/12): eram 5 chaves, agora são 4.
  await expect(chaves).toHaveCount(3);
  await page.locator("summary", { hasText: "Outras fontes de preços (opcionais)" }).click();
  await expect(chaves).toHaveCount(4);
  await expect(chaves.filter({ hasText: "Duffel" })).toHaveCount(0);
  await expect(chaves.filter({ hasText: "Travelpayouts (Aviasales)" })).toContainText(
    "Ativa, termina em …FIC",
  );
  await expect(chaves.filter({ hasText: "Anthropic (Claude)" })).toContainText("Não cadastrada");
  // O campo da chave fica recolhido até a pessoa pedir.
  const anthropic = chaves.filter({ hasText: "Anthropic (Claude)" });
  await expect(anthropic.getByLabel("Chave: Anthropic (Claude)")).toBeHidden();
  await anthropic.locator("summary", { hasText: "Cadastrar chave" }).click();
  await expect(anthropic.getByLabel("Chave: Anthropic (Claude)")).toBeVisible();
  if (celular) expect(await toquesPequenos(page)).toEqual([]);
  await conferirTela(page, info, "integracoes");
});

// G3 da auditoria de telas: o canal que PODE entregar continua livre para desmarcar e salvar.
// O e-mail fica pronto com a chave da própria pessoa (Integrações), sem mexer na configuração
// geral da instalação de teste.
test("Notificações: desmarcar um canal pronto e salvar", async ({ page, context, baseURL }) => {
  const bia = await pessoa("Bia");
  const db = admin();
  const chave = await db.from("user_integrations").insert({
    user_id: bia.id,
    provider: "resend",
    encrypted_key: "chave-ficticia-de-teste",
    key_hint: "…FIC",
  });
  if (chave.error) throw chave.error;
  const pref = await db.from("profiles").update({ notify_email: true }).eq("id", bia.id);
  if (pref.error) throw pref.error;
  await entrar(context, bia, baseURL!);
  await page.goto("/app/notificacoes");
  const email = page.getByRole("checkbox", { name: "E-mail" });
  await expect(email).toBeEnabled();
  await expect(email).toBeChecked();
  await expect(
    page.getByRole("status").filter({ hasText: "Nenhum aviso vai chegar agora" }),
  ).toHaveCount(0);
  await email.uncheck();
  await page.getByRole("button", { name: "Salvar", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Preferências salvas" })).toBeVisible();
  const salvo = await db
    .from("profiles")
    .select("notify_telegram, notify_push, notify_email")
    .eq("id", bia.id)
    .single();
  // Só o e-mail mudou; os travados (sem bot e sem chave de push aqui) seguem como estavam.
  expect(salvo.data).toEqual({ notify_telegram: true, notify_push: true, notify_email: false });
  await expect(email).not.toBeChecked();
  await expect(
    page.getByRole("status").filter({ hasText: "Nenhum aviso vai chegar agora" }),
  ).toBeVisible();
  // E a volta: marcar de novo e salvar grava "ligado" (a caixa liberada vai no formulário).
  await email.check();
  await page.getByRole("button", { name: "Salvar", exact: true }).click();
  await expect(email).toBeChecked();
  await expect(
    page.getByRole("status").filter({ hasText: "Nenhum aviso vai chegar agora" }),
  ).toHaveCount(0);
  await expect
    .poll(
      async () => (await db.from("profiles").select("notify_email").eq("id", bia.id).single()).data,
    )
    .toEqual({ notify_email: true });
});

// Apoio à repaginação (não é cenário de aceitação): Importar do Gmail, Lista de ônibus e Conferir.
test("Entrada de dados: Importar, Lista de ônibus e Conferir", async ({
  page,
  context,
  baseURL,
}, info) => {
  const ana = await pessoa("Ana");
  const db = admin();
  const celular = info.project.name.startsWith("celular");
  // Voo 200 dias antes da compra (ano lido errado) e a mesma viagem comprada duas vezes.
  const antiga = await semearVoo(ana, {
    localizador: "TESTECF1",
    origem: "GIG",
    destino: "SSA",
    partidaUtc: emDias(-200, 10),
  });
  await semearVoo(ana, {
    localizador: "TESTECF2",
    origem: "SDU",
    destino: "CGH",
    partidaUtc: emDias(12, 7),
  });
  await semearVoo(ana, {
    localizador: "TESTECF3",
    origem: "SDU",
    destino: "CGH",
    partidaUtc: emDias(12, 9),
  });
  await entrar(context, ana, baseURL!);

  // Importar: sem Gmail conectado, o caminho para Integrações é o único botão cheio.
  await page.goto("/app/passagens/importar");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Importar do Gmail");
  await expect(page.getByRole("link", { name: "Início", exact: true }).first()).toBeVisible();
  await expect(page.getByRole("region", { name: "Conecte o Gmail primeiro" })).toContainText(
    "Não conectado",
  );
  await expect(page.getByRole("link", { name: "Ir para Integrações" })).toHaveAttribute(
    "href",
    "/app/integracoes",
  );
  if (celular) expect(await toquesPequenos(page)).toEqual([]);
  await conferirTela(page, info, "importar-sem-gmail");

  // Lista de ônibus: caminho de volta e campos de 44 px.
  await page.goto("/app/passagens/onibus");
  await expect(
    page.getByRole("link", { name: "Nova passagem", exact: true }).first(),
  ).toBeVisible();
  if (celular) expect(await toquesPequenos(page)).toEqual([]);
  await conferirTela(page, info, "lista-de-onibus");

  // Conferir: cada assunto com a sugestão; as viagens em linha de viagem.
  await page.goto("/app/conferir");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Conferir passagens");
  const ano = Number(emDias(-200, 10).slice(0, 4)) + 1;
  await expect(page.getByRole("button", { name: `Mudar o voo para ${ano}` })).toBeVisible();
  await expect(page.getByRole("link", { name: /GIG → SSA/ })).toHaveAttribute(
    "href",
    `/app/passagens/${antiga}`,
  );
  await expect(page.getByText("A mesma viagem aparece 2 vezes")).toBeVisible();
  await expect(page.getByRole("link", { name: /SDU → CGH/ })).toHaveCount(2);
  if (celular) expect(await toquesPequenos(page)).toEqual([]);
  await conferirTela(page, info, "conferir");
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Apagar a cópia 2" }).click();
  await expect(page.getByText("A mesma viagem aparece 2 vezes")).toHaveCount(0);
  await expect
    .poll(async () => (await db.from("bookings").select("id").eq("user_id", ana.id)).data?.length)
    .toBe(2);
});

// Apoio à repaginação (não é cenário de aceitação): páginas soltas.
test("Páginas soltas: inicial, entrada, privacidade, não encontrada e sem conexão", async ({
  page,
  context,
  baseURL,
}, info) => {
  const celular = info.project.name.startsWith("celular");
  const conferir = async (nome: string) => {
    if (celular) expect(await toquesPequenos(page)).toEqual([]);
    await conferirTela(page, info, nome);
  };

  // Página inicial: o nome do app, o exemplo da hora em destaque e "Entrar com Google".
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Minhas Passagens");
  await expect(page.getByRole("link", { name: "Entrar com Google" })).toHaveAttribute(
    "href",
    "/login",
  );
  await expect(page.getByRole("figure", { name: /Exemplo/ })).toContainText("SDU → CGH");
  await expect(page.getByRole("link", { name: "Política de Privacidade" })).toBeVisible();
  await conferir("pagina-inicial");

  // Entrada: um botão só e o caminho de volta.
  await page.goto("/login");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Entrar");
  await expect(page.getByRole("link", { name: "Página inicial" })).toHaveAttribute("href", "/");
  await conferir("entrada");
  await page.goto("/login?erro=access_denied");
  const aviso = page.getByRole("main").getByRole("alert");
  await expect(aviso).toContainText("Não foi possível entrar");
  // B14: o erro do Google aparece em português, não como "access_denied".
  await expect(aviso).toContainText("Você cancelou a entrada ou não deu permissão no Google");
  await expect(aviso).not.toContainText("access_denied");
  await conferir("entrada-com-erro");
  // O mesmo erro pela volta do login (com a descrição vazia) e pelo trecho depois do "#".
  await page.goto("/auth/callback?error=access_denied&error_description=");
  await expect(page).toHaveURL(/\/login\?erro=access_denied$/);
  await expect(aviso).toContainText("Você cancelou a entrada");
  await page.goto("/login#error=access_denied");
  await expect(aviso).toContainText("Não foi possível entrar: Você cancelou a entrada");
  await expect(aviso).not.toContainText("access_denied");

  // Privacidade.
  await page.goto("/privacidade");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Política de Privacidade");
  await expect(page.getByRole("link", { name: "Página inicial" }).first()).toHaveAttribute(
    "href",
    "/",
  );
  await conferir("privacidade");

  // Não encontrada, fora do app.
  const resposta = await page.goto("/esta-pagina-nao-existe");
  expect(resposta?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Esta página não existe");
  await expect(page.getByRole("link", { name: "Ir para o Início" })).toHaveAttribute(
    "href",
    "/app",
  );
  await conferir("nao-encontrada");

  // Dentro do app: não encontrada e a página sem conexão, com a hora em destaque.
  const ana = await pessoa("Ana");
  await semearVoo(ana, {
    localizador: "TESTEPS1",
    origem: "SDU",
    destino: "CGH",
    partidaUtc: emDias(3, 10),
  });
  await semearVoo(ana, {
    localizador: "TESTEPS2",
    origem: "CGH",
    destino: "SDU",
    partidaUtc: emDias(4, 19),
  });
  await entrar(context, ana, baseURL!);
  await page.goto("/app/passagens/00000000-0000-4000-8000-000000000000");
  await expect(page.getByText(/pode ter sido apagado/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Ir para o Início" })).toHaveAttribute(
    "href",
    "/app",
  );
  await conferir("nao-encontrada-no-app");

  await page.goto("/app");
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).length)).toBeGreaterThan(0);
  await page.goto("/offline");
  await expect(page.getByRole("status")).toContainText("Sem conexão");
  const proximo = page.getByRole("region", { name: "Próximo voo" });
  await expect(proximo.locator(".hora")).toHaveText("10:00");
  await expect(proximo).toContainText("SDU → CGH");
  await expect(proximo).toContainText("TESTEPS1");
  await expect(page.getByRole("list", { name: "Depois" })).toContainText("19:00");
  await conferir("sem-conexao");
});

// Apoio (não é cenário de aceitação): desconectar o Gmail pergunta antes (dono, 02/12).
test("Desconectar o Gmail pergunta antes", async ({ page, context, baseURL }) => {
  const ana = await pessoa("Ana");
  const db = admin();
  const gmail = await db
    .from("mail_accounts")
    .insert({ user_id: ana.id, provider: "gmail", status: "active" });
  if (gmail.error) throw gmail.error;
  await entrar(context, ana, baseURL!);
  await page.goto("/app/integracoes");
  let pergunta = "";
  page.once("dialog", (d) => {
    pergunta = d.message();
    void d.dismiss();
  });
  await page
    .getByRole("region", { name: "Gmail" })
    .getByRole("button", { name: /Desconectar/ })
    .click();
  expect(pergunta).toContain("Desconectar o Gmail");
  const contas = await db.from("mail_accounts").select("user_id").eq("user_id", ana.id);
  expect(contas.data).toHaveLength(1);
});

// Apoio à repaginação (não é cenário de aceitação): gráfico de preço e piloto do monitor.
test("Gráfico de preço e piloto do monitor", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  const db = admin();
  const celular = info.project.name.startsWith("celular");
  const dia = new Date(Date.now() + 6 * 86_400_000 - 3 * 3_600_000).toISOString().slice(0, 10);
  const monitor = await db
    .from("price_monitors")
    .insert({
      user_id: ana.id,
      name: "Ponte aérea RJ → SP",
      kind: "weekly",
      origin: "SDU",
      destination: "CGH",
      rule: { kind: "weekly", slots: [{ weekday: 1, from: "00:00", to: "08:00" }] },
      target_cents: 25000,
    })
    .select("id")
    .single();
  if (monitor.error) throw monitor.error;
  const id = monitor.data.id as string;
  for (const [horas, preco, feriado] of [
    [50, 31000, false],
    [30, 26400, true],
    [2, 23900, false],
  ] as const) {
    const c = await db
      .from("price_checks")
      .insert({
        user_id: ana.id,
        monitor_id: id,
        provider: "travelpayouts",
        checked_at: new Date(Date.now() - horas * 3_600_000).toISOString(),
        target_dates: 8,
        dates_matched: 1,
        min_price_cents: preco,
        min_near_holiday: feriado,
      })
      .select("id")
      .single();
    if (c.error) throw c.error;
    const o = await db.from("price_observations").insert({
      user_id: ana.id,
      monitor_id: id,
      check_id: c.data.id,
      provider: "travelpayouts",
      flight_date: dia,
      departs_local: `${dia}T06:10:00`,
      airline: "G3",
      flight_number: "G3 1020",
      price_cents: preco,
      near_holiday: feriado,
    });
    if (o.error) throw o.error;
  }
  await entrar(context, ana, baseURL!);

  // Gráfico: a faixa do alvo, o ponto perto de feriado com forma própria e a legenda em palavras.
  await page.goto(`/app/monitor/${id}`);
  const historico = page.getByRole("region", { name: "Menor preço a cada checagem" });
  await expect(
    historico.getByRole("img", { name: /Menor preço por checagem, de R\$ 310,00 a R\$ 239,00/ }),
  ).toBeVisible();
  await expect(historico).toContainText("alvo R$ 250");
  await expect(historico).toContainText("Menor preço perto de feriado");
  await historico.scrollIntoViewIfNeeded();
  await conferirTela(page, info, "grafico-de-preco");

  // Piloto: caminho de volta, campo de 44 px e o botão cheio.
  await page.goto("/app/monitor/piloto");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Piloto de preços");
  await expect(page.getByRole("link", { name: "Preços", exact: true }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Rodar piloto" })).toBeVisible();
  if (celular) expect(await toquesPequenos(page)).toEqual([]);
  await conferirTela(page, info, "piloto-do-monitor");
});

// Apoio (não é cenário de aceitação): o Início mostra até 3 avisos; o resto em /app/avisos.
// Decisão do dono em 02/12, depois de ver o Início tomado por avisos.
test("Início com até 3 avisos e a tela com todos", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  const db = admin();
  const celular = info.project.name.startsWith("celular");
  const perfil = await db.from("profiles").update({ home_city: "Rio de Janeiro" }).eq("id", ana.id);
  if (perfil.error) throw perfil.error;
  const voos: [string, string, string, number, number][] = [
    ["TESTEAV1", "SDU", "CGH", 1, 7],
    ["TESTEAV2", "SDU", "CGH", 1, 9],
    ["TESTEAV3", "SDU", "POA", 9, 8],
    ["TESTEAV4", "GIG", "SSA", 20, 10],
    ["TESTEAV5", "CGH", "SDU", 2, 19],
    ["TESTEAV6", "SDU", "CGH", 30, 7],
  ];
  for (const [localizador, origem, destino, dias, hora] of voos)
    await semearVoo(ana, { localizador, origem, destino, partidaUtc: emDias(dias, hora) });
  await entrar(context, ana, baseURL!);

  await page.goto("/app");
  const precisa = page.getByRole("region", { name: "Precisa de você" });
  await expect(precisa.getByRole("listitem")).toHaveCount(3);
  await expect(precisa.getByText("Cheguei por outro meio")).toHaveCount(0);
  await expect(precisa.getByText("Volto por outro meio")).toHaveCount(0);
  const verTodos = precisa.getByRole("link", { name: /^Ver os outros \d+ avisos$/ });
  await expect(verTodos).toHaveAttribute("href", "/app/avisos");
  const resto = Number((await verTodos.innerText()).match(/\d+/)![0]);
  if (celular) expect(await toquesPequenos(page)).toEqual([]);
  await conferirTela(page, info, "inicio-com-tres-avisos");

  // A tela com todos: caminho de volta, a lista inteira e o segundo caminho de cada aviso.
  await verTodos.click();
  await expect(page).toHaveURL(/\/app\/avisos$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Precisa de você");
  await expect(page.getByRole("link", { name: "Início", exact: true }).first()).toBeVisible();
  const todos = page.getByRole("main").getByRole("listitem");
  // Mais um: o check-in do próximo voo, que o Início não repete (já está no alto).
  await expect(todos).toHaveCount(3 + resto + 1);
  // Os dois voos de amanhã têm check-in aberto: aqui aparecem os dois.
  await expect(todos.filter({ hasText: "Check-in aberto: SDU → CGH" })).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Cheguei por outro meio" }).first()).toBeVisible();
  if (celular) expect(await toquesPequenos(page)).toEqual([]);
  await conferirTela(page, info, "todos-os-avisos");
});

// Apoio (não é cenário de aceitação): quarta entrega, tabela aprovada em 23/12/2026.
test("Precisa de você: duas idas na semana e voo mudado por e-mail", async ({
  page,
  context,
  baseURL,
}, info) => {
  const ana = await pessoa("Ana");
  const db = admin();
  // O domingo de daqui a duas ou três semanas, a segunda e a quinta seguintes.
  const hoje = new Date(Date.now() - 3 * 3_600_000).getUTCDay();
  const domingo = 21 - hoje;
  await semearVoo(ana, {
    localizador: "TESTRP",
    origem: "SDU",
    destino: "CGH",
    partidaUtc: emDias(domingo, 20),
  });
  await semearVoo(ana, {
    localizador: "TESTRQ",
    origem: "SDU",
    destino: "CGH",
    partidaUtc: emDias(domingo + 1, 7),
  });
  await semearVoo(ana, {
    localizador: "TESTRV",
    origem: "CGH",
    destino: "SDU",
    partidaUtc: emDias(domingo + 4, 19),
  });
  const quinta = emDias(domingo + 4, 19).slice(0, 10);
  const mensagem = await db
    .from("mail_messages")
    .insert({ user_id: ana.id, provider_message_id: `e2e-${ana.id}`, status: "extracted" })
    .select("id")
    .single();
  if (mensagem.error) throw mensagem.error;
  const trecho = { airline: "G3", flight_number: "", arrival_local: "", passenger: "" };
  for (const r of [
    await db.from("profiles").update({ home_city: "Rio de Janeiro" }).eq("id", ana.id),
    await db.from("price_monitors").insert({
      user_id: ana.id,
      kind: "weekly",
      origin: "SDU",
      destination: "CGH",
      rule: {
        kind: "weekly",
        slots: [0, 1].map((weekday) => ({ weekday, from: "00:00", to: "23:59" })),
      },
      target_cents: 25000,
      active: true,
    }),
    await db.from("import_candidates").insert({
      user_id: ana.id,
      message_id: mensagem.data.id,
      received_at: new Date(Date.now() + 60_000).toISOString(),
      draft: {
        locator: "TESTRV",
        airline: "G3",
        seller: "",
        channel: "airline",
        amount: "",
        miles: "",
        taxes: "",
        purchased_on: "",
        tag: "personal",
        status: "active",
        source: "email",
        notes: "",
        legs: [
          { ...trecho, origin: "CGH", destination: "SDU", departure_local: `${quinta}T20:30` },
        ],
      },
    }),
  ])
    if (r.error) throw r.error;
  await entrar(context, ana, baseURL!);

  await page.goto("/app");
  const precisa = page.getByRole("region", { name: "Precisa de você" });
  // A frase conta o primeiro problema; a lista fica com o outro, sem repetir.
  const frase = page.locator("section[aria-labelledby=tudo-certo]");
  await expect(frase.getByRole("heading")).toHaveText(/^Confira o voo de /);
  await expect(frase).toContainText(/Duas idas na mesma semana: dom .* e seg .*Cancele a que/);
  await expect(precisa.getByRole("listitem")).toHaveCount(1);
  const mudou = precisa.getByRole("link", { name: /Seu voo mudou: CGH → SDU/ });
  await expect(mudou).toContainText(/Antes: qui .* às 19:00\. Depois: qui .* às 20:30\./);
  await expect(mudou).toHaveAttribute("href", "/app/passagens/importar");
  // Mudou mais de 30 minutos: o pedido pronto fica embaixo (linha 15 da "Compra protegida").
  await expect(precisa.getByRole("link", { name: "Ver pedido pronto" })).toHaveAttribute(
    "href",
    /\/ajuda\?.*caso=mudou/,
  );
  await expect(precisa).not.toContainText("Falta trecho");
  await conferirTela(page, info, "inicio-voo-mudou-e-duas-idas");

  // Quem voltou por outro meio entre as duas responde em "todos os avisos".
  await page.goto("/app/avisos");
  await conferirTela(page, info, "avisos-voo-mudou-e-duas-idas");
  await page.getByRole("button", { name: "Voltei por outro meio" }).click();
  await expect(page.getByText("Duas idas na mesma semana")).toHaveCount(0);
  await expect(page.getByText("Falta trecho")).toHaveCount(0);
});

// Apoio (não é cenário de aceitação): quinta entrega, "passagens sempre certas".
test("Passagens sempre certas: mudança sem código, dois bilhetes, já passaram e voucher", async ({
  page,
  context,
  baseURL,
}, info) => {
  const ana = await pessoa("Ana");
  const db = admin();
  const celular = info.project.name.startsWith("celular");
  const conta = await db
    .from("mail_accounts")
    .insert({ user_id: ana.id, provider: "gmail", status: "active" });
  if (conta.error) throw conta.error;
  // No app, sem código, como fica a compra feita em agência.
  for (const [origem, destino, partidaUtc] of [
    ["SDU", "CGH", emDias(20, 6)],
    ["CGH", "SDU", emDias(24, 20)],
  ]) {
    const id = await semearVoo(ana, { localizador: "", origem, destino, partidaUtc });
    const r = await db
      .from("bookings")
      .update({ locator: null, airline: "AD", seller: "Decolar", channel: "agency" })
      .eq("id", id);
    if (r.error) throw r.error;
  }
  let n = 0;
  const chega = async (classe: string, draft: object, recebido = emDias(0, 9)) => {
    const m = await db
      .from("mail_messages")
      .insert({
        user_id: ana.id,
        provider_message_id: `certas-${ana.id.slice(0, 8)}-${++n}`,
        status: "extracted",
        class: classe,
      })
      .select("id")
      .single();
    if (m.error) throw m.error;
    const c = await db
      .from("import_candidates")
      .insert({ user_id: ana.id, message_id: m.data.id, received_at: recebido, draft });
    if (c.error) throw c.error;
  };
  const passagem = (
    [origin, destination, dias, hora]: [string, string, number, string],
    campos: object = {},
  ) => ({
    locator: "",
    airline: "AD",
    seller: "",
    channel: "airline",
    amount: "",
    currency: "BRL",
    miles: "",
    taxes: "",
    purchased_on: "",
    tag: "personal",
    status: "active",
    source: "email",
    notes: "",
    ...campos,
    legs: [
      {
        airline: "AD",
        flight_number: "",
        origin,
        destination,
        departure_local: `${emDias(dias, 9).slice(0, 10)}T${hora}`,
        arrival_local: "",
        passenger: "",
      },
    ],
  });
  const conferir = "Conferir: número do voo não aparece no texto.";
  await chega(
    "change",
    passagem(["SDU", "CGH", 20, "12:55"], { locator: "TESTE1", notes: conferir }),
  );
  await chega(
    "confirmation",
    passagem(["CGH", "SDU", 24, "20:00"], {
      locator: "TESTE2",
      seller: "Trip.com",
      channel: "agency",
      amount: "256,17",
    }),
  );
  for (const dias of [-30, -60])
    await chega("confirmation", passagem(["SDU", "CGH", dias, "07:00"]), emDias(dias - 5, 9));
  await chega("credit", {
    voucher: {
      companhia: "Azul",
      numero: "100000000000000001",
      valorCents: 20000,
      emitidoEm: diaDaqui(-10),
      validade: diaDaqui(80),
      reserva: "TESTE1",
    },
  });
  const semLeitura = await admin()
    .from("mail_messages")
    .insert({
      user_id: ana.id,
      provider_message_id: "certas-sem-leitura",
      sender_domain: "agencia.example.com",
      received_at: emDias(-3, 9),
      status: "error",
    });
  expect(semLeitura.error).toBeNull();
  await entrar(context, ana, baseURL!);

  // Todos os avisos, na tela que mostra a lista inteira.
  await page.goto("/app/avisos");
  const main = page.getByRole("main");
  await expect(main).toContainText(/Seu voo mudou\? SDU → CGH.*às 06:00\. Depois: .* às 12:55\./);
  await expect(main).toContainText(
    /Dois bilhetes pagos para o mesmo voo\? CGH → SDU.*Decolar \(R\$\s450,00\) e Trip\.com \(R\$\s256,17\)/,
  );
  await expect(main).toContainText(/Voucher Azul de R\$\s200,00, vale até .*: guarde em Créditos/);
  await conferirTela(page, info, "avisos-sempre-certas");

  // Importar: as que já passaram ficam recolhidas, desmarcadas, e saem sem levar as outras.
  await page.goto("/app/passagens/importar");
  const passaram = page.locator("details", { hasText: "Já passaram (2)" });
  await expect(passaram.getByRole("checkbox")).toHaveCount(0); // recolhido
  await expect(page.getByRole("checkbox")).toHaveCount(2);
  await expect(page.getByText(/antes .* às 06:00; depois .* às 12:55/)).toBeVisible();
  await expect(page.getByText("O código da passagem passa de nenhum para TESTE1.")).toBeVisible();
  // O que a leitura marcou para conferir aparece antes de importar.
  await expect(page.getByText(conferir)).toBeVisible();
  await passaram.locator("summary").click();
  await expect(passaram.getByRole("checkbox")).toHaveCount(2);
  for (const caixa of await passaram.getByRole("checkbox").all())
    await expect(caixa).not.toBeChecked();
  if (celular) expect(await toquesPequenos(page)).toEqual([]);
  await conferirTela(page, info, "importar-ja-passaram");
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Limpar as que já passaram" }).click();
  await expect(page.getByText(/Já passaram/)).toHaveCount(0);
  await expect(page.getByRole("checkbox")).toHaveCount(2);

  // E-mail que o app não conseguiu ler: aparece, com o caminho para conferir, e sai da lista.
  const naoLidos = page.getByRole("region", { name: "1 e-mail que o app não conseguiu ler" });
  await expect(naoLidos).toContainText("agencia.example.com");
  await expect(naoLidos.getByRole("link", { name: /Abrir no Gmail/ })).toBeVisible();
  await naoLidos.getByRole("button", { name: "Já conferi" }).click();
  await expect(naoLidos).toHaveCount(0);

  // Confirmar a mudança: o voo passa para 12:55 e o aviso some.
  await page.getByRole("checkbox", { name: /SDU → CGH/ }).check();
  await page.getByRole("button", { name: "Importar marcadas" }).click();
  await expect(page.getByRole("status")).toContainText("1 remarcação");
  await page.goto("/app/avisos");
  await expect(main).toContainText("Dois bilhetes pagos");
  await expect(main).not.toContainText("Seu voo mudou");

  // Créditos: o voucher só entra no saldo depois de confirmado.
  await page.goto("/app/creditos");
  const vouchers = page.getByRole("region", { name: "Vouchers no seu e-mail" });
  await expect(vouchers).toContainText("Vale até");
  await expect(page.getByRole("region", { name: "Para usar" })).toContainText("Nenhum crédito");
  if (celular) expect(await toquesPequenos(page)).toEqual([]);
  await conferirTela(page, info, "creditos-com-voucher");
  await vouchers.getByRole("button", { name: "Guardar em Créditos" }).click();
  await expect(vouchers).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Para usar" })).toContainText("R$ 200,00");
});

// Apoio (não é cenário de aceitação): o aviso de "salvo" depois de salvar.
test("Aviso de salvo: passagem e monitor", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  const id = await semearVoo(ana, {
    localizador: "TESTESV1",
    origem: "SDU",
    destino: "CGH",
    partidaUtc: emDias(8, 7),
  });
  const monitor = await admin()
    .from("price_monitors")
    .insert({
      user_id: ana.id,
      name: "Monitor fictício",
      kind: "weekly",
      origin: "SDU",
      destination: "CGH",
      rule: { kind: "weekly", slots: [{ weekday: 1, from: "00:00", to: "08:00" }] },
      target_cents: 25000,
    })
    .select("id")
    .single();
  if (monitor.error) throw monitor.error;
  await entrar(context, ana, baseURL!);
  // A tela da passagem tem outro "status" (o do botão de copiar): o aviso vai pelo texto.
  const aviso = (texto: string) =>
    page.getByRole("main").getByRole("status").filter({ hasText: texto });

  // Passagem: volta para a passagem com uma linha discreta; o endereço fica limpo.
  await page.goto(`/app/passagens/${id}/editar`);
  await page.getByRole("button", { name: "Salvar alterações" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/passagens/${id}$`));
  await expect(aviso("Passagem salva.")).toHaveText("Passagem salva.");
  await conferirTela(page, info, "aviso-passagem-salva");
  await page.reload();
  await expect(page.getByText("Passagem salva.")).toHaveCount(0);

  // Monitor: o mesmo, na tela do monitor.
  await page.goto(`/app/monitor/${monitor.data.id}/editar`);
  await page.getByRole("button", { name: "Salvar", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/app/monitor/${monitor.data.id}$`));
  await expect(aviso("Monitor salvo.")).toHaveText("Monitor salvo.");
  await conferirTela(page, info, "aviso-monitor-salvo");
});

// Apoio (não é cenário de aceitação): a grade do Calendário pelo teclado.
test("Calendário pelo teclado", async ({ page, context, baseURL }, info) => {
  test.skip(info.project.name.startsWith("celular"), "teclado é do computador");
  const ana = await pessoa("Ana");
  await entrar(context, ana, baseURL!);
  await page.goto("/app/calendario?ano=2027&mes=3");
  const grade = page.getByRole("table", { name: "Março de 2027" });
  // Um dia só na ordem do Tab: sem dia aberto e fora do mês de hoje, o dia 1.
  await expect(grade.locator('a[tabindex="0"]')).toHaveCount(1);
  await expect(grade.locator('a[tabindex="0"]')).toHaveAccessibleName(/^1 de março/);
  await grade.locator('a[tabindex="0"]').focus();

  const focado = () => page.evaluate(() => document.activeElement?.getAttribute("href"));
  await page.keyboard.press("ArrowRight");
  expect(await focado()).toBe("/app/calendario?dia=2027-03-02");
  await page.keyboard.press("ArrowDown");
  expect(await focado()).toBe("/app/calendario?dia=2027-03-09");
  await page.keyboard.press("Home");
  expect(await focado()).toBe("/app/calendario?dia=2027-03-07");
  // Na borda do mês, a seta não sai dele: acima do dia 7 seria fevereiro.
  await page.keyboard.press("ArrowUp");
  expect(await focado()).toBe("/app/calendario?dia=2027-03-07");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowUp");
  expect(await focado()).toBe("/app/calendario?dia=2027-03-01");
  await page.keyboard.press("ArrowLeft");
  expect(await focado()).toBe("/app/calendario?dia=2027-03-01");
  // O dia com foco passa a ser o único na ordem do Tab.
  await page.keyboard.press("End");
  await expect(grade.locator('a[tabindex="0"]')).toHaveAttribute(
    "href",
    "/app/calendario?dia=2027-03-06",
  );
  // Enter abre o dia.
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/dia=2027-03-06$/);
  await expect(
    page.getByRole("table", { name: "Março de 2027" }).locator('a[tabindex="0"]'),
  ).toHaveAttribute("href", "/app/calendario?dia=2027-03-06");
  await conferirTela(page, info, "calendario-teclado");
});

// Apoio (não é cenário de aceitação): "Adicionar trecho" abre Nova passagem com a rota.
test("Adicionar trecho abre Nova passagem com a rota", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  const db = admin();
  const perfil = await db.from("profiles").update({ home_city: "Rio de Janeiro" }).eq("id", ana.id);
  if (perfil.error) throw perfil.error;
  // Chega em CGH e o voo seguinte sai de GIG: falta o trecho CGH → GIG.
  // O último voo termina em Salvador: falta a volta para o Rio (de onde ele saiu, GIG).
  await semearVoo(ana, {
    localizador: "TESTETR1",
    origem: "SDU",
    destino: "CGH",
    partidaUtc: emDias(10, 7),
  });
  await semearVoo(ana, {
    localizador: "TESTETR2",
    origem: "GIG",
    destino: "SSA",
    partidaUtc: emDias(12, 10),
  });
  await entrar(context, ana, baseURL!);

  await page.goto("/app");
  const precisa = page.getByRole("region", { name: "Precisa de você" });
  await expect(
    precisa.getByRole("link", { name: /Falta a volta para Rio de Janeiro/ }),
  ).toHaveAttribute("href", "/app/passagens/nova?de=SSA&para=GIG");
  await precisa.getByRole("link", { name: /Falta trecho CGH → GIG/ }).click();
  await expect(page).toHaveURL(/\/app\/passagens\/nova\?de=CGH&para=GIG$/);
  await expect(page.getByRole("tab", { name: "Manual" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByLabel("De", { exact: true }).first()).toHaveValue("CGH");
  await expect(page.getByLabel("Para", { exact: true }).first()).toHaveValue("GIG");
  await conferirTela(page, info, "nova-com-rota");
});

// Apoio (não é cenário de aceitação): notas na lista de Passagens (decisão do dono em 02/12).
test("Lista de Passagens: notas de check-in aberto e compra repetida", async ({
  page,
  context,
  baseURL,
}, info) => {
  const ana = await pessoa("Ana");
  // Dois voos amanhã na mesma rota (compra repetida, check-in aberto) e um daqui a 30 dias.
  await semearVoo(ana, {
    localizador: "TESTENL1",
    origem: "SDU",
    destino: "CGH",
    partidaUtc: emDias(1, 7),
  });
  await semearVoo(ana, {
    localizador: "TESTENL2",
    origem: "SDU",
    destino: "CGH",
    partidaUtc: emDias(1, 9),
  });
  await semearVoo(ana, {
    localizador: "TESTENL3",
    origem: "CGH",
    destino: "SDU",
    partidaUtc: emDias(30, 19),
  });
  await entrar(context, ana, baseURL!);

  await page.goto("/app/passagens");
  const proximas = page.getByRole("region", { name: "Próximas" }).getByRole("listitem");
  const amanha = proximas.filter({ hasText: "07:00" });
  await expect(amanha).toContainText("Compra repetida");
  await expect(amanha).toContainText("Check-in aberto");
  const longe = proximas.filter({ hasText: "19:00" });
  await expect(longe).not.toContainText("Compra repetida");
  await expect(longe).not.toContainText("Check-in aberto");
  if (info.project.name.startsWith("celular")) expect(await toquesPequenos(page)).toEqual([]);
  await conferirTela(page, info, "lista-com-notas");
});

// Apoio (não é cenário de aceitação): passagem cancelada antes da data continua em
// Passagens, com ícone e palavra, e a busca mostra o que conta. Antes, sumia até a data
// passar, e a busca dizia "1 trecho encontrado" sem mostrar nada.
test("Lista de Passagens: cancelada continua à vista", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  const cancelada = await semearVoo(ana, {
    localizador: "TESTECAN1",
    origem: "SDU",
    destino: "CNF",
    partidaUtc: emDias(20, 7),
  });
  await semearVoo(ana, {
    localizador: "TESTECAN2",
    origem: "CGH",
    destino: "SDU",
    partidaUtc: emDias(25, 19),
  });
  await entrar(context, ana, baseURL!);

  await page.goto(`/app/passagens/${cancelada}`);
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Marcar como cancelada" }).click();
  await expect(page.getByRole("button", { name: "Reativar" })).toBeVisible();

  await page.goto("/app/passagens");
  const proximas = page.getByRole("region", { name: "Próximas" }).getByRole("listitem");
  await expect(proximas).toHaveCount(2);
  const linha = proximas.filter({ hasText: "SDU → CNF" });
  await expect(linha).toContainText("Cancelada");
  await expect(proximas.filter({ hasText: "CGH → SDU" })).not.toContainText("Cancelada");

  await page.goto("/app/passagens?q=TESTECAN1");
  await expect(page.getByText("1 trecho encontrado")).toBeVisible();
  await expect(page.getByRole("link", { name: /SDU → CNF/ })).toHaveAttribute(
    "href",
    `/app/passagens/${cancelada}`,
  );
  if (info.project.name.startsWith("celular")) expect(await toquesPequenos(page)).toEqual([]);
  await conferirTela(page, info, "lista-com-cancelada");
});

// Apoio (não é cenário de aceitação): "Adicionar passagem nesta data", do dia aberto no
// Calendário. Decisão do dono: abre com a data e exige conferir a hora antes de salvar.
test("Adicionar passagem nesta data", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  await entrar(context, ana, baseURL!);
  const dia = new Date(Date.now() + 20 * 86_400_000 - 3 * 3_600_000).toISOString().slice(0, 10);

  await page.goto(`/app/calendario?dia=${dia}`);
  const painel = page.getByRole("region", { name: /, \d+ de .+ de \d{4}$/ });
  const adicionar = painel.getByRole("link", { name: "Adicionar passagem nesta data" });
  await expect(adicionar).toHaveAttribute("href", `/app/passagens/nova?data=${dia}`);
  await adicionar.click();

  await expect(page.getByRole("tab", { name: "Manual" })).toHaveAttribute("aria-selected", "true");
  const partida = page.getByLabel("Partida (hora local)").first();
  await expect(partida).toHaveValue(`${dia}T00:00`);
  await page
    .getByRole("combobox", { name: "Companhia", exact: true })
    .selectOption({ label: "Azul" });
  const salvar = page.getByRole("button", { name: "Salvar passagem" });
  // Sem conferir a hora, não salva.
  await expect(salvar).toBeDisabled();
  await page.getByLabel("De", { exact: true }).first().fill("SDU");
  await page.getByLabel("Para", { exact: true }).first().fill("CGH");
  await partida.fill(`${dia}T07:30`);
  await expect(salvar).toBeDisabled();
  if (info.project.name.startsWith("celular")) expect(await toquesPequenos(page)).toEqual([]);
  await conferirTela(page, info, "nova-na-data");
  await page.getByRole("checkbox", { name: "Conferi a hora da partida" }).check();
  await expect(salvar).toBeEnabled();
  await salvar.click();
  await expect(
    page.getByRole("main").getByRole("status").filter({ hasText: "Passagem salva." }),
  ).toBeVisible();
  const voos = await admin().from("flights").select("origin, destination").eq("user_id", ana.id);
  expect(voos.data).toEqual([{ origin: "SDU", destination: "CGH" }]);
});

// Entrega visual de 24/12: só apresentação, com as mesmas regras.
test("Visual: barras em Gastos, caixas na tinta e ações sem sublinhado", async ({
  page,
  context,
  baseURL,
}, info) => {
  const ana = await pessoa("Ana");
  const [barata, cara] = [
    await semearVoo(ana, {
      localizador: "TESTEV31",
      origem: "SDU",
      destino: "CGH",
      partidaUtc: emDias(8, 7),
    }),
    await semearVoo(ana, {
      localizador: "TESTEV32",
      origem: "CGH",
      destino: "SDU",
      partidaUtc: emDias(12, 7),
    }),
  ];
  for (const [id, mudanca] of [
    [barata, { amount_cents: 30000, purchased_on: diaDaqui(-40) }],
    [cara, { amount_cents: 60000, airline: "AD", purchased_on: diaDaqui(0) }],
  ] as const) {
    const { error } = await admin().from("bookings").update(mudanca).eq("id", id);
    if (error) throw error;
  }
  await entrar(context, ana, baseURL!);

  // O maior valor enche a linha; a metade do gasto, meia linha.
  await page.goto("/app/gastos");
  const barras = page.getByRole("region", { name: "Por companhia" }).locator("[data-barra] > span");
  await expect(barras).toHaveCount(2);
  const larguras = await barras.evaluateAll((l) =>
    l.map((b) => Math.round((100 * b.clientWidth) / b.parentElement!.clientWidth)),
  );
  expect(larguras.sort((a, b) => b - a)).toEqual([100, 50]);
  await conferirTela(page, info, "gastos-com-barras");

  await page.goto("/app/monitor/novo");
  await page.getByText("Mais opções", { exact: false }).first().click();
  const caixa = page.getByRole("checkbox").first();
  const cores = await caixa.evaluate((c) => [
    getComputedStyle(c).accentColor,
    getComputedStyle(document.body).color,
  ]);
  expect(cores[0]).toBe(cores[1]);

  // A ação discreta é a letra de placa; o sublinhado fica só para link no meio de frase.
  await page.goto(`/app/passagens/${barata}`);
  const cancelar = page.getByRole("button", { name: "Marcar como cancelada" });
  await expect(cancelar).toHaveCSS("text-decoration-line", "none");
  // O caminho de volta fica colado ao título, como nas outras telas.
  const [volta, titulo] = await Promise.all([
    page.getByRole("main").getByRole("link", { name: "Passagens" }).boundingBox(),
    page.getByRole("heading", { level: 1 }).boundingBox(),
  ]);
  expect(titulo!.y - (volta!.y + volta!.height)).toBeLessThan(16);

  await page.goto("/app");
  await expect(page.getByLabel("Próximo voo: SDU para CGH")).toContainText(
    "chega 08:05 · Gol G3 1234 · Santos Dumont",
  );
});

// Leves L1, L8 e L9 da auditoria de telas: Gastos, dia aberto do Calendário e Créditos.
test("Gastos, dia aberto e Créditos: leves", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  await semearVoo(ana, {
    localizador: "TESTEL1",
    origem: "SDU",
    destino: "CGH",
    partidaUtc: emDias(8, 7),
  });
  const credito = await admin()
    .from("refunds_credits")
    .insert({
      user_id: ana.id,
      kind: "credit",
      provider: "Azul",
      amount_cents: 50000,
      remaining_cents: 50000,
      issued_on: diaDaqui(-3),
      expires_on: diaDaqui(60),
    });
  if (credito.error) throw credito.error;
  await entrar(context, ana, baseURL!);

  // L1: a nota diz o que a lista deixa de fora, sem parecer "você não tem canceladas".
  await page.goto("/app/gastos");
  const porCompanhia = page.getByRole("region", { name: "Por companhia" });
  await expect(porCompanhia).toContainText("Não conta passagens canceladas.");
  await expect(porCompanhia).not.toContainText("Sem canceladas.");

  // L8: o dia aberto recebe o foco (para o leitor de tela), sem contorno desenhado.
  await page.goto(`/app/calendario?dia=${diaDaqui(2)}`);
  const titulo = page.locator("#dia-titulo");
  await expect(titulo).toBeFocused();
  expect(await titulo.evaluate((h) => getComputedStyle(h).outlineStyle)).toBe("none");
  await conferirTela(page, info, "calendario-dia-aberto");
  // Quem usa o teclado continua vendo o contorno no próximo controle.
  await page.keyboard.press("Tab");
  expect(
    await page.evaluate(() => getComputedStyle(document.activeElement as Element).outlineStyle),
  ).toBe("solid");

  // L9: "Apagar" em Créditos no mesmo vermelho das outras telas.
  await page.goto("/app/creditos");
  const apagar = page
    .getByRole("region", { name: "Registros" })
    .getByRole("button", { name: "Apagar" });
  const cores = await apagar.evaluate((b) => {
    const amostra = document.createElement("span");
    amostra.className = "text-erro";
    document.body.append(amostra);
    const vermelho = getComputedStyle(amostra).color;
    amostra.remove();
    return { botao: getComputedStyle(b).color, vermelho };
  });
  expect(cores.botao).toBe(cores.vermelho);
  await conferirTela(page, info, "creditos-apagar");
});

// Leves L4 e L10 da auditoria de telas: monitor por dentro sem repetição e piloto sem jargão.
test("Monitor sem nome e piloto: leves", async ({ page, context, baseURL }, info) => {
  const ana = await pessoa("Ana");
  const celular = info.project.name.startsWith("celular");
  const monitor = await admin()
    .from("price_monitors")
    .insert({
      user_id: ana.id,
      kind: "weekly",
      origin: "SDU",
      destination: "CGH",
      rule: { kind: "weekly", slots: [{ weekday: 1, from: "00:00", to: "08:00" }] },
      target_cents: 40000,
    })
    .select("id")
    .single();
  if (monitor.error) throw monitor.error;
  await entrar(context, ana, baseURL!);

  // L4: sem nome, a rota é o título; a linha de baixo traz só os dias e horários, e o
  // alvo aparece uma vez.
  await page.goto(`/app/monitor/${monitor.data.id}`);
  const topo = page.locator("main header");
  await expect(topo.getByRole("heading", { level: 1 })).toHaveText("SDU → CGH");
  await expect(topo).toContainText("segunda até 08:00");
  await expect(topo.getByText("SDU → CGH")).toHaveCount(1);
  await expect(topo.getByText(/alvo R\$\s400/i)).toHaveCount(1);
  await conferirTela(page, info, "monitor-sem-nome");

  // L10: o piloto explica em palavras simples; os nomes técnicos ficam em "Detalhes".
  await page.goto("/app/monitor/piloto");
  const explicacao = page.getByRole("main").locator("p").first();
  await expect(explicacao).toContainText("de 2 a 5 meses à frente");
  await expect(explicacao).not.toContainText(/SerpApi|Aviasales|mercados|14 dias|2 semanas/);
  const detalhes = page.getByRole("main").locator("details").first();
  await expect(detalhes.locator("summary")).toHaveText(/^›?\s*Detalhes$/);
  await expect(detalhes.getByText(/SerpApi/)).toBeHidden();
  await detalhes.locator("summary").click();
  await expect(detalhes).toContainText("até 4 buscas por data");
  await expect(detalhes).toContainText("240 buscas por mês");
  if (celular) expect(await toquesPequenos(page)).toEqual([]);
  await conferirTela(page, info, "piloto-sem-jargao");
});
