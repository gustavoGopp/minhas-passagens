import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AvisoDoEndereco } from "@/components/aviso-do-endereco";
import { PendingButton } from "@/components/pending-button";
import { PriceChart } from "@/components/price-chart";
import {
  acaoDeLinha,
  acaoDePerigo,
  bloco,
  button,
  Esperando,
  Estado,
  LinkButton,
  SectionTitle,
  Voltar,
} from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import {
  daBuscaParaOFormulario,
  linhaDaBusca,
  rotaDaBusca,
  sugestoesDeAeroporto,
} from "@/lib/pessoas/busca";
import { dePessoa, listarBuscas, type BuscaDePessoa } from "@/lib/pessoas/repo";
import { reaisCurtos } from "@/lib/prices/lista";
import { getMonitor, listChecks } from "@/lib/prices/repo";
import { chartSeries } from "@/lib/prices/trend";
import { jaPassou } from "@/lib/prices/vencidos";
import { getProfile } from "@/lib/profiles/repo";
import { DEFAULT_TZ } from "@/lib/trips/draft";
import { utcToLocal } from "@/lib/trips/time";
import { erroDaChecagem } from "../../monitor/erro-da-checagem";
import { CheckNowButton } from "../../monitor/_detalhe/check-now-button";
import { PrecosPorData } from "../../monitor/_detalhe/_partes/precos";
import { precosPorData } from "../../monitor/_detalhe/precos-por-data";
import { apagarBuscaAction, compradaAction } from "../actions";
import { FormularioDeBusca } from "../_partes/formulario";
import { COR } from "../_partes/linha";

export const metadata = { title: "Busca" };

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** Uma busca para outra pessoa: o preço de agora, comprar, e dizer que já comprou. */
export default function BuscaPage(props: Props) {
  return (
    <main className="flex flex-col gap-6">
      <Suspense fallback={<Esperando />}>
        <Busca {...props} />
      </Suspense>
    </main>
  );
}

async function Busca({ params, searchParams }: Props) {
  const [{ id }, { editar }] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const user = await getCurrentUser();
  const busca = await getMonitor(user.id, id);
  if (!dePessoa(busca)) notFound();
  // A comprada não se edita: "Voltar a olhar" vem antes.
  if (editar && !busca.comprada_em) return <Editar userId={user.id} busca={busca} />;
  return (
    <>
      <Voltar solto href="/app/pessoas">
        Pessoas
      </Voltar>
      <AvisoDoEndereco busca={searchParams} tipo="busca" parametro="salvo" />
      <Detalhe userId={user.id} busca={busca} />
    </>
  );
}

async function Editar({ userId, busca }: { userId: string; busca: BuscaDePessoa }) {
  const buscas = await listarBuscas(userId);
  return (
    <>
      <Voltar solto href={`/app/pessoas/${busca.id}`}>
        {rotaDaBusca(busca)}
      </Voltar>
      <h1 className="font-placa text-3xl font-bold">Editar busca</h1>
      <FormularioDeBusca
        id={busca.id}
        inicial={daBuscaParaOFormulario(busca)}
        nomes={[...new Set(buscas.map((b) => b.para))]}
        aeroportos={sugestoesDeAeroporto()}
      />
    </>
  );
}

async function Detalhe({ userId, busca }: { userId: string; busca: BuscaDePessoa }) {
  const { id } = busca;
  const now = new Date().toISOString();
  const [checks, perfil] = await Promise.all([listChecks(userId, [id], 90), getProfile(userId)]);
  const hoje = utcToLocal(now, perfil?.timezone || DEFAULT_TZ).slice(0, 10);
  const precos = await precosPorData(
    userId,
    busca,
    busca.last_checked_at ? checks.find((c) => !c.error)?.id : undefined,
    now,
  );
  const barato = [...precos].sort((a, b) => a.o.price_cents - b.o.price_cents)[0];
  const linha = linhaDaBusca({
    busca,
    preco: barato
      ? {
          cents: barato.o.price_cents,
          data: barato.o.flight_date,
          hora: barato.o.departs_local.slice(11, 16),
          companhia: barato.o.airline,
        }
      : null,
    hoje,
  });
  const { tipo } = linha.estado;
  const aberta = tipo !== "encerrada";
  const passou = jaPassou(busca.rule, hoje);
  return (
    <>
      <header className="flex flex-col gap-1">
        <h1 className="font-placa text-3xl font-bold">{linha.titulo}</h1>
        <p className="text-apagado">Para {busca.para}</p>
      </header>
      <section aria-label="Preço de agora" className={`${bloco} flex flex-col gap-3`}>
        <p className="text-texto-forte">{linha.quando}</p>
        {linha.preco ? (
          <p className="font-placa text-texto-forte text-6xl leading-none font-bold tabular-nums">
            {linha.preco}
          </p>
        ) : null}
        <div className="flex flex-col">
          {tipo === "falhou" ? (
            <Estado tom="problema">{erroDaChecagem(busca.last_error)}</Estado>
          ) : (
            <p className={COR[tipo]}>{linha.estado.texto}</p>
          )}
          <p className="text-apagado text-sm">
            Avisa até {reaisCurtos(busca.target_cents)}, por pessoa
          </p>
        </div>
        {linha.preco && barato ? <Comprar precoDoDia={barato} /> : null}
        {aberta ? (
          <Comprada id={id} valor={true} texto="Já comprei" />
        ) : passou ? null : (
          <Comprada id={id} valor={false} texto="Voltar a olhar" />
        )}
      </section>
      {busca.comprada_em ? null : (
        <div className="flex flex-wrap items-start gap-2">
          {aberta ? <CheckNowButton id={id} /> : null}
          <LinkButton href={`/app/pessoas/${id}?editar=1`} variant="secondary">
            Editar
          </LinkButton>
        </div>
      )}
      {aberta && precos.length > 1 ? (
        <PrecosPorData precos={precos} alvo={busca.target_cents} />
      ) : null}
      <section aria-labelledby="historico" className="flex flex-col gap-2">
        <SectionTitle id="historico">Como o preço andou</SectionTitle>
        <PriceChart points={chartSeries(checks)} targetCents={busca.target_cents} />
      </section>
      <form action={apagarBuscaAction} className="border-linha border-t pt-2">
        <input type="hidden" name="id" value={id} />
        <PendingButton
          className={acaoDePerigo}
          pendingLabel="Apagando…"
          confirm="Apagar esta busca e os preços que ela guardou? Não dá para desfazer."
        >
          Apagar
        </PendingButton>
      </form>
    </>
  );
}

/** Abre a conferência do preço de agora; sem o número do voo, a busca do dia no Google. */
function Comprar({
  precoDoDia: { comprar, url },
}: {
  precoDoDia: { comprar: string | null; url: string };
}) {
  if (comprar) return <LinkButton href={comprar}>Comprar</LinkButton>;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className={button.primary}>
      Ver onde comprar <span aria-hidden="true">↗</span>
      <span className="sr-only"> (abre em nova aba)</span>
    </a>
  );
}

function Comprada({ id, valor, texto }: { id: string; valor: boolean; texto: string }) {
  return (
    <form action={compradaAction}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="comprada" value={String(valor)} />
      <PendingButton className={acaoDeLinha} pendingLabel="Salvando…">
        {texto}
      </PendingButton>
    </form>
  );
}
