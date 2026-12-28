import Link from "next/link";
import { Suspense } from "react";
import { Abas } from "@/components/abas";
import { AvisoDoEndereco } from "@/components/aviso-do-endereco";
import { acaoDeLinha, bloco, Esperando, Estado, LinkButton, Voltar } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { registrarFalha } from "@/lib/falhas";
import { loadHolidayContext } from "@/lib/holidays/context";
import { listIntegrationsPublic } from "@/lib/integrations/repo";
import { proximosFeriadoes, sugerirFeriadoes } from "@/lib/prices/feriadoes";
import { fraseDoGoogleParado } from "@/lib/prices/google-parado";
import { situacaoDoGoogle } from "@/lib/prices/google-situacao";
import { listChecks, listMonitors, type MonitorRow } from "@/lib/prices/repo";
import { SEMANAS_DA_ROTINA } from "@/lib/rotina/rotina";
import { naoConseguiVer, type ComprasDaSemana } from "@/lib/semanas/compras";
import { conselheiro, type Conselheiro } from "@/lib/semanas/conselho";
import { comprasDaPessoa, semanasDaPessoa } from "@/lib/semanas/repo";
import { rotinaDe, type Semana } from "@/lib/semanas/semanas";
import { carregarComparador, perguntasDoTeto } from "@/lib/prices/historico";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { DEFAULT_TZ } from "@/lib/trips/draft";
import { novaComRota } from "@/lib/trips/pendencias";
import { listTrips } from "@/lib/trips/repo";
import { futureFlights, pastFlights } from "@/lib/trips/summary";
import { faltamAte, linhaDaSemana } from "@/lib/viagens/semanas-na-tela";
import { Mes } from "../calendario/mes";
import { monitoresNaTela } from "../monitor/_lista/dados";
import { erroDaChecagem } from "../monitor/erro-da-checagem";
import { FeriadoesCriados } from "../monitor/_lista/feriadoes-criados";
import { PerguntasDoTeto } from "../monitor/_lista/pergunta-do-teto";
import { Sugestoes } from "../monitor/_lista/sugestoes";
import { ListaDePassagens } from "../passagens/lista";
import { ForaDaRotina } from "./_partes/fora-da-rotina";
import { ListaDeSemanas } from "./_partes/lista-de-semanas";

export const metadata = { title: "Viagens" };

type Busca = Partial<Record<string, string | string[]>>;

/** Quantas semanas aparecem de cara; "Ver mais semanas" mostra todas as que o app olha. */
const DE_CARA = 8;
/** Até onde a viagem comprada ainda conta como da rotina, para não cair em "Fora da rotina". */
const UM_ANO = 52;

const texto = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

/**
 * Viagens: as semanas da rotina, uma linha para cada, com o preço do que falta; ou o mês
 * (`?ver=mes`). A busca e as passadas ficam atrás de um toque (`?passadas=1`, `?q=`). O botão
 * "Não viajo" de um aviso abre só a semana dele (`?dia=`).
 */
