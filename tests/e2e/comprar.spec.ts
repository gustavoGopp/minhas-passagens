// "Abrir o voo" e "Preço mudou" (regras 11 e 12, aprovadas pelo dono em 24/12/2026): do Início
// à página de compra. O Google é de mentira (google-de-mentira.mjs).
import { expect, test } from "@playwright/test";
import { encryptSecret, secretContext } from "../../src/lib/crypto/byok";
import { admin, apagarPessoa, conferirTela, emDias, entrar, novaPessoa, semearVoo } from "./apoio";

/** A próxima segunda a pelo menos 15 dias daqui, no dia de Brasília. */
function segunda(): string {
  for (let d = 15; ; d++) {
    const dia = emDias(d, 12).slice(0, 10);
    if (new Date(`${dia}T12:00:00Z`).getUTCDay() === 1) return dia;
  }
}

test("Comprar: do Início à página da companhia, com o preço de agora", async ({
  page,
  context,
  baseURL,
}, info) => {
  const ana = await novaPessoa("Ana");
  const db = admin();
  const dia = segunda();
  try {
    const m = await db
      .from("price_monitors")
      .insert({
        user_id: ana.id,
        kind: "weekly",
        origin: "SDU",
        destination: "CGH",
        rule: { kind: "weekly", slots: [{ weekday: 1, from: "06:00", to: "08:00" }] },
        target_cents: 25000,
        active: true,
        next_check_at: emDias(30, 9),
      })
      .select("id")
      .single();
    expect(m.error).toBeNull();
    const preco = await db.from("price_observations").insert({
      monitor_id: m.data!.id,
      user_id: ana.id,
      flight_date: dia,
      departs_local: `${dia}T07:10`,
      airline: "G3",
      flight_number: "G3 1001",
      price_cents: 24000,
      provider: "travelpayouts",
    });
    expect(preco.error).toBeNull();
    await semearVoo(ana, {
      localizador: "TESTEC",
      origem: "SDU",
      destino: "SSA",
      partidaUtc: emDias(90, 9),
    });
    // Sem sessão, o login guarda o endereço inteiro: o link do aviso volta para o mesmo voo.
    await page.goto("/app/comprar?de=SDU&voo=G31001");
    await expect(page.locator('input[name="next"]').first()).toHaveValue(
      "/app/comprar?de=SDU&voo=G31001",
    );
    expect(new URL(page.url()).searchParams.has("voo")).toBe(false);
    await entrar(context, ana, baseURL!);

    // Sem a chave da SerpApi, a tela avisa e oferece a busca do dia.
    await page.goto("/app");
    // Com a frase no alto, as semanas ficam recolhidas.
    await page.getByText("Ver as próximas semanas").click();
    const falta = page.getByRole("link", { name: /Falta.*Comprar/ });
    await expect(falta).toContainText(/R\$\s240/);
    await conferirTela(page, info, "comprar-1-inicio");
    await falta.click();
    await expect(page.getByRole("heading", { level: 1, name: "Comprar este voo" })).toBeVisible();
    await expect(page.getByText("falta a chave da SerpApi")).toBeVisible();
    await expect(page.getByRole("link", { name: /Ver os voos do dia/ })).toHaveAttribute(
      "href",
      /^https:\/\/www\.google\.com\/travel\/flights\?/,
    );

    const chave = await db.from("user_integrations").insert({
      user_id: ana.id,
      provider: "serpapi",
      encrypted_key: encryptSecret(
        "chave-ficticia",
        process.env.BYOK_MASTER_KEY!,
        secretContext(ana.id, "serpapi"),
      ),
      key_hint: "icia",
    });
    expect(chave.error).toBeNull();
    await page.reload();
    await expect(page.getByText(/^R\$\s275$/)).toBeVisible();
    await expect(page.getByText(/Subiu: era R\$\s240 quando o app viu\./)).toBeVisible();
    // As agências bem mais baratas, com o risco da 123 Milhas escrito; a de R$ 260 não entra.
    const agencias = page.getByRole("region", { name: "Mais barato em agência" });
    await expect(agencias.getByText(/^R\$\s45 a menos que na Gol$/)).toBeVisible();
    await expect(agencias.getByText(/^R\$\s40 a menos que na Gol$/)).toBeVisible();
    await expect(agencias.getByText("Risco: em recuperação judicial")).toHaveCount(1);
    await expect(agencias.getByText("Agência Teste")).toHaveCount(0);
    await conferirTela(page, info, "comprar-2-achou");

    // O botão manda o formulário ao Google numa aba nova; a rede de fora não é chamada.
    await context.route("https://www.google.com/**", (r) =>
      r.fulfill({ contentType: "text/html", body: "<title>Google de mentira</title>" }),
    );
    const pedido = context.waitForEvent("request", (r) => r.url().includes("/travel/clk/f"));
    await page.getByRole("button", { name: /Abrir a compra na Gol/ }).click();
    const enviado = await pedido;
    expect(enviado.method()).toBe("POST");
    expect(enviado.postData()).toBe("u=pagina-ficticia");
    const naAgencia = context.waitForEvent("request", (r) => r.url().includes("/travel/clk/f"));
    await agencias.getByRole("button", { name: /Abrir a compra na Kiwi\.com/ }).click();
    expect((await naAgencia).postData()).toBe("u=agencia-ficticia");

    // Só agências vendem: a sem risco fica no botão principal; a 123 Milhas, embaixo, com alerta.
    const doVoo = page.url();
    await page.goto(doVoo.replace("G31001", "G32002"));
    await expect(page.getByText(/Quem vende é uma agência \(Kiwi\.com\).*só no Pix/)).toBeVisible();
    await expect(agencias.getByText(/^R\$\s35 a menos que na Kiwi\.com$/)).toBeVisible();
    await expect(agencias.getByText("Risco: em recuperação judicial")).toBeVisible();

    // Um voo que o Google não vende mais: avisa antes de abrir a busca do dia.
    await page.goto(doVoo.replace("G31001", "G39999"));
    await expect(page.getByText("Não achei a página de compra deste voo.")).toBeVisible();
    await conferirTela(page, info, "comprar-3-nao-achou");

    await page.getByRole("link", { name: /Ver outros preços/ }).click();
    await expect(page).toHaveURL(new RegExp(`/app/monitor/${m.data!.id}$`));
    await page.goto("/app/comprar?de=SDU");
    await expect(page.getByText("Este link de voo está incompleto.")).toBeVisible();
  } finally {
    await apagarPessoa(ana);
  }
});
