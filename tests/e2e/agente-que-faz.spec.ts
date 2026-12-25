// O agente que faz: vários pedidos num cartão, com um botão e Desfazer, e a passagem que a
// pessoa não vai usar (tabela aprovada pelo dono em 25/12/2026). A IA é de mentira.
import { expect, test, type Page } from "@playwright/test";
import { encryptSecret, secretContext } from "../../src/lib/crypto/byok";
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

const DIA = 86_400_000;
const ddmm = (iso: string) =>
  new Date(iso).toLocaleDateString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
  });

/** A primeira quinta daqui a três semanas ou mais. */
function quinta(): number {
  for (let n = 21; ; n++) if (new Date(Date.parse(emDias(n, 12))).getUTCDay() === 4) return n;
}

async function comRotina(ana: Pessoa) {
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
        target_cents: 28000,
        margin_cents: 1000,
        active: true,
      });
    expect(error).toBeNull();
  }
}
const conversa = (page: Page) => {
  const fale = page.getByRole("region", { name: "Fale com o app" });
  return {
    fale,
    dizer: async (frase: string) => {
      await fale.getByLabel("Fale com o app").fill(frase);
      await fale.getByRole("button", { name: "Enviar" }).click();
      await expect(fale.getByText(`Você: “${frase}”`)).toBeVisible();
    },
  };
};

test("O plano: tira um item, faz o resto num toque e desfaz", async ({
  page,
  context,
  baseURL,
}, info) => {
  const ana = await novaPessoa("Ana");
  try {
    await comRotina(ana);
    const volta = emDias(quinta(), 19);
    await semearVoo(ana, {
      localizador: "TESTE1",
      origem: "CGH",
      destino: "SDU",
      partidaUtc: volta,
    });
    await entrar(context, ana, baseURL!);
    await page.goto("/app");
    const { fale, dizer } = conversa(page);
    const marcas = async () =>
      (await admin().from("trechos_sem_viagem").select("id").eq("user_id", ana.id)).data?.length;
    const alvos = async () =>
      (
        await admin()
          .from("price_monitors")
          .select("target_cents")
          .eq("user_id", ana.id)
          .order("target_cents")
      ).data?.map((m) => m.target_cents);
    const frase = `Não viajo em duas semanas, não vou usar a volta do dia ${ddmm(volta)}, baixa os tetos pra 250`;

    await dizer(frase);
    await expect(fale.getByText("Posso fazer isto:")).toBeVisible();
    const botao = fale.getByRole("button", { name: /^Fazer/ });
    await expect(botao).toHaveText("Fazer os 5");
    await fale.getByRole("checkbox", { name: /alvo da ida/ }).uncheck();
    await expect(botao).toHaveText("Fazer os 4");
    await conferirTela(page, info, "plano-1-cartao");
    expect([await marcas(), await alvos()]).toEqual([0, [28000, 28000]]);

    await botao.click();
    await expect(fale.getByText("Pronto, fiz os 4.")).toBeVisible();
    await conferirTela(page, info, "plano-2-feito");
    expect([await marcas(), await alvos()]).toEqual([4, [25000, 28000]]);
    await fale.getByRole("button", { name: "Desfazer os 4" }).click();
    await expect(fale.getByText("Desfeito.")).toBeVisible();
    expect([await marcas(), await alvos()]).toEqual([0, [28000, 28000]]);

    // Uma semana foi comprada depois que o cartão apareceu: ela é pulada, com o motivo.
    await dizer(frase);
    const titulo = await fale
      .getByText(/^Não viajo, /)
      .first()
      .textContent();
    const [, dia, mes] = /(\d\d)\/(\d\d)$/.exec(titulo!)!;
    const fim = Array.from({ length: 200 }, (_, n) => emDias(n, 12)).find(
      (d) => ddmm(d) === `${dia}/${mes}`,
    )!;
    await semearVoo(ana, {
      localizador: "TESTE2",
      origem: "CGH",
      destino: "SDU",
      partidaUtc: new Date(Date.parse(fim) - 2 * DIA).toISOString(),
    });
    await botao.click();
    await expect(fale.getByText("Fiz 4 de 5. Um ficou sem fazer.")).toBeVisible();
    await expect(fale.getByText("A volta foi comprada nesse meio-tempo.")).toBeVisible();
    await conferirTela(page, info, "plano-3-um-ficou");
  } finally {
    await apagarPessoa(ana);
  }
});

test("O plano com uma dúvida e um pedido que o app não faz", async ({
  page,
  context,
  baseURL,
}, info) => {
  const ana = await novaPessoa("Ana");
  try {
    await comRotina(ana);
    const n = quinta();
    for (const [localizador, hora] of [
      ["TESTE1", 19],
      ["TESTE2", 21],
    ] as const)
      await semearVoo(ana, {
        localizador,
        origem: "CGH",
        destino: "SDU",
        partidaUtc: emDias(n, hora),
      });
    await entrar(context, ana, baseURL!);
    await page.goto("/app");
    const { fale, dizer } = conversa(page);
    const dia = ddmm(emDias(n, 12));
    await dizer(
      `Não viajo em duas semanas, não vou usar a volta do dia ${dia}, compra a volta pra mim`,
    );
    await expect(fale.getByText(`Qual volta de ${dia} você não vai usar?`)).toBeVisible();
    await expect(fale.getByText("Comprar é com você. O caminho está aqui:")).toBeVisible();
    await expect(fale.getByRole("link", { name: /^Volta: falta comprar/ })).toBeVisible();
    await conferirTela(page, info, "plano-4-duvida");
    await expect(fale.getByRole("button", { name: "Fazer os 2" })).toBeVisible();
    await fale.getByRole("radio", { name: /^21:00/ }).check();
    await fale.getByRole("button", { name: "Fazer os 3" }).click();
    await expect(fale.getByText("Pronto, fiz os 3.")).toBeVisible();
    const voos = await admin()
      .from("flights")
      .select("sem_uso")
      .eq("user_id", ana.id)
      .order("departs_at");
    expect(voos.data?.map((v) => v.sem_uso)).toEqual([null, "nao_viajo"]);
  } finally {
    await apagarPessoa(ana);
  }
});

test("Não vou usar: na tela da passagem, com volta atrás", async ({
  page,
  context,
  baseURL,
}, info) => {
  const ana = await novaPessoa("Ana");
  try {
    await comRotina(ana);
    const id = await semearVoo(ana, {
      localizador: "TESTE1",
      origem: "CGH",
      destino: "SDU",
      partidaUtc: emDias(quinta(), 19),
    });
    await entrar(context, ana, baseURL!);
    await page.goto(`/app/passagens/${id}`);
    await page.getByText("Não vou usar").click();
    await conferirTela(page, info, "nao-vou-usar-1-escolha");
    await page.getByRole("button", { name: "Não viajo" }).click();
    await expect(page.getByText(/^Continua guardada e nos gastos/)).toBeVisible();
    await conferirTela(page, info, "nao-vou-usar-2-marcada");
    await page.goto("/app/passagens");
    await expect(page.getByText("Não vou usar")).toBeVisible();
    await page.goto(`/app/passagens/${id}`);
    await page.getByRole("button", { name: "Vou usar, sim" }).click();
    await expect(page.getByRole("button", { name: "Vou usar, sim" })).toBeHidden();
  } finally {
    await apagarPessoa(ana);
  }
});