export default function ViagensPage({ searchParams }: { searchParams: Promise<Busca> }) {
  return (
    <main className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-placa text-3xl font-bold">Viagens</h1>
        <LinkButton href="/app/nova" variant="secondary">
          + Nova
        </LinkButton>
      </div>
      <AvisoDoEndereco
        busca={searchParams as Promise<Record<string, string | string[] | undefined>>}
        tipo="passagens"
        parametro="salvas"
      />
      <Suspense fallback={<Esperando />}>
        <Conteudo searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Conteudo({ searchParams }: { searchParams: Promise<Busca> }) {
  const busca = await searchParams;
  const q = texto(busca.q);
  if (q !== undefined || busca.passadas)
    return (
      <>
        <Voltar solto href="/app/viagens">
          Semanas
        </Voltar>
        <ListaDePassagens busca={q ?? ""} />
      </>
    );
  const mes = busca.ver === "mes";
  return (
    <>
      <Abas
        nome="Como ver as viagens"
        opcoes={[
          { href: "/app/viagens", texto: "Semanas", aberta: !mes },
          { href: "/app/viagens?ver=mes", texto: "Mês", aberta: mes },
        ]}
      />
      <Suspense key={mes ? "mes" : "semanas"} fallback={<Esperando />}>
        {mes ? (
          <Mes params={{ ano: texto(busca.ano), mes: texto(busca.mes), dia: texto(busca.dia) }} />
        ) : (
          <Semanas
            todas={Boolean(busca.semanas)}
            criados={texto(busca.feriadoes)}
            dia={texto(busca.dia)}
          />
        )}
      </Suspense>
    </>
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Buscas de feriadão recém-criadas (do endereço), que ainda existem: a confirmação com "Desfazer". */
function recemCriados(param: string | undefined, monitors: MonitorRow[]) {
  const ids = (param ?? "").split(",").filter((id) => UUID.test(id));
  const achados = monitors.filter((m) => ids.includes(m.id) && m.kind === "holiday");
  if (!achados.length) return null;
  const semanal = achados.some((m) => m.frequency === "weekly");
  return (
    <FeriadoesCriados
      ids={achados.map((m) => m.id)}
      nota={semanal ? "Checam toda segunda, para caber nas consultas grátis da fonte." : null}
    />
  );
}

async function Semanas({
  todas,
  criados,
  dia,
}: {
  todas: boolean;
  criados: string | undefined;
  /** Um dia da semana que o aviso contou: só ela aparece. */
  dia: string | undefined;
}) {
  const user = await getCurrentUser();
  const now = new Date().toISOString();
  const supabase = await createSupabaseServerClient();
  const [{ bookings, flights }, ctx, monitors, integracoes, parado] = await Promise.all([
    listTrips(user.id),
    loadHolidayContext(user.id, 52),
    listMonitors(user.id),
    listIntegrationsPublic(user.id),
    situacaoDoGoogle(supabase, user.id),
  ]);
  const { holidays, today } = ctx;
  const homeCity = ctx.profile?.home_city ?? null;
  const timeZone = ctx.profile?.timezone || DEFAULT_TZ;
  const rotina = rotinaDe(monitors, homeCity);
  const daRotina = monitors.filter((m) =>
    [rotina?.ida, rotina?.volta].some((s) => s?.monitores[0].id === m.id),
  );
  const outros = monitors.filter((m) => !daRotina.includes(m));
  const pessoa = {
    userId: user.id,
    monitores: monitors,
    bookings,
    flights,
    holidays,
    homeCity,
    timeZone,
    now,
  };
  const chaves = new Set<string>(integracoes.map((i) => i.provider));
  const [semanas, compras, checks, comparador] = await Promise.all([
    semanasDaPessoa(supabase, { ...pessoa, quantas: UM_ANO }),
    comprasDaPessoa(supabase, pessoa).catch(async (e) => {
      await registrarFalha("viagens:compras", e);
      return "falhou" as const;
    }),
    listChecks(
      user.id,
      outros.map((m) => m.id),
    ),
    carregarComparador(supabase, user.id, { monitores: monitors, ctx }),
  ]);
  const monitores = await monitoresNaTela({
    userId: user.id,
    monitors: outros,
    checks,
    chaves,
    ctx,
    comparador,
  });
  const conselhoDe = conselheiro({
    rotina,
    monitores: monitors,
    holidays,
    hoje: today,
    timeZone,
    comparador,
  });
  const doAviso = dia && semanas?.find((s) => s.inicio <= dia && dia <= s.fim);
  if (doAviso) {
    return <SoASemana semana={doAviso} monitores={monitors} {...{ conselhoDe, now, timeZone }} />;
  }
  const perguntas = comparador
    ? await perguntasDoTeto(supabase, user.id, { monitores: monitors, ctx, comparador })
    : [];
  const naRotina = new Set(
    (semanas ?? []).flatMap((s) =>
      [s.ida, s.volta].flatMap((p) => (p && "voo" in p ? [p.voo.id] : [])),
    ),
  );
  const status = new Map(bookings.map((b) => [b.id, b.status]));
  const semChave = monitors.length > 0 && !chaves.has("travelpayouts");
  const mostradas = (semanas ?? []).slice(0, todas ? SEMANAS_DA_ROTINA : DE_CARA);
  const passadas = pastFlights(flights, now).length;

  return (
    <>
      {recemCriados(criados, monitors)}
      {parado ? (
        <Estado tom={parado.tipo === "chave" ? "problema" : "pendente"}>
          {fraseDoGoogleParado(parado)}
        </Estado>
      ) : null}
      <PerguntasDoTeto perguntas={perguntas} />
      {semanas ? (
        <>
          <div className="flex flex-col gap-1">
            <h2 className="font-placa text-texto-forte text-2xl leading-tight font-bold">
              {faltamAte(mostradas)}
            </h2>
            <Problemas daRotina={daRotina} compras={compras} />
          </div>
          <ListaDeSemanas
            linhas={mostradas.map(linhaDaSemana)}
            tetos={new Map(monitors.map((m) => [m.id, m]))}
            conselhoDe={conselhoDe}
            now={now}
            timeZone={timeZone}
          />
          <ForaDaRotina
            viagens={futureFlights(flights, now)
              .filter((f) => !naRotina.has(f.id))
              .map((f) => ({ f, status: status.get(f.booking_id) ?? "active" }))}
            monitores={monitores}
          />
          <div className="flex flex-wrap gap-x-6">
            {todas ? null : (
              <Link href="/app/viagens?semanas=todas" scroll={false} className={acaoDeLinha}>
                Ver mais semanas <span aria-hidden>›</span>
              </Link>
            )}
            <Link href="/app/viagens?passadas=1" className={acaoDeLinha}>
              {passadas
                ? `Procurar nas ${passadas === 1 ? "viagens" : `${passadas} viagens`} passadas`
                : "Procurar uma viagem"}{" "}
              <span aria-hidden>›</span>
            </Link>
          </div>
        </>
      ) : (
        <>
          <Convite />
          <ListaDePassagens busca="" />
          <ForaDaRotina viagens={[]} monitores={monitores} />
        </>
      )}
      <Sugestoes
        semChave={semChave}
        feriadoes={
          sugerirFeriadoes({ monitors, holidays, today })
            ? proximosFeriadoes(holidays, today)
            : null
        }
      />
    </>
  );
}

/** Por que falta preço nas semanas: o que a busca da ida ou da volta respondeu, com o caminho. */
function Problemas({
  daRotina,
  compras,
}: {
  daRotina: MonitorRow[];
  compras: ComprasDaSemana | "falhou" | null;
}) {
  const erros = new Map(
    daRotina.flatMap((m) => {
      const erro = erroDaChecagem(m.last_error);
      return erro ? [[erro, m.id] as const] : [];
    }),
  );
  const falhou =
    compras === "falhou"
      ? "Hoje não consegui conferir os preços."
      : compras && naoConseguiVer(compras);
  return (
    <>
      {falhou ? <p className="text-texto-medio">{falhou}</p> : null}
      {[...erros].map(([erro, id]) => (
        <div key={id} className="flex flex-col items-start">
          <Estado tom="problema">{erro}</Estado>
          <Link href={`/app/trecho/${id}`} className={acaoDeLinha}>
            Ver a busca <span aria-hidden>›</span>
          </Link>
        </div>
      ))}
    </>
  );
}

/** Vindo do aviso: só a semana que ele contou. */
function SoASemana({
  semana,
  monitores,
  ...tela
}: {
  semana: Semana;
  monitores: MonitorRow[];
  conselhoDe: Conselheiro;
  now: string;
  timeZone: string;
}) {
  const tetos = new Map(monitores.map((m) => [m.id, m]));
  return (
    <>
      <ListaDeSemanas linhas={[linhaDaSemana(semana)]} tetos={tetos} {...tela} aberta />
      <JaComprei semana={semana} monitores={monitores} />
      <Link href="/app/viagens" className={`${acaoDeLinha} self-start`}>
        Ver as próximas semanas <span aria-hidden>›</span>
      </Link>
    </>
  );
}

/** Vindo do aviso: o cadastro da passagem, já com a rota de cada trecho que falta. */
function JaComprei({ semana, monitores }: { semana: Semana; monitores: MonitorRow[] }) {
  const faltas = (["ida", "volta"] as const).flatMap((qual) => {
    const p = semana[qual];
    const m = p?.tipo === "falta" ? monitores.find((x) => x.id === p.monitorId) : undefined;
    return m ? [{ qual, href: novaComRota(m.origin, m.destination) }] : [];
  });
  if (!faltas.length) return null;
  return (
    <div className="flex flex-wrap gap-x-6">
      {faltas.map(({ qual, href }) => (
        <Link key={qual} href={href} className={acaoDeLinha}>
          Já comprei a {qual}
        </Link>
      ))}
    </div>
  );
}

/** Sem rotina escrita, as semanas não existem: o convite, e a lista de sempre embaixo. */
function Convite() {
  return (
    <section aria-labelledby="sem-rotina" className={`${bloco} flex flex-col items-start gap-3`}>
      <h2 id="sem-rotina" className="font-placa text-xl font-bold">
        Você viaja toda semana?
      </h2>
      <p className="text-texto-medio">
        Diga os dias e até quanto paga. O app mostra o que falta comprar e olha os preços sozinho.
      </p>
      <LinkButton href="/app/ajustes/rotina" variant="secondary">
        Escrever minha rotina
      </LinkButton>
    </section>
  );
}
