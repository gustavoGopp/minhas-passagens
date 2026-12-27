// Décima primeira entrega: a frase do Início. As regras têm teste próprio
// (src/lib/semanas/tudo-certo.test.ts); aqui, a tela com o banco de verdade.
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

const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** Quem mora no Rio: vai na segunda e volta na quinta, ou nos dias pedidos. */
async function comRotina(p: Pessoa, [ida, volta] = [1, 4]) {
  const perfil = await admin()
    .from("profiles")
    .update({ home_city: "Rio de Janeiro" })
    .eq("id", p.id);
  expect(perfil.error).toBeNull();
  for (const [origin, destination, weekday] of [
    ["SDU", "CGH", ida],
    ["CGH", "SDU", volta],
  ] as const) {
    const { error } = await admin()
      .from("price_monitors")
      .insert({
        user_id: p.id,
        kind: "weekly",
        origin,
        destination,
        rule: { kind: "weekly", slots: [{ weekday, from: "00:00", to: "23:59" }] },
        target_cents: 25000,
        active: true,
        next_check_at: "2099-01-01T00:00:00Z",
      });
    expect(error).toBeNull();
  }
}

/** Dias até o domingo que vem: as semanas dele em diante ainda estão inteiras. */
const ateDomingo = 7 - new Date(emDias(0, 12)).getUTCDay();

async function semana(p: Pessoa, n: number, trechos: ("ida" | "volta")[]) {
  for (const t of trechos)
    await semearVoo(p, {
      localizador: `TESTE${n}${t === "ida" ? "I" : "V"}`,
      origem: t === "ida" ? "SDU" : "CGH",
      destino: t === "ida" ? "CGH" : "SDU",
      partidaUtc: emDias(ateDomingo + 7 * n + (t === "ida" ? 1 : 4), t === "ida" ? 7 : 19),
    });
}

/** "Não viajo" no que ainda sobra desta semana, para o teste valer em qualquer dia. */
async function semEstaSemana(p: Pessoa) {
  const domingo = ateDomingo - 7;
  const { error } = await admin()
    .from("trechos_sem_viagem")
    .insert([
      {
        user_id: p.id,
        de: "Rio de Janeiro",
        para: "São Paulo",
        dia: emDias(domingo + 1, 12).slice(0, 10),
      },
      {
        user_id: p.id,
        de: "São Paulo",
        para: "Rio de Janeiro",
        dia: emDias(domingo + 4, 12).slice(0, 10),
      },
    ]);
  expect(error).toBeNull();
}

async function gmail(p: Pessoa, linha: object) {
  const { error } = await admin()
    .from("mail_accounts")
    .upsert({ user_id: p.id, provider: "gmail", status: "active", auto_sync: true, ...linha });
  expect(error).toBeNull();
}

test("A frase do Início: tudo certo, falta, dúvida e Gmail desconectado", async ({
  page,
  context,
  baseURL,
}, info) => {
  const ana = await novaPessoa("Ana");
  try {
    await comRotina(ana);
    await semEstaSemana(ana);
    for (const n of [0, 1, 2]) await semana(ana, n, ["ida", "volta"]);
    await gmail(ana, { last_sync_ok_at: new Date().toISOString() });
    await entrar(context, ana, baseURL!);
    await page.goto("/app");

    const frase = page.locator("section[aria-labelledby=tudo-certo]");
    const titulo = frase.getByRole("heading");
    await expect(titulo).toHaveText(/^Tudo certo até \d\d\/\d\d\.$/);
    await expect(frase).toContainText("6 voos comprados.");
    await expect(frase).toContainText(/E-mails lidos hoje às \d+h\d\d\./);
    await expect(page.getByText("Nada agora.")).toHaveCount(0);
    await conferirTela(page, info, "tudo-certo-1-certo");

    // A volta da primeira semana sai do app: vira a frase, e "Não viajo" resolve num toque.
    const volta = emDias(ateDomingo + 4, 12).slice(0, 10);
    const { error } = await admin()
      .from("bookings")
      .delete()
      .eq("user_id", ana.id)
      .eq("locator", "TESTE0V");
    expect(error).toBeNull();
    await page.reload();
    await expect(titulo).toHaveText(`Falta a volta de ${ddmm(volta)}.`);
    await expect(frase.getByRole("link", { name: "Ver esse trecho" })).toHaveAttribute(
      "href",
      /^\/app\/trecho\/volta-/,
    );
    // Perto do voo e sem preço, o conselho é o ônibus (27/12/2026).
    await expect(frase).toContainText(/Vá de ônibus.*não vi preço nos seus horários\./);
    // "Precisa de você" não repete a mesma falta.
    await expect(page.getByText(/^Falta a volta para/)).toHaveCount(0);
    await expect(page.getByText(/^Falta trecho/)).toHaveCount(0);
    await conferirTela(page, info, "tudo-certo-2-falta");

    await gmail(ana, { last_sync_ok_at: new Date(Date.now() - 13 * 3_600_000).toISOString() });
    await page.reload();
    await expect(titulo).toHaveText(`Não sei da volta de ${ddmm(volta)}.`);
    await expect(frase).toContainText("Estou tentando de novo.");
    await conferirTela(page, info, "tudo-certo-3-nao-sei");

    await gmail(ana, { last_sync_ok_at: new Date().toISOString() });
    await page.reload();
    await frase.getByRole("button", { name: "Não viajo" }).click();
    await expect(titulo).toHaveText(/^Tudo certo até/);
    await expect(page.getByText(/^Falta trecho/)).toHaveCount(0);

    await gmail(ana, { status: "expired" });
    await page.reload();
    await expect(titulo).toHaveText("Não estou vendo seu e-mail.");
    await expect(frase.getByRole("link", { name: "Reconectar o Gmail" })).toBeVisible();
    await conferirTela(page, info, "tudo-certo-4-desconectado");
  } finally {
    await apagarPessoa(ana);
  }
});

test("A volta que passou sem compra continua em alerta até o Já voltei", async ({
  page,
  context,
  baseURL,
}, info) => {
  const beto = await novaPessoa("Beto");
  try {
    // Foi há três dias e costumava voltar ontem, qualquer que seja o dia do teste.
    const diaDaSemana = (n: number) => new Date(emDias(n, 12)).getUTCDay();
    await comRotina(beto, [diaDaSemana(-3), diaDaSemana(-1)]);
    await semearVoo(beto, {
      localizador: "TESTEI",
      origem: "SDU",
      destino: "CGH",
      partidaUtc: emDias(-3, 15),
    });
    await gmail(beto, { last_sync_ok_at: new Date().toISOString() });
    await entrar(context, beto, baseURL!);
    await page.goto("/app");

    const frase = page.locator("section[aria-labelledby=tudo-certo]");
    const titulo = frase.getByRole("heading");
    const ontem = emDias(-1, 12).slice(0, 10);
    await expect(titulo).toHaveText("Falta a sua volta.");
    await expect(frase).toContainText(`O dia ${ddmm(ontem)} passou e não vi a compra.`);
    await expect(frase.getByRole("link", { name: "Já comprei" })).toHaveAttribute(
      "href",
      "/app/nova?de=CGH&para=SDU",
    );
    await conferirTela(page, info, "tudo-certo-5-volta-passou");

    await frase.getByRole("button", { name: "Já voltei" }).click();
    await expect(page.getByText("Falta a sua volta.")).toHaveCount(0);
    await page.reload();
    await expect(titulo).toBeVisible();
    await expect(page.getByText("Falta a sua volta.")).toHaveCount(0);
  } finally {
    await apagarPessoa(beto);
  }
});
