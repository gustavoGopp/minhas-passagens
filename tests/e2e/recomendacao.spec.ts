// O preço comparado com o histórico, a pergunta do teto e o dinheiro economizado (regras
// aprovadas pelo dono em 26/12/2026), nas telas. O Google é de mentira.
import { expect, test } from "@playwright/test";
import { encryptSecret, secretContext } from "../../src/lib/crypto/byok";
import { getHolidays } from "../../src/lib/holidays";
import { nearHolidayDates } from "../../src/lib/prices/alerts";
import { admin, apagarPessoa, conferirTela, emDias, entrar, novaPessoa, semearVoo } from "./apoio";

const dia = (n: number) => emDias(n, 12).slice(0, 10);
const ano = Number(dia(0).slice(0, 4));
const feriados = [ano, ano + 1].flatMap((a) => getHolidays(a, { uf: "RJ" }));
/** Doze datas a mais de 60 dias, longe de feriado. */
const datas = Array.from({ length: 80 }, (_, i) => dia(95 + i))
  .filter((d) => !nearHolidayDates([d], feriados, 3).size)
  .slice(0, 12);

test("Recomendação: a lista, o monitor, a compra, a pergunta do teto e a economia", async ({
  page,
  context,
  baseURL,
}, info) => {
  const ana = await novaPessoa("Ana");
  const db = admin();
  try {
    const todoDia = Array.from({ length: 7 }, (_, weekday) => ({
      weekday,
      from: "05:00",
      to: "08:00",
    }));
    const m = await db
      .from("price_monitors")
      .insert({
        user_id: ana.id,
        name: "Ponte",
        kind: "weekly",
        origin: "SDU",
        destination: "CGH",
        rule: { kind: "weekly", slots: todoDia },
        horizon_weeks: 26,
        target_cents: 25000,
        margin_cents: 1000,
        next_check_at: emDias(30, 9),
      })
      .select("id")
      .single();
    if (m.error) throw m.error;
    const chaves = await db.from("user_integrations").insert([
      {
        user_id: ana.id,
        provider: "travelpayouts",
        encrypted_key: "ficticia",
        key_hint: "teste",
      },
      {
        user_id: ana.id,
        provider: "serpapi",
        encrypted_key: encryptSecret(
          "chave-ficticia",
          process.env.BYOK_MASTER_KEY!,
          secretContext(ana.id, "serpapi"),
        ),
        key_hint: "teste",
      },
    ]);
    if (chaves.error) throw chaves.error;
    // De R$ 275 a R$ 385: nenhum cabe no teto de R$ 260; o meio é R$ 325.
    const historico = await db.from("google_do_dia").insert(
      datas.map((flight_date, i) => ({
        user_id: ana.id,
        origin: "SDU",
        destination: "CGH",
        flight_date,
        visto_em: dia(i ? -i : -30),
        voos: [{ hora: "07:10", cia: "G3", centavos: 27500 + i * 1000, paradas: 0 }],
      })),
    );
    if (historico.error) throw historico.error;
    const checagem = await db
      .from("price_checks")
      .insert({
        user_id: ana.id,
        monitor_id: m.data.id,
        provider: "serpapi",
        target_dates: 12,
        dates_matched: 1,
        min_price_cents: 27500,
      })
      .select("id")
      .single();
    if (checagem.error) throw checagem.error;
    const visto = await db.from("price_observations").insert({
      user_id: ana.id,
      monitor_id: m.data.id,
      check_id: checagem.data.id,
      provider: "serpapi",
      origin: "SDU",
      destination: "CGH",
      flight_date: datas[0],
      departs_local: `${datas[0]}T07:10`,
      airline: "G3",
      flight_number: "G3 1001",
      price_cents: 27500,
    });
    if (visto.error) throw visto.error;
    await semearVoo(ana, {
      localizador: "TESTEE",
      origem: "SDU",
      destino: "CGH",
      partidaUtc: `${datas[5]}T10:10:00Z`,
    });
    const compra = await db
      .from("bookings")
      .update({ amount_cents: 30000, currency: "BRL", channel: "airline", purchased_on: dia(0) })
      .eq("user_id", ana.id);
    if (compra.error) throw compra.error;

    await entrar(context, ana, baseURL!);
    const barato = /Barato para este trecho, mas R\$\s15 acima do seu teto\./;
    // O monitor é a ida da rotina: a opinião fica na tela do trecho que falta.
    const abrirTrecho = async () => {
      await page.goto(`/app/viagens?dia=${datas[0]}`);
      await page.locator('a[href*="/app/trecho/ida-"]').filter({ visible: true }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Falta a ida" })).toBeVisible();
    };
    await abrirTrecho();
    await expect(page.getByRole("main").filter({ visible: true })).toContainText(barato);
    await expect(page.getByText(/Comparei com 13 preços de 12 datas/)).toBeVisible();
    // Quanto passou do teto aparece uma vez só, na opinião.
    await expect(page.getByText(/acima do (seu )?teto/)).toHaveCount(1);
    await conferirTela(page, info, "recomendacao-trecho");

    await page.goto("/app/viagens");
    const pergunta = page.getByRole("form", { name: "Teto de Rio para São Paulo" });
    await expect(pergunta).toContainText("Quer outro teto só para este trecho?");
    await conferirTela(page, info, "recomendacao-lista");

    await page.goto(`/app/monitor/${m.data.id}`);
    await expect(page.getByRole("main")).toContainText(barato);
    await expect(page.getByText(/Comparei com 13 preços de 12 datas/)).toBeVisible();
    await conferirTela(page, info, "recomendacao-monitor");

    await page.goto(
      `/app/comprar?de=SDU&para=CGH&dia=${datas[0]}&hora=07:10&voo=G31001&visto=27500&monitor=${m.data.id}`,
    );
    await expect(page.getByRole("main")).toContainText(barato);
    await conferirTela(page, info, "recomendacao-comprar");

    await page.goto("/app/gastos");
    const economia = page.getByRole("region", { name: /Você economizou R\$\s\d+ em/ });
    await economia.getByText("Ver a conta").click();
    await expect(economia).toContainText(/SDU → CGH.*Economizou R\$\s\d+\./);
    await conferirTela(page, info, "recomendacao-gastos");

    // O teto só muda com o toque, e a pergunta não volta.
    await page.goto("/app/viagens");
    await pergunta.getByRole("button", { name: /^Mudar para/ }).click();
    await expect(page.getByText(/^Teto de Rio → São Paulo agora é R\$\s295\.$/)).toBeVisible();
    await expect(pergunta).toHaveCount(0);
    await abrirTrecho();
    await expect(page.getByRole("main").filter({ visible: true })).toContainText(
      "Barato. Igual ao menor que já vi. Compre.",
    );
  } finally {
    await apagarPessoa(ana);
  }
});
