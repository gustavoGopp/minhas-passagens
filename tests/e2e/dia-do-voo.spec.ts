// Décima entrega: a tela do dia do voo no navegador. As regras, linha a linha, estão em
// src/lib/dia-do-voo/capa.test.ts; aqui, a tela de verdade, com e sem internet.
import { expect, test } from "@playwright/test";
import { encryptSecret, secretContext } from "../../src/lib/crypto/byok";
import { admin, apagarPessoa, conferirTela, entrar, novaPessoa, semearVoo } from "./apoio";

const HORA = 3_600_000;
/** Daqui a tantas horas, em minuto cheio. */
const daqui = (horas: number) =>
  new Date(Math.floor((Date.now() + horas * HORA) / 60_000) * 60_000).toISOString();
const horaDe = (iso: string) =>
  new Date(iso).toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Sao_Paulo",
  });
/** "sexta 25/12", como a tela escreve o dia. */
const diaDe = (iso: string) => {
  const parte = (o: Intl.DateTimeFormatOptions) =>
    new Date(iso).toLocaleDateString("pt-BR", { ...o, timeZone: "America/Sao_Paulo" });
  return `${parte({ weekday: "long" }).replace("-feira", "")} ${parte({ day: "2-digit", month: "2-digit" })}`;
};

test("Dia do voo: só o voo, check-in, aeroporto diferente e sem internet", async ({
  page,
  context,
  baseURL,
}, info) => {
  const ana = await novaPessoa("Ana");
  try {
    const sai = daqui(2);
    for (let semana = 1; semana <= 4; semana++)
      await semearVoo(ana, {
        localizador: `TESTEA${semana}`,
        origem: "SDU",
        destino: "CGH",
        partidaUtc: daqui(2 - 24 * 7 * semana),
      });
    await semearVoo(ana, {
      localizador: "TESTE7",
      origem: "GIG",
      destino: "CGH",
      partidaUtc: sai,
    });
    await entrar(context, ana, baseURL!);
    await page.goto("/app");

    const voo = page.getByRole("region", { name: "Voo do dia: GIG para CGH" });
    await expect(voo.getByText(horaDe(sai), { exact: true })).toBeVisible();
    await expect(voo).toContainText("GIG → CGH");
    await expect(voo).toContainText("Gol G3 1234");
    // Perto da meia-noite a palavra é "Amanhã"; no resto do dia, "Hoje".
    await expect(voo).toContainText(/(Hoje|Amanhã) é GALEÃO, não Santos Dumont/);
    await expect(voo.getByRole("button", { name: "Copiar o localizador TESTE7" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Início", exact: true })).toHaveCount(0);
    const resto = page.getByRole("heading", { name: "Precisa de você" });
    await expect(resto).toBeHidden();
    await conferirTela(page, info, "dia-do-voo-1-aeroporto-diferente");
    await page.getByText("Ver o resto do Início").click();
    await expect(resto).toBeVisible();

    await voo.getByRole("button", { name: "Já fiz o check-in" }).click();
    await expect(voo).toContainText("Check-in feito");

    // O cartão de embarque fica no aparelho e abre grande (exemplo 22, 26/12/2026).
    const print = Buffer.from(
      await page.evaluate(() => {
        const c = document.createElement("canvas");
        [c.width, c.height] = [1080, 2400];
        const g = c.getContext("2d")!;
        g.fillStyle = "#fff";
        g.fillRect(0, 0, 1080, 2400);
        g.fillStyle = "#000";
        g.font = "80px sans-serif";
        g.fillText("CARTÃO FICTÍCIO", 160, 300);
        // Um código de mentira, só para a captura parecer um cartão.
        for (let i = 0; i < 625; i++)
          if ((i * 7919) % 5 < 2)
            g.fillRect(165 + (i % 25) * 30, 500 + Math.floor(i / 25) * 30, 30, 30);
        return c.toDataURL("image/png").split(",")[1];
      }),
      "base64",
    );
    const imagem = page.getByLabel("Imagem do cartão de embarque");
    await imagem.setInputFiles({ name: "x.png", mimeType: "image/png", buffer: Buffer.from("x") });
    await expect(voo.getByRole("alert")).toContainText("Não consegui abrir esta imagem");
    await imagem.setInputFiles({ name: "cartao.png", mimeType: "image/png", buffer: print });
    const abrir = voo.getByRole("button", { name: "Abrir cartão de embarque" });
    await conferirTela(page, info, "dia-do-voo-cartao-1-guardado");
    await abrir.click();
    const cartao = page.getByRole("dialog", { name: "Cartão de embarque" });
    await expect(cartao.getByRole("img")).toBeVisible();
    await conferirTela(page, info, "dia-do-voo-cartao-2-aberto");
    // Trocar por algo que não é imagem: o aviso aparece ali, e o cartão guardado fica.
    await imagem.setInputFiles({ name: "x.png", mimeType: "image/png", buffer: Buffer.from("x") });
    await expect(cartao.getByRole("alert")).toContainText("Não consegui abrir esta imagem");
    await expect(cartao.getByRole("img")).toBeVisible();
    await cartao.getByRole("button", { name: "Fechar" }).click();
    await expect(cartao).toBeHidden();

    // A internet cai com a tela aberta: diz de quando é o que está nela.
    await context.setOffline(true);
    await expect(voo.getByRole("status").first()).toContainText("Sem internet. Guardado às");
    await context.setOffline(false);

    // Abrindo sem internet: a mesma tela, desenhada só com o que ficou no aparelho.
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
    await page.reload();
    await expect(voo).toContainText("Check-in feito");
    await context.setOffline(true);
    await page.goto("/app");
    await expect(page.getByRole("status").first()).toContainText("Sem internet. Guardado às");
    await expect(voo.locator(".enorme")).toHaveText(horaDe(sai));
    await expect(voo).toContainText(/(Hoje|Amanhã) é GALEÃO, não Santos Dumont/);
    await expect(page.locator("#capa")).toContainText("TESTE7");
    await expect(page.locator("#capa")).toContainText("Check-in feito.");
    await conferirTela(page, info, "dia-do-voo-2-sem-internet");
    await page.getByRole("button", { name: "Abrir cartão de embarque" }).click();
    await expect(cartao.getByRole("img")).toBeVisible();
    await cartao.getByRole("button", { name: "Fechar" }).click();

    // O relógio do aparelho anda: depois da saída, só o previsto; uma hora depois da chegada, a lista.
    await page.clock.setFixedTime(new Date(Date.parse(sai) + 5 * 60_000));
    await page.goto("/app");
    await expect(voo).toContainText(`Saída prevista ${horaDe(sai)}, chegada prevista`);
    await page.clock.setFixedTime(new Date(Date.parse(sai) + 65 * 60_000 + HORA));
    await page.goto("/app");
    await expect(voo).toBeHidden();
    await expect(page.getByText(/já passaram/)).toBeVisible();
    // Voo muito atrasado: a tela do voo já saiu, o cartão não.
    await expect(page.getByRole("button", { name: "Abrir cartão de embarque" })).toBeVisible();

    // No dia seguinte ao voo, o cartão sai do aparelho (exemplo 23).
    const cartoes = () =>
      page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("mp_cartao")));
    expect(await cartoes()).toHaveLength(1);
    await context.setOffline(false);
    await page.clock.setFixedTime(new Date(Date.parse(sai) + 48 * HORA));
    await page.goto("/app");
    await expect.poll(cartoes).toEqual([]);
    await context.setOffline(true);

    // Guardado por outra versão do app, sem o céu: a lista, nunca uma tela quebrada.
    await page.clock.setFixedTime(new Date());
    await page.evaluate(() => {
      const dado = JSON.parse(localStorage.getItem("mp_offline_v1")!);
      for (const f of dado.flights) delete f.voo.ceu;
      localStorage.setItem("mp_offline_v1", JSON.stringify(dado));
    });
    await page.goto("/app");
    await expect(voo).toBeHidden();
    await expect(page.getByRole("region", { name: "Próximo voo" })).toContainText("TESTE7");
  } finally {
    await context.setOffline(false);
    await apagarPessoa(ana);
  }
});

test("Dia do voo: saiu, a volta numa linha e a cancelada fora", async ({
  page,
  context,
  baseURL,
}, info) => {
  const ana = await novaPessoa("Ana");
  try {
    const sai = daqui(-0.5);
    const volta = daqui(5);
    await semearVoo(ana, {
      localizador: "TESTE8",
      origem: "SDU",
      destino: "CGH",
      partidaUtc: sai,
    });
    await semearVoo(ana, {
      localizador: "TESTE9",
      origem: "CGH",
      destino: "SDU",
      partidaUtc: volta,
    });
    const cancelada = await semearVoo(ana, {
      localizador: "TESTEX",
      origem: "CGH",
      destino: "GIG",
      partidaUtc: daqui(4),
    });
    const { error } = await admin()
      .from("bookings")
      .update({ status: "cancelled" })
      .eq("id", cancelada);
    expect(error).toBeNull();
    await entrar(context, ana, baseURL!);
    await page.goto("/app");
    const voo = page.getByRole("region", { name: "Voo do dia: SDU para CGH" });
    await expect(voo).toContainText(`Saída prevista ${horaDe(sai)}, chegada prevista`);
    await expect(voo).not.toContainText(/no hor[áa]rio/i);
    // Rodando depois das 19h, a volta cai no dia seguinte, e a linha diz o dia dela.
    const quando = diaDe(volta) === diaDe(sai) ? "Depois" : diaDe(volta);
    await expect(voo.getByRole("list", { name: "Também neste dia" })).toContainText(
      `${quando}${horaDe(volta)}CGH → SDU`,
    );
    await expect(voo.getByRole("list", { name: "Também neste dia" })).toContainText(
      "Check-in aberto",
    );
    await expect(voo).not.toContainText("TESTEX");
    await expect(voo.getByRole("link", { name: /Fazer check-in/ })).toHaveCount(0);
    await conferirTela(page, info, "dia-do-voo-3-saiu");

    // Dois voos no dia: cada um com o seu cartão, dizendo qual é; sem internet também.
    const ponto = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "base64",
    );
    for (const rota of ["SDU → CGH", "CGH → SDU"]) {
      await page
        .getByLabel(`Imagem do cartão de embarque: ${rota}`)
        .setInputFiles({ name: "p.png", mimeType: "image/png", buffer: ponto });
      await expect(
        page.getByRole("button", { name: `Abrir cartão de embarque: ${rota}` }),
      ).toBeVisible();
    }
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
    await context.setOffline(true);
    await page.goto("/app");
    for (const rota of ["SDU → CGH", "CGH → SDU"])
      await expect(
        page.getByRole("button", { name: `Abrir cartão de embarque: ${rota}` }),
      ).toBeVisible();
    await context.setOffline(false);
  } finally {
    await apagarPessoa(ana);
  }
});

