import { Suspense } from "react";
import { bloco, lista, Esperando, Estado, LinkButton, SectionTitle } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { loadHolidayContext } from "@/lib/holidays/context";
import { listIntegrationsPublic } from "@/lib/integrations/repo";
import { fraseDoGoogleParado } from "@/lib/prices/google-parado";
import { situacaoDoGoogle } from "@/lib/prices/google-situacao";
import { carregarComparador, perguntasDoTeto } from "@/lib/prices/historico";
import { proximosFeriadoes, sugerirFeriadoes } from "@/lib/prices/feriadoes";
import { listChecks, listMonitors, type MonitorRow } from "@/lib/prices/repo";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { filtroDoEndereco, POUCOS_MONITORES } from "@/lib/prices/painel";
import { monitoresNaTela, type MonitorNaTela } from "./_lista/dados";
import { FeriadoesCriados } from "./_lista/feriadoes-criados";
import { LinhaDeMonitor } from "./_lista/linha-de-monitor";
import { Painel } from "./_lista/painel";
import { PerguntasDoTeto } from "./_lista/pergunta-do-teto";
import { Sugestoes } from "./_lista/sugestoes";

export const metadata = { title: "Preços" };

type Params = Promise<{ feriadoes?: string; ver?: string; por?: string; q?: string }>;

/**
 * Preços (docs/DESIGN.md): com poucos monitores, um por um, com gráfico; com muitos, o
 * painel com placar, busca e linhas curtas. Embaixo, a sugestão dos feriadões.
 */
export default function MonitorPage({ searchParams }: { searchParams: Params }) {
  return (
    <main className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-placa text-3xl font-bold">Preços</h1>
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

async function Monitores({ searchParams }: { searchParams: Params }) {
  const user = await getCurrentUser();
  const [monitors, integrations, ctx, params, parado] = await Promise.all([
    listMonitors(user.id),
    listIntegrationsPublic(user.id),
    loadHolidayContext(user.id, 52),
    searchParams,
    createSupabaseServerClient().then((supabase) => situacaoDoGoogle(supabase, user.id)),
  ]);
  const supabase = await createSupabaseServerClient();
  const [checks, comparador] = await Promise.all([
    listChecks(
      user.id,
      monitors.map((m) => m.id),
    ),
    carregarComparador(supabase, user.id, { monitores: monitors, ctx }),
  ]);
  const { holidays, today } = ctx;
  const chaves = new Set<string>(integrations.map((i) => i.provider));
  const naTela = await monitoresNaTela({
    userId: user.id,
    monitors,
    checks,
    chaves,
    ctx,
    comparador,
  });
  const perguntas = comparador
    ? await perguntasDoTeto(supabase, user.id, { monitores: monitors, ctx, comparador })
    : [];
  const criados = recemCriados(params.feriadoes, monitors);

  const semChave = !chaves.has("travelpayouts");
  const sugestoes = (
    <Sugestoes
      semChave={semChave}
      feriadoes={
        sugerirFeriadoes({ monitors, holidays, today }) ? proximosFeriadoes(holidays, today) : null
      }
    />
  );
  // Sem chave nada funciona: vem antes. Só o convite dos feriadões fica embaixo da lista.
  const emCima = semChave || !monitors.length;

  return (
    <>
      {criados ? <FeriadoesCriados ids={criados.ids} nota={criados.nota} /> : null}
      {parado ? (
        <Estado tom={parado.tipo === "chave" ? "problema" : "pendente"}>
          {fraseDoGoogleParado(parado)}
        </Estado>
      ) : null}
      {emCima ? sugestoes : null}
      <PerguntasDoTeto perguntas={perguntas} />
      {naTela.length > POUCOS_MONITORES ? (
        <Painel monitores={naTela} filtro={filtroDoEndereco(params)} />
      ) : (
        <UmPorUm monitores={naTela} />
      )}
      {emCima ? null : sugestoes}
    </>
  );
}

/** Poucos monitores: cada um com o preço grande e o gráfico. */
function UmPorUm({ monitores }: { monitores: MonitorNaTela[] }) {
  return (
    <section aria-labelledby="monitores" className="flex flex-col gap-2">
      <SectionTitle id="monitores">Seus monitores</SectionTitle>
      {monitores.length ? (
        <ul className={lista}>
          {monitores.map((m) => (
            <LinhaDeMonitor
              key={m.id}
              id={m.id}
              linha={m.linha}
              historico={m.historico}
              alvo={m.alvoCents}
              opiniao={m.opiniao}
            />
          ))}
        </ul>
      ) : (
        <div className={`${bloco} flex flex-col items-start gap-3`}>
          <p className="text-texto-forte">Nenhum monitor ainda.</p>
          <p className="text-apagado text-sm">
            Escolha uma rota e um preço-alvo; o app avisa quando a passagem chegar nele.
          </p>
          <LinkButton href="/app/monitor/novo">Criar o primeiro monitor</LinkButton>
        </div>
      )}
    </section>
  );
}
