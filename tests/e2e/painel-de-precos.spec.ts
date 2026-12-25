// Pedido do dono de 24/12: Preços tem de funcionar com muitos monitores ao mesmo tempo, e as
// telas de ajustes dizem, já em Mais, como cada coisa está.
import { expect, test } from "@playwright/test";
import {
  admin,
  apagarPessoa,
  conferirTela,
  emDias,
  entrar,
  novaPessoa,
  type Pessoa,
} from "./apoio";

const diaDaqui = (dias: number) => emDias(dias, 12).slice(0, 10);

interface Monitor {
  name: string | null;
  destino?: string;
  dias: number;
  /** Preço em centavos na última checagem; sem ele, nunca checou. */
  cents?: number;
  active?: boolean;
}

/** Cada monitor acompanha um dia só, com alvo de R$ 250 e margem de R$ 30. */
async function monitorar(p: Pessoa, monitores: Monitor[]) {
  const db = admin();
  const chave = await db.from("user_integrations").insert({
    user_id: p.id,
    provider: "travelpayouts",
    encrypted_key: "ficticia",
    key_hint: "teste",
  });
  if (chave.error) throw chave.error;
  const criados = await db
    .from("price_monitors")
    .insert(
      monitores.map((m) => ({
        user_id: p.id,
        name: m.name,
        kind: "dates",
        origin: "SDU",
        destination: m.destino ?? "CGH",
        rule: {
          kind: "dates",
          ranges: [{ start: diaDaqui(m.dias), end: diaDaqui(m.dias), from: "00:00", to: "23:59" }],
        },
        horizon_weeks: 26,
        target_cents: 25000,
        margin_cents: 3000,
        active: m.active ?? true,
        next_check_at: "2099-01-01T00:00:00Z",
      })),
    )
    .select("id");
  if (criados.error) throw criados.error;
  const checked_at = new Date(Date.now() - 2 * 3_600_000).toISOString();
  const comPreco = monitores.flatMap((m, i) =>
    m.cents ? [{ ...m, cents: m.cents, id: criados.data[i].id }] : [],
  );
  const checks = await db
    .from("price_checks")
    .insert(
      comPreco.map((m) => ({
        user_id: p.id,
        monitor_id: m.id,
        provider: "travelpayouts",
        checked_at,
        target_dates: 1,
        dates_matched: 1,
        min_price_cents: m.cents,
      })),
    )
    .select("id, monitor_id");
  if (checks.error) throw checks.error;
  const { error } = await db.from("price_observations").insert(
    comPreco.map((m) => ({
      user_id: p.id,
      monitor_id: m.id,
      check_id: checks.data.find((c) => c.monitor_id === m.id)?.id,
      provider: "travelpayouts",
      flight_date: diaDaqui(m.dias),
      departs_local: `${diaDaqui(m.dias)}T08:00`,
      airline: "G3",
      price_cents: m.cents,
      observed_at: checked_at,
    })),
  );
  if (error) throw error;
}