test("Dia do voo: ônibus mostra o ponto de embarque", async ({ page, context, baseURL }, info) => {
  const ana = await novaPessoa("Ana");
  try {
    const id = await semearVoo(ana, {
      localizador: "TESTEB",
      origem: "CGH",
      destino: "SDU",
      partidaUtc: daqui(3),
    });
    const db = admin();
    const b = await db
      .from("bookings")
      .update({ airline: "BUS", seller: "Empresa Teste" })
      .eq("id", id);
    const f = await db
      .from("flights")
      .update({
        airline: "BUS",
        flight_number: null,
        origin_place: "Barra Funda",
        destination_place: "Leblon",
      })
      .eq("booking_id", id);
    expect([b.error, f.error]).toEqual([null, null]);
    await entrar(context, ana, baseURL!);
    await page.goto("/app");
    const onibus = page.getByRole("region", { name: "Ônibus do dia: CGH para SDU" });
    await expect(onibus).toContainText("Barra Funda");
    await expect(onibus).toContainText("Leblon");
    await expect(onibus).toContainText("Empresa Teste");
    await expect(onibus).not.toContainText("Check-in");
    await conferirTela(page, info, "dia-do-voo-4-onibus");
  } finally {
    await apagarPessoa(ana);
  }
});

test("Dia do voo: cancelar falando devolve o Início, com a resposta ainda na tela", async ({
  page,
  context,
  baseURL,
}) => {
  const ana = await novaPessoa("Ana");
  try {
    const { error } = await admin()
      .from("user_integrations")
      .insert({
        user_id: ana.id,
        provider: "anthropic",
        encrypted_key: encryptSecret(
          "chave-ficticia",
          process.env.BYOK_MASTER_KEY!,
          secretContext(ana.id, "anthropic"),
        ),
        key_hint: "…icia",
        status: "active",
      });
    expect(error).toBeNull();
    await semearVoo(ana, {
      localizador: "TESTE7",
      origem: "SDU",
      destino: "CGH",
      partidaUtc: daqui(3),
    });
    await entrar(context, ana, baseURL!);
    await page.goto("/app");
    const voo = page.getByRole("region", { name: "Voo do dia: SDU para CGH" });
    await expect(voo).toBeVisible();
    const fale = page.getByRole("region", { name: "Fale com o app" });
    await fale.getByLabel("Fale com o app").fill("Cancelei");
    await fale.getByRole("button", { name: "Enviar" }).click();
    await fale.getByRole("button", { name: "Confirmar" }).click();
    await expect(voo).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Início", exact: true })).toBeVisible();
    await expect(fale.getByText("Marquei como cancelada.")).toBeVisible();
    await fale.getByRole("button", { name: "Desfazer" }).click();
    await expect(voo).toBeVisible();
  } finally {
    await apagarPessoa(ana);
  }
});
