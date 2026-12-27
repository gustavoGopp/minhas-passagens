// Oitava entrega: Preços só fala de voo que ainda vai sair, e "Subiu" ou "Caiu" compara a
// mesma data (issue 133).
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
const TODO_DIA = { from: "00:00", to: "23:59" };

async function monitorDeDatas(p: Pessoa, name: string, dias: number[], active = true) {
  const { data, error } = await admin()
    .from("price_monitors")
    .insert({
      user_id: p.id,
      name,
      kind: "dates",
      origin: "SDU",
      destination: "CGH",
      rule: {
        kind: "dates",
        ranges: dias.map((d) => ({ start: diaDaqui(d), end: diaDaqui(d), ...TODO_DIA })),
      },
      target_cents: 25000,
      active,
    })
    .select("id")
    .single();
  if (error) throw error;
  return String(data.id);
}

/** Uma checagem feita há `horas`, com um preço por data (dias a partir de hoje). */
async function checar(p: Pessoa, monitor: string, horas: number, precos: [number, number][]) {
  const checked_at = new Date(Date.now() - horas * 3_600_000).toISOString();
  const check = await admin()
    .from("price_checks")
    .insert({
      user_id: p.id,
      monitor_id: monitor,
      provider: "travelpayouts",
      checked_at,
      target_dates: precos.length,
      dates_matched: precos.length,
      min_price_cents: Math.min(...precos.map(([, cents]) => cents)),
    })
    .select("id")
    .single();
  if (check.error) throw check.error;
  const { error } = await admin()
    .from("price_observations")
    .insert(
      precos.map(([dias, price_cents]) => ({
        user_id: p.id,
        monitor_id: monitor,
        check_id: check.data.id,
        provider: "travelpayouts",
        flight_date: diaDaqui(dias),
        departs_local: `${diaDaqui(dias)}T08:00`,
        airline: "G3",
        price_cents,
        observed_at: checked_at,
      })),
    );
  if (error) throw error;
}

test("Preços: sem voo que já partiu, sem 'Subiu' falso e com datas passadas à vista", async ({
  page,
  context,
  baseURL,
}, info) => {
  const ana = await novaPessoa("Ana");
  try {
    const chave = await admin().from("user_integrations").insert({
      user_id: ana.id,
      provider: "travelpayouts",
      encrypted_key: "ficticia",
      key_hint: "teste",
    });
    if (chave.error) throw chave.error;
    const semMudanca = await monitorDeDatas(ana, "Sem mudança", [-1, 10]);
    await checar(ana, semMudanca, 48, [
      [-1, 19900],
      [10, 26400],
    ]);
    await checar(ana, semMudanca, 24, [
      [-1, 18900],
      [10, 26400],
    ]);
    const caiu = await monitorDeDatas(ana, "Caiu de verdade", [12]);
    await checar(ana, caiu, 48, [[12, 31000]]);
    await checar(ana, caiu, 24, [[12, 23900]]);
    const passou = await monitorDeDatas(ana, "Feriadão que passou", [-20], false);
    const doFeriadao = await admin()
      .from("price_monitors")
      .update({ long_weekend: diaDaqui(-20) })
      .eq("id", passou);
    if (doFeriadao.error) throw doFeriadao.error;

    await entrar(context, ana, baseURL!);
    await page.goto("/app/monitor");
    const linha = (nome: string) => page.getByRole("listitem").filter({ hasText: nome });
    await expect(linha("Sem mudança")).toContainText("R$ 264");
    await expect(linha("Sem mudança")).not.toContainText(/Subiu|Caiu/);
    await expect(linha("Caiu de verdade")).toContainText("Caiu de R$ 310.");
    await page.getByText("Ver 1 parada").click();
    await expect(linha("Feriadão que passou")).toContainText("As datas já passaram");
    await conferirTela(page, info, "precos-certos-1-lista");

    await page.goto(`/app/monitor/${semMudanca}`);
    await expect(page.getByRole("main")).toContainText("R$ 264");
    // O histórico de checagens guarda "R$ 189,00"; os preços de agora, não.
    await expect(page.getByText(/^R\$\s189$/)).toHaveCount(0);
    await conferirTela(page, info, "precos-certos-2-monitor");

    // Trocar as datas do que passou religa o monitor.
    await page.goto(`/app/monitor/${passou}`);
    await expect(page.getByRole("button", { name: "Retomar" })).toHaveCount(0);
    await conferirTela(page, info, "precos-certos-3-passou");
    await page.getByRole("link", { name: "Editar" }).click();
    const datas = page.locator('input[type="date"]');
    await expect(datas.first()).toBeVisible();
    for (const campo of await datas.all()) await campo.fill(diaDaqui(15));
    await page.getByRole("button", { name: "Salvar" }).click();
    await expect(page.getByText("Monitor salvo.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Pausar" })).toBeVisible();
    const salvo = await admin()
      .from("price_monitors")
      .select("active, long_weekend")
      .eq("id", passou)
      .single();
    expect(salvo.data).toEqual({ active: true, long_weekend: null });
  } finally {
    await apagarPessoa(ana);
  }
});
