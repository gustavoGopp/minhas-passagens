import { Suspense } from "react";
import { Esperando, Estado, LinkButton, SectionTitle } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { loadHolidayContext } from "@/lib/holidays/context";
import { listIntegrationsPublic } from "@/lib/integrations/repo";
import { fraseDoGoogleParado } from "@/lib/prices/google-parado";
import { situacaoDoGoogle } from "@/lib/prices/google-situacao";
import { proximosFeriadoes, sugerirFeriadoes } from "@/lib/prices/feriadoes";
import { linhaDoMonitor } from "@/lib/prices/lista";
import { erroDaChecagem } from "./erro-da-checagem";
import {
  listChecks,
  listMonitors,
  precosDasChecagens,
  type CheckRow,
  type MonitorRow,
} from "@/lib/prices/repo";
import { expandRule } from "@/lib/prices/rule";
import { ultimoPreco } from "@/lib/prices/ultimo-preco";
import { jaPassou } from "@/lib/prices/vencidos";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { FeriadoesCriados } from "./_lista/feriadoes-criados";
import { LinhaDeMonitor } from "./_lista/linha-de-monitor";
import { Sugestoes } from "./_lista/sugestoes";

export const metadata = { title: "Preços" };

type Params = Promise<{ feriadoes?: string }>;

/**
 * Preços (visual A3, docs/DESIGN.md): sugestões no alto ("Monitorar todos" os
 * feriadões) e a lista de monitores, cada um com a situação em palavras.
 */
export default function MonitorPage({ searchParams }: { searchParams: Params }) {
  return (
    <main className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Preços</h1>
        <LinkButton href="/app/monitor/novo" variant="secondary">
          + Novo monitor
        </LinkButton>
      </div>
      <Suspense fallback={<Esperando />}>
        <Monitores searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Monitores de feriadão recém-criados (do endereço), que ainda existem: a confirmação com "Desfazer". */
function recemCriados(param: string | undefined, monitors: MonitorRow[]) {
  const ids = (param ?? "").split(",").filter((id) => UUID.test(id));
  const achados = monitors.filter((m) => ids.includes(m.id) && m.kind === "holiday");
  if (!achados.length) return null;
  const semanal = achados.some((m) => m.frequency === "weekly");
  return {
    ids: achados.map((m) => m.id),
    nota: semanal ? "Checam toda segunda, para caber nas consultas grátis da fonte." : null,
  };
}

/** O preço da linha de cada monitor: uma leitura por monitor, das duas últimas checagens. */
async function precosDosMonitores(userId: string, monitors: MonitorRow[], checks: CheckRow[]) {
  const now = new Date().toISOString();
  const lidos = await Promise.all(
    monitors.map(async (m) => {
      const checagens = checks.filter((c) => c.monitor_id === m.id && !c.error).slice(0, 2);
      const precos = await precosDasChecagens(
        userId,
        checagens.map((c) => c.id),
      );
      return [m.id, ultimoPreco({ checagens, precos, origin: m.origin, now })] as const;
    }),
  );
  return new Map(lidos);
}

async function Monitores({ searchParams }: { searchParams: Params }) {
  const user = await getCurrentUser();
  const [monitors, integrations, ctx, params, parado] = await Promise.all([
    listMonitors(user.id),
    listIntegrationsPublic(user.id),
    loadHolidayContext(user.id, 52),
    searchParams,
    createSupabaseServerClient().then((supabase) => situacaoDoGoogle(supabase, user.id)),
  ]);
  const checks = await listChecks(
    user.id,
    monitors.map((m) => m.id),
  );
  const porMonitor = await precosDosMonitores(user.id, monitors, checks);
  const { holidays, today } = ctx;
  const chaves = new Set(integrations.map((i) => i.provider));
  const proximos = proximosFeriadoes(holidays, today);
  const criados = recemCriados(params.feriadoes, monitors);

  return (
    <>
      {criados ? <FeriadoesCriados ids={criados.ids} nota={criados.nota} /> : null}
      {parado ? (
        <Estado tom={parado.tipo === "chave" ? "problema" : "pendente"}>
          {fraseDoGoogleParado(parado)}
        </Estado>
      ) : null}
      <Sugestoes
        semChave={!chaves.has("travelpayouts")}
        feriadoes={sugerirFeriadoes({ monitors, holidays, today }) ? proximos : null}
      />
      <section aria-labelledby="monitores" className="flex flex-col gap-2">
        <SectionTitle id="monitores">Seus monitores</SectionTitle>
        {monitors.length ? (
          <ul className="divide-linha border-linha flex flex-col divide-y border-y">
            {monitors.map((m) => {
              const preco = porMonitor.get(m.id);
              const barato = preco?.maisBarato;
              const linha = linhaDoMonitor({
                monitor: { ...m, last_error: erroDaChecagem(m.last_error) },
                temChave: chaves.has(m.provider),
                datas: expandRule(m.rule, { today, horizonWeeks: m.horizon_weeks, holidays })
                  .length,
                jaPassou: jaPassou(m.rule, today),
                ultima: preco?.ultima ?? null,
                maisBarato: barato
                  ? {
                      data: barato.flight_date,
                      hora: barato.departs_local.slice(11, 16),
                      companhia: barato.airline,
                    }
                  : null,
                proximos,
              });
              return <LinhaDeMonitor key={m.id} id={m.id} linha={linha} />;
            })}
          </ul>
        ) : (
          <div className="border-linha flex flex-col items-start gap-3 border-y py-4">
            <p className="text-texto-forte">Nenhum monitor ainda.</p>
            <p className="text-apagado text-sm">
              Escolha uma rota e um preço-alvo; o app avisa quando a passagem chegar nele.
            </p>
            <LinkButton href="/app/monitor/novo">Criar o primeiro monitor</LinkButton>
          </div>
        )}
      </section>
    </>
  );
}
