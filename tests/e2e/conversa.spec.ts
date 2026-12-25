// Nona entrega: falar com o app no Início. A IA é de mentira (ia-de-mentira.mjs).
import { expect, test } from "@playwright/test";
import { encryptSecret, secretContext } from "../../src/lib/crypto/byok";
import { admin, apagarPessoa, conferirTela, emDias, entrar, novaPessoa, semearVoo } from "./apoio";

test("Fale com o app: marca, responde, confirma e desfaz", async ({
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
          target_cents: 30000,
          active: true,
        });
      expect(error).toBeNull();
    }
    const id = await semearVoo(ana, {
      localizador: "TESTE9",
      origem: "SDU",
      destino: "SSA",
      partidaUtc: emDias(90, 9),
    });
    await entrar(context, ana, baseURL!);
    // O reconhecimento de voz é do navegador; aqui, um de mentira que ouve o que o teste diz.
    await page.addInitScript(() => {
      class Falso {
        onresult?: (e: unknown) => void;
        onerror?: (e: unknown) => void;
        onend?: () => void;
        start() {
          (window as unknown as { falso: Falso }).falso = this;
        }
        stop() {
          this.onend?.();
        }
        abort() {
          this.onend?.();
        }
      }
      Object.assign(window, { SpeechRecognition: Falso, webkitSpeechRecognition: Falso });
    });
    const inicio = await page.goto("/app");
    // Sem isto o navegador recusa o microfone sem nem perguntar à pessoa.
    expect(inicio?.headers()["permissions-policy"]).toContain("microphone=(self)");
    const fale = page.getByRole("region", { name: "Fale com o app" });
    const dizer = async (frase: string) => {
      await fale.getByLabel("Fale com o app").fill(frase);
      await fale.getByRole("button", { name: "Enviar" }).click();
      await expect(fale.getByText(`Você: “${frase}”`)).toBeVisible();
    };
    const marcas = async () =>
      (await admin().from("trechos_sem_viagem").select("id").eq("user_id", ana.id)).data?.length;

    await conferirTela(page, info, "conversa-1-campo");
    // Sem data na frase, o app mostra a semana e espera o toque.
    await dizer("Não viajo no feriado");
    expect(await marcas()).toBe(0);
    await fale.getByRole("button", { name: "Confirmar" }).click();
    await expect(fale.getByText(/^Marquei que você não viaja/)).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Próximas semanas" }).getByText("Não viajo"),
    ).toHaveCount(2);
    expect(await marcas()).toBe(2);
    await conferirTela(page, info, "conversa-2-marcada");
    await fale.getByRole("button", { name: "Desfazer" }).click();
    await expect(fale.getByText("Desfeito.")).toBeVisible();
    expect(await marcas()).toBe(0);

    await dizer("Quando é meu próximo voo?");
    await expect(fale.getByText("SDU → SSA")).toBeVisible();
    await expect(fale.getByText(/código TESTE9/)).toBeVisible();
    await conferirTela(page, info, "conversa-5-resposta");

    // O que falta comprar vem como lugar vazio, e a frase seguinte continua a conversa.
    await dizer("O que falta comprar em janeiro?");
    await expect(fale.getByRole("link", { name: /^Ida: falta comprar/ })).toBeVisible();
    await expect(fale.getByRole("link", { name: /^Volta: falta comprar/ })).toHaveAttribute(
      "href",
      /^\/app\/monitor\//,
    );
    await conferirTela(page, info, "conversa-7-falta");
    await dizer("E a outra?");
    await expect(fale.getByText("Também faltam as duas.")).toBeVisible();
    await fale.getByText("Ver o que já conversamos").click();
    await expect(fale.getByText("Você: “O que falta comprar em janeiro?”")).toBeVisible();
    await conferirTela(page, info, "conversa-8-antes");
    await fale.getByRole("button", { name: "Começar outra conversa" }).click();
    await expect(fale.getByText("Também faltam as duas.")).toBeHidden();
    await expect(fale.getByText("Ver o que já conversamos")).toBeHidden();
    await dizer("Quando é meu próximo voo?");

    // Falado: o texto aparece enquanto ouve e vai sozinho quando a pessoa para.
    const microfone = fale.getByRole("button", { name: "Falar" });
    const ouvir = (evento: { frase?: string; erro?: string; provisorio?: boolean }) =>
      page.evaluate(({ frase, erro, provisorio }) => {
        const f = (window as unknown as { falso: Record<string, (e?: unknown) => void> }).falso;
        if (frase)
          f.onresult({
            resultIndex: 0,
            results: [Object.assign([{ transcript: frase }], { isFinal: !provisorio })],
          });
        if (erro) f.onerror({ error: erro });
        if (erro || !frase) f.onend();
      }, evento);
    await microfone.click();
    await ouvir({ erro: "not-allowed" });
    await expect(fale.getByText(/não liberou o microfone/)).toBeVisible();
    // O aviso não esconde a resposta que já estava na tela.
    await expect(fale.getByText("SDU → SSA")).toBeVisible();
    // Sair da tela e voltar: o microfone não fica preso em "Ouvindo…".
    await microfone.click();
    await page.getByRole("link", { name: "Preços" }).first().click();
    await page.waitForURL("**/app/monitor");
    await page.goBack();
    await expect(microfone).toHaveAttribute("aria-pressed", "false");
    // Corrigiu à mão enquanto ouvia: o microfone fecha e nada vai sozinho.
    const campo = fale.getByLabel("Fale com o app");
    await microfone.click();
    await ouvir({ frase: "Não viajo na semana do dia 4" });
    await expect(campo).toHaveValue("Não viajo na semana do dia 4");
    await campo.fill("Não viajo na semana do dia 14");
    await expect(microfone).toHaveAttribute("aria-pressed", "false");
    await ouvir({});
    await expect(campo).toHaveValue("Não viajo na semana do dia 14");
    // O navegador não deu a frase por certa: fica no campo, para a pessoa enviar.
    await campo.fill("");
    await microfone.click();
    await ouvir({ frase: "Não viajo", provisorio: true });
    await microfone.click();
    await expect(fale.getByText(/Confira o que eu ouvi/)).toBeVisible();
    await expect(campo).toHaveValue("Não viajo");
    expect(await marcas()).toBe(0);
    await campo.fill("");
    // Pausa para pensar: o navegador encerra, o app volta a ouvir e soma, sem enviar.
    await microfone.click();
    await ouvir({ frase: "Comprei ônibus," });
    await ouvir({});
    await expect(microfone).toHaveAttribute("aria-pressed", "true");
    await ouvir({ frase: "120 reais" });
    await expect(fale.getByLabel("Fale com o app")).toHaveValue("Comprei ônibus, 120 reais");
    await expect(microfone).toHaveAttribute("aria-pressed", "true");
    await conferirTela(page, info, "conversa-6-ouvindo");
    // Enquanto a resposta não vem, aparece a frase de agora, não a anterior.
    let soltar = () => {};
    const preso = new Promise<void>((r) => (soltar = r));
    await page.route("**/app", async (rota) => {
      if (rota.request().method() === "POST") await preso;
      await rota.continue();
    });
    await microfone.click();
    await expect(fale.getByText("Um momento…")).toBeVisible();
    await expect(fale.getByText("Você: “Comprei ônibus, 120 reais”")).toBeVisible();
    soltar();
    await expect(fale.getByText("Confira antes de salvar:")).toBeVisible();
    await page.unroute("**/app");
    await expect(fale.getByText("Você: “Comprei ônibus, 120 reais”")).toBeVisible();
    await expect(fale.getByText(/^R\$\s120,00$/)).toBeVisible();
    await conferirTela(page, info, "conversa-3-compra");
    await fale.getByRole("button", { name: "Não era isso" }).click();
    await expect(fale.getByText("Certo, não gravei nada.")).toBeVisible();
    const passagens = async () =>
      (await admin().from("bookings").select("status").eq("user_id", ana.id)).data;
    expect(await passagens()).toHaveLength(1);
    // Sem toque: depois do silêncio, a frase vai sozinha.
    await microfone.click();
    await ouvir({ frase: "E quando é o próximo voo?" });
    await expect(fale.getByText("Você: “E quando é o próximo voo?”")).toBeVisible({
      timeout: 15_000,
    });
    await dizer("Comprei ônibus, R$ 120");
    // Salvar com o microfone aberto fecha o microfone.
    await microfone.click();
    await ouvir({ frase: "Cancelei" });
    await fale.getByRole("button", { name: "Salvar" }).click();
    await expect(microfone).toHaveAttribute("aria-pressed", "false");
    await expect(fale.getByText("Passagem salva.")).toBeVisible();
    expect(await passagens()).toHaveLength(2);

    await dizer("Avisa se a volta baixar de R$ 250");
    await fale.getByRole("button", { name: "Confirmar" }).click();
    await expect(fale.getByText(/^Pronto: aviso/)).toBeVisible();
    const alvos = await admin()
      .from("price_monitors")
      .select("target_cents")
      .eq("user_id", ana.id)
      .order("target_cents");
    expect(alvos.data?.map((a) => a.target_cents)).toEqual([25000, 30000]);

    // A primeira viagem agora é o ônibus salvo há pouco.
    await dizer("Cancelei");
    await expect(fale.getByText("Marcar como cancelada?")).toBeVisible();
    await conferirTela(page, info, "conversa-4-cancelar");
    await fale.getByRole("button", { name: "Confirmar" }).click();
    await expect(fale.getByText("Marquei como cancelada.")).toBeVisible();
    const voo = await admin().from("bookings").select("status").eq("id", id).single();
    expect(voo.data?.status).toBe("active");
    expect((await passagens())?.filter((b) => b.status === "cancelled")).toHaveLength(1);

    await dizer("blá");
    await expect(fale.getByText("Não entendi. Pode dizer de outro jeito?")).toBeVisible();
    await expect(fale.getByLabel("Fale com o app")).toBeFocused();
    await fale.getByRole("button", { name: "Deixa pra lá" }).click();
    await expect(fale.getByText("Certo, não gravei nada.")).toBeVisible();
  } finally {
    await apagarPessoa(ana);
  }
});