test("Preços com muitos monitores: placar que filtra, busca, por data e parados", async ({
  page,
  baseURL,
}, info) => {
  const p = await novaPessoa("Muitos");
  try {
    await monitorar(p, [
      { name: "Reunião", dias: 10, cents: 24000 },
      { name: "Aniversário", dias: 20, cents: 26000 },
      { name: "Congresso", dias: 30, cents: 40000 },
      { name: null, dias: 30, cents: 39000 },
      { name: "Festa", dias: 40, cents: 41000 },
      { name: "Visita", dias: 50, cents: 42000 },
      { name: "Curso", dias: 60, cents: 43000 },
      { name: "Praia", destino: "SSA", dias: 45, cents: 60000 },
      { name: "Férias", destino: "SSA", dias: 90 },
      { name: "Antigo", dias: 25, active: false },
    ]);
    await entrar(page.context(), p, baseURL!);
    await page.goto("/app/monitor");
    const placar = page.getByRole("navigation", { name: "Filtrar por situação" });
    await expect(placar.getByRole("link", { name: "1 no alvo" })).toBeVisible();
    await expect(placar.getByRole("link", { name: "1 perto" })).toBeVisible();
    await expect(placar.getByRole("link", { name: "6 acima" })).toBeVisible();
    await expect(placar.getByRole("link", { name: "1 sem preço" })).toBeVisible();
    await expect(placar.getByRole("link", { name: "1 parado" })).toBeVisible();

    // O que está no alvo sobe e não se repete na rota; a rota mostra 4 e abre o resto.
    await expect(page.getByRole("link", { name: /Reunião/ })).toHaveCount(1);
    await expect(page.getByRole("link", { name: /Aniversário.*R\$\s260/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /Curso/ })).toBeHidden();
    await expect(page.getByText("Antigo")).toHaveCount(0);
    await conferirTela(page, info, "precos-muitos-por-rota");
    await page.getByText(/^Ver os outros 2/).click();
    await expect(page.getByRole("link", { name: /Curso/ })).toBeVisible();

    // Tocar no número filtra; tocar de novo volta.
    await placar.getByRole("link", { name: "1 perto" }).click();
    await expect(page).toHaveURL(/ver=perto/);
    await expect(page.getByRole("link", { name: /Reunião/ })).toHaveCount(0);
    await expect(page.getByRole("link", { name: /Aniversário/ })).toBeVisible();
    await placar.getByRole("link", { name: "1 perto" }).click();
    await expect(page.getByRole("link", { name: /Reunião/ })).toBeVisible();

    // A busca aceita cidade sem acento e diz quando não acha.
    const busca = page.getByRole("searchbox");
    await busca.fill("salvador");
    await busca.press("Enter");
    await expect(page.getByRole("link", { name: /Praia/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /Reunião/ })).toHaveCount(0);

    // Busca com uma situação ligada: diz em qual procurou e oferece todas.
    await page.goto("/app/monitor?ver=perto&q=salvador");
    await expect(page.getByText("Nada encontrado para “salvador” em “perto”.")).toBeVisible();
    await page.getByRole("link", { name: "Buscar em todas as situações" }).click();
    await expect(page.getByRole("link", { name: /Praia/ })).toBeVisible();

    // Por data: dois monitores no mesmo dia e rota viram uma linha, a mais barata.
    await page.goto("/app/monitor?por=data");
    await expect(placar.getByRole("link", { name: "5 dias acima" })).toBeVisible();
    await expect(page.getByRole("link", { name: /R\$\s390/ })).toHaveCount(1);
    await expect(page.getByRole("link", { name: /R\$\s400/ })).toHaveCount(0);
    await expect(placar.getByRole("link", { name: "1 dia no alvo" })).toBeVisible();
    await conferirTela(page, info, "precos-muitos-por-data");

    await page.goto("/app/monitor");
    await page.getByRole("link", { name: /^Ver o monitor parado/ }).click();
    await expect(page.getByRole("link", { name: /Antigo/ })).toBeVisible();
    await conferirTela(page, info, "precos-muitos-parados");
  } finally {
    await apagarPessoa(p);
  }
});

test("Mais diz como cada ajuste está, e o Perfil desenha o silêncio", async ({
  page,
  baseURL,
}, info) => {
  const p = await novaPessoa("Ajustes");
  try {
    const { error } = await admin()
      .from("profiles")
      .update({ home_city: "São Paulo", quiet_hours_start: "22:30", quiet_hours_end: "06:00" })
      .eq("id", p.id);
    if (error) throw error;
    await entrar(page.context(), p, baseURL!);
    await page.goto("/app/conta");
    await expect(
      page.getByRole("link", { name: /Notificações.*Nenhum aviso chega agora/ }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: /Perfil.*São Paulo, silêncio das 22h30 às 6h/ }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: /Integrações.*Gmail não conectado/ }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: /Créditos.*Nenhum crédito/ })).toBeVisible();
    await conferirTela(page, info, "mais-com-situacao");

    await page.getByRole("link", { name: /Perfil/ }).click();
    const faixas = page.locator("[data-silencio]");
    await expect(faixas).toHaveCount(2);
    // Do meio-dia às 14h o silêncio cabe num dia só: uma faixa.
    await page.getByLabel("Começa às").fill("12:00");
    await page.getByLabel("Termina às").fill("14:00");
    await expect(faixas).toHaveCount(1);
    await page.getByRole("checkbox", { name: /Pontos facultativos/ }).uncheck();
    await page.getByRole("button", { name: "Salvar" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Perfil salvo." })).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Começa às")).toHaveValue("12:00");
    await expect(page.getByRole("checkbox", { name: /Pontos facultativos/ })).not.toBeChecked();
  } finally {
    await apagarPessoa(p);
  }
});
