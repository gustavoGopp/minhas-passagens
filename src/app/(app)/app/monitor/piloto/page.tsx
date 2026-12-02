import Link from "next/link";
import { Suspense } from "react";
import { acaoDeLinha, SectionTitle, Voltar } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { NEAR_DAYS, SERPAPI_MONTHLY_CAP } from "@/lib/prices/hybrid";
import { pilotComparison } from "@/lib/prices/repo";
import { listIntegrationsPublic } from "@/lib/integrations/repo";
import { PilotRunner } from "./pilot-runner";

export const metadata = { title: "Piloto de preços" };

/**
 * Piloto de preços (visual A3, docs/DESIGN.md): caminho de volta, as comparações em
 * seções com tabela de números e "Rodar piloto" como único botão cheio.
 */
export default function PilotoPage() {
  return (
    <main className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <Voltar href="/app/monitor">Preços</Voltar>
        <h1 className="text-2xl font-semibold tracking-tight">Piloto de preços</h1>
        <p className="text-texto-medio">
          Compara as fontes de preço da ponte aérea SDU ↔ CGH nas suas janelas de horário. Mais
          abaixo, o teste manual do Travelpayouts (mercados “br” e padrão), que só devolve preços
          vistos por usuários do Aviasales nas últimas 48 horas. Gratuito, usa a sua chave.
        </p>
      </div>
      <Suspense fallback={<p className="text-apagado text-sm">Carregando…</p>}>
        <SerpComparison />
      </Suspense>
      <PilotRunner />
    </main>
  );
}

const pct = (n: number, d: number) => (d ? `${Math.round((100 * n) / d)}%` : "—");

/** Piloto híbrido: Google Flights (SerpApi) × Travelpayouts nas mesmas datas próximas. */
async function SerpComparison() {
  const user = await getCurrentUser();
  const [cmp, hasKey] = await Promise.all([
    pilotComparison(user.id),
    listIntegrationsPublic(user.id).then((list) => list.some((i) => i.provider === "serpapi")),
  ]);
  return (
    <section aria-labelledby="serpapi" className="flex flex-col gap-3">
      <SectionTitle id="serpapi">Google Flights (SerpApi) × Travelpayouts</SectionTitle>
      <p className="text-texto-medio">
        Nas próximas {NEAR_DAYS / 7} semanas, cada checagem também consulta o Google Flights pela
        SerpApi, com a sua chave, dentro do plano grátis. As semanas mais distantes continuam no
        Travelpayouts. A tabela compara as datas com voo dentro da sua janela de horário, nas mesmas
        datas, nos últimos 7 dias.
      </p>
      {!hasKey ? (
        <div className="flex flex-col items-start">
          <p className="text-texto-medio">
            Para ligar, crie uma conta grátis em serpapi.com e cole a chave em Integrações.
          </p>
          <Link className={acaoDeLinha} href="/app/integracoes">
            Cadastrar em Integrações <span aria-hidden>›</span>
          </Link>
        </div>
      ) : cmp.rows.length ? (
        <table className="w-full text-sm tabular-nums">
          <thead className="text-apagado text-left">
            <tr>
              <th className="py-1 font-medium">Rota</th>
              <th className="py-1 font-medium">Datas</th>
              <th className="py-1 font-medium">Google Flights</th>
              <th className="py-1 font-medium">Travelpayouts</th>
            </tr>
          </thead>
          <tbody>
            {cmp.rows.map((r) => (
              <tr key={r.route} className="border-linha border-t">
                <td className="py-1">{r.route}</td>
                <td className="py-1">{r.nearDates}</td>
                <td className="py-1 font-medium">{pct(r.serpInWindow, r.nearDates)}</td>
                <td className="py-1">{pct(r.tpInWindow, r.nearDates)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="text-texto-medio">
          A primeira comparação aparece depois da próxima checagem diária (7h) ou de “Verificar
          agora” num monitor.
        </p>
      )}
      <p className="text-apagado text-sm">
        Buscas da SerpApi neste mês: {cmp.serpUsedThisMonth} de {SERPAPI_MONTHLY_CAP} (o plano
        grátis tem 250; o app para antes e nunca passa para o pago).
        {cmp.skipped.length ? ` Pulado nos últimos dias: ${cmp.skipped.join(", ")}.` : ""}
      </p>
    </section>
  );
}
