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
    await page.goto("/app");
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
    await expect(fale.getByText(/SDU → SSA.*código TESTE9/)).toBeVisible();

    await dizer("Comprei ônibus, R$ 120");
    await expect(fale.getByText(/Pago R\$\s120,00/)).toBeVisible();
    await conferirTela(page, info, "conversa-3-compra");
    await fale.getByRole("button", { name: "Não era isso" }).click();
    await expect(fale.getByText("Certo, não gravei nada.")).toBeVisible();
    const passagens = async () =>
      (await admin().from("bookings").select("status").eq("user_id", ana.id)).data;
    expect(await passagens()).toHaveLength(1);
    await dizer("Comprei ônibus, R$ 120");
    await fale.getByRole("button", { name: "Salvar" }).click();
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
