// Décima segunda entrega, "Compra protegida": a ajuda do voo cancelado e as 24 horas para
// desistir da compra. As regras, linha a linha, estão em src/lib/protecao/.
import { expect, test } from "@playwright/test";
import { encryptSecret, secretContext } from "../../src/lib/crypto/byok";
import { emptyDraft } from "../../src/lib/trips/draft";
import { admin, apagarPessoa, conferirTela, emDias, entrar, novaPessoa, semearVoo } from "./apoio";

test("Voo cancelado: da frase às saídas, com o pedido pronto", async ({
  page,
  context,
  baseURL,
}, info) => {
  const ana = await novaPessoa("Ana");
  try {
    const chave = await admin()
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
    expect(chave.error).toBeNull();
    // Daqui a dois dias: às 23h, "hoje" viraria "amanhã" no meio do teste.
    const id = await semearVoo(ana, {
      localizador: "TESTE8",
      origem: "CGH",
      destino: "SDU",
      partidaUtc: emDias(2, 19),
    });
    await entrar(context, ana, baseURL!);
    await page.goto("/app");
    const fale = page.getByRole("region", { name: "Fale com o app" });
    await fale.getByLabel("Fale com o app").fill("Cancelaram meu voo");
    await fale.getByRole("button", { name: "Enviar" }).click();
    await expect(fale.getByText("Você pode escolher:")).toBeVisible();
    await expect(fale).toContainText("Todo o dinheiro de volta");
    await conferirTela(page, info, "compra-protegida-1-resposta");
    await fale.getByRole("link", { name: /Ver pedido pronto/ }).click();

    await expect(page.getByRole("heading", { name: "Voo cancelado" })).toBeVisible();
    await expect(
      page.getByRole("list").filter({ hasText: "Outro voo, sem pagar nada" }),
    ).toBeVisible();
    await expect(page.locator("#pedido")).toContainText("19h");
    await expect(page.locator("#pedido")).toContainText("Reserva TESTE8.");
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.getByRole("button", { name: "Copiar pedido" }).click();
    await expect(page.getByRole("button", { name: "Copiado" })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
      "Resolução 400 da ANAC",
    );
    // Sem a chave da SerpApi: diz o que falta, sem quebrar.
    await page.getByRole("button", { name: "Ver próximos voos" }).click();
    await expect(page.getByText("Falta a chave da SerpApi")).toBeVisible();
    await conferirTela(page, info, "compra-protegida-2-ajuda");

    const torto = await page.goto(`/app/passagens/${id}/ajuda?caso=cancelado`);
    expect(torto?.ok()).toBe(true);
    await expect(page.getByRole("heading", { name: "Voo cancelado" })).toHaveCount(0);
  } finally {
    await apagarPessoa(ana);
  }
});

test("Compra recente: a passagem mostra até quando dá para desistir", async ({
  page,
  context,
  baseURL,
}, info) => {
  const ana = await novaPessoa("Ana");
  try {
    const partida = emDias(20, 7);
    const id = await semearVoo(ana, {
      localizador: "TESTE6",
      origem: "SDU",
      destino: "CGH",
      partidaUtc: partida,
    });
    const db = admin();
    const agora = new Date(Date.now() - 3_600_000).toISOString();
    const scan = await db
      .from("mail_scans")
      .insert({ user_id: ana.id, kind: "sync", status: "review" })
      .select("id")
      .single();
    const m = await db
      .from("mail_messages")
      .insert({
        user_id: ana.id,
        scan_id: scan.data!.id,
        provider_message_id: "compra-protegida",
        status: "extracted",
        class: "confirmation",
      })
      .select("id")
      .single();
    const c = await db.from("import_candidates").insert({
      user_id: ana.id,
      message_id: m.data!.id,
      received_at: agora,
      status: "imported",
      booking_id: id,
      draft: {
        ...emptyDraft(),
        source: "email",
        airline: "G3",
        locator: "TESTE6",
        purchased_on: new Date(Date.parse(agora) - 3 * 3_600_000).toISOString().slice(0, 10),
        legs: [
          {
            airline: "G3",
            flight_number: "",
            origin: "SDU",
            destination: "CGH",
            departure_local: new Date(Date.parse(partida) - 3 * 3_600_000)
              .toISOString()
              .slice(0, 16),
            arrival_local: "",
            passenger: "",
          },
        ],
      },
    });
    expect(c.error).toBeNull();
    await entrar(context, ana, baseURL!);
    await page.goto(`/app/passagens/${id}`);
    await expect(page.getByText(/Dá para desistir desta sem custo até/)).toBeVisible();
    await conferirTela(page, info, "compra-protegida-3-prazo");
  } finally {
    await apagarPessoa(ana);
  }
});
