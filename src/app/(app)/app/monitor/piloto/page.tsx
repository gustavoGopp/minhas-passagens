import Link from "next/link";
import { Suspense } from "react";
import { Esperando, acaoDeLinha, SectionTitle, Voltar } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { NEAR_DAYS, SERPAPI_MONTHLY_CAP } from "@/lib/prices/hybrid";
import { pilotComparison } from "@/lib/prices/repo";
import { listIntegrationsPublic } from "@/lib/integrations/repo";
import { PilotRunner } from "./pilot-runner";

export const metadata = { title: "Piloto de preços" };

/**
 * Piloto de preços (docs/DESIGN.md): caminho de volta, as comparações em
 * seções com tabela de números e "Rodar piloto" como único botão cheio.
 */
export default function PilotoPage() {
  return (
    <main className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <Voltar href="/app/monitor">Preços</Voltar>
        <h1 className="font-placa text-3xl font-bold">Piloto de preços</h1>
        <p className="text-texto-medio">
          Mostra de onde vêm os preços da ponte aérea Rio ↔ São Paulo. Todo dia, o Google Flights
          procura nas suas datas de 2 a 5 meses à frente e em uma viagem dos próximos 60 dias que
          tem ônibus ou ainda falta comprar; nas outras datas, vale a fonte grátis de sempre.
        </p>
        <details className="group">
          <summary className="text-texto-medio flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-medium">
            <span aria-hidden className="text-apagado transition-transform group-open:rotate-90">
              ›
            </span>
            Detalhes
          </summary>
          <div className="text-texto-medio flex flex-col gap-2 pb-2 text-sm">
            <p>
              Google Flights pela SerpApi, com a sua chave, dentro do plano grátis. Todo dia, uma
              busca de calendário por rota, de 60 a 150 dias à frente, e até 4 buscas por data nas
              datas mais baratas que te interessam, pulando as datas em que você já tem passagem. No
              dia em que há uma viagem próxima a olhar, ela usa até 2 buscas e as distantes, até 3.
              Nessas datas, o preço, o aviso e o link são os do Google.
            </p>
            <p>
              Teto de {SERPAPI_MONTHLY_CAP} buscas por mês. Sem cota, o Google pausa e o
              Travelpayouts segue.
            </p>
            <p>
              O teste manual, mais abaixo, consulta o Travelpayouts (mercados “br” e padrão), que só
              devolve preços vistos por usuários do Aviasales nas últimas 48 horas.
            </p>
          </div>
        </details>
      </div>
      <Suspense fallback={<Esperando />}>
        <SerpComparison />
      </Suspense>
      <PilotRunner />
    </main>
  );
}

const pct = (n: number, d: number) => (d ? `${Math.round((100 * n) / d)}%` : "—");

/** Histórico do piloto antigo (Google Flights × Travelpayouts nas próximas 2 semanas). */
async function SerpComparison() {
  const user = await getCurrentUser();
  const [cmp, hasKey] = await Promise.all([
    pilotComparison(user.id),
    listIntegrationsPublic(user.id).then((list) => list.some((i) => i.provider === "serpapi")),
  ]);
  return (
    <section aria-labelledby="serpapi" className="flex flex-col gap-3">
      <SectionTitle id="serpapi">Google Flights × fonte grátis</SectionTitle>
      <p className="text-texto-medio">
        Histórico do teste anterior, que olhava só as próximas {NEAR_DAYS / 7} semanas: em quantas
        datas cada fonte achou voo no seu horário, nos últimos 7 dias. Ele foi desligado; a tabela
        se esvazia com o tempo.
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
        <p className="text-texto-medio">Nenhuma comparação nos últimos 7 dias.</p>
      )}
      <p className="text-apagado text-sm">
        Buscas no Google Flights neste mês: {cmp.serpUsedThisMonth} de {SERPAPI_MONTHLY_CAP} (o
        plano grátis tem 250; o app para antes e nunca passa para o pago).
        {cmp.skipped.length ? ` Pulado nos últimos dias: ${cmp.skipped.join(", ")}.` : ""}
      </p>
    </section>
  );
}
