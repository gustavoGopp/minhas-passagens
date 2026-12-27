import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { OpiniaoDoPreco } from "@/components/opiniao-do-preco";
import { Janela } from "@/components/ceu";
import {
  acaoDeLinha,
  colunaLeitura,
  Esperando,
  lista,
  LinkButton,
  SectionTitle,
  Voltar,
} from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { cidadeCurta } from "@/lib/dia-do-voo/janela";
import { loadHolidayContext } from "@/lib/holidays/context";
import { diaEHora } from "@/lib/prices/detalhe";
import { carregarComparador, tetoPara } from "@/lib/prices/historico";
import { reaisCurtos } from "@/lib/prices/lista";
import { listMonitors, type MonitorRow } from "@/lib/prices/repo";
import {
  companhiaDo,
  maisNoTeto,
  naoConseguiVer,
  type ComprasDaSemana,
} from "@/lib/semanas/compras";
import { comprasDaPessoa } from "@/lib/semanas/repo";
import type { PrecoVisto } from "@/lib/semanas/semanas";
import { datasOu, quandoFoiVisto } from "@/lib/semanas/textos";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { DEFAULT_TZ } from "@/lib/trips/draft";
import { listTrips } from "@/lib/trips/repo";

export const metadata = { title: "Compras da semana" };

/**
 * Até três passagens dentro do teto, o que ainda falta nas próximas 4 semanas e, sem nada
 * bom, o preço mais perto do teto (regras em `src/lib/semanas/compras.ts`). O resumo de
 * domingo abre esta tela.
 */
export default function ComprasPage() {
  return (
    <main className={`${colunaLeitura} flex flex-col gap-6`}>
      <div className="flex flex-col gap-1">
        <Voltar href="/app">Início</Voltar>
        <h1 className="font-placa text-3xl font-bold">Compras da semana</h1>
      </div>
      <Suspense fallback={<Esperando />}>
        <Compras />
      </Suspense>
    </main>
  );
}

async function Compras() {
  const user = await getCurrentUser();
  const now = new Date().toISOString();
  const [{ bookings, flights }, feriados, monitores] = await Promise.all([
    listTrips(user.id),
    loadHolidayContext(user.id),
    listMonitors(user.id),
  ]);
  const homeCity = feriados.profile?.home_city ?? null;
  const timeZone = feriados.profile?.timezone || DEFAULT_TZ;
  const supabase = await createSupabaseServerClient();
  const [compras, comparador] = await Promise.all([
    comprasDaPessoa(supabase, {
      userId: user.id,
      monitores,
      bookings,
      flights,
      holidays: feriados.holidays,
      homeCity,
      timeZone,
      now,
    }),
    carregarComparador(supabase, user.id, { monitores, ctx: feriados }),
  ]);
  if (!compras) return <SemRotina homeCity={homeCity} />;
  const visto = (p: PrecoVisto) => quandoFoiVisto(p.vistoEm, now, timeZone);
  const rotas = new Map(monitores.map((m) => [m.id, m]));
  const opiniaoDe = (p: PrecoVisto) => {
    const rota = rotas.get(p.monitorId);
    const tetoCents = rota ? tetoPara(monitores, rota, rota.id) : null;
    if (!rota || !comparador || tetoCents === null) return null;
    const { cents, date: data, confirmado = false } = p;
    return comparador.opiniao({ trecho: rota, data, cents, tetoCents, confirmado });
  };
  const comOpiniao = (p: PrecoVisto) => {
    const opiniao = opiniaoDe(p);
    return opiniao && <OpiniaoDoPreco opiniao={opiniao} />;
  };
  const linha = (preco: PrecoVisto, notas: ReactNode[]) => (
    <Passagem
      key={`${preco.monitorId}-${preco.date}`}
      preco={preco}
      rota={rotas.get(preco.monitorId)}
      dentro={compras.tipo === "compras"}
      notas={[comOpiniao(preco), ...notas, visto(preco) && `Preço ${visto(preco)}.`]}
    />
  );
  const mais = maisNoTeto(compras);
  const perto = compras.maisPerto;
  return (
    <>
      <section aria-labelledby="hoje" className="flex flex-col gap-3">
        <Resposta compras={compras} />
        {compras.sugestoes.length ? (
          <ul className={lista}>{compras.sugestoes.map((s) => linha(s.preco, [s.outroDia]))}</ul>
        ) : null}
        {mais ? (
          <Link href="/app/monitor" className={`${acaoDeLinha} self-start`}>
            {mais} <span aria-hidden>›</span>
          </Link>
        ) : null}
      </section>
      {perto ? (
        <section aria-labelledby="perto" className="flex flex-col gap-2">
          <SectionTitle id="perto">O mais perto do teto</SectionTitle>
          <ul className={lista}>
            {linha(perto.preco, [
              // A opinião já diz quanto passou do teto, menos quando não há opinião ou é caro.
              ["barato", "normal"].includes(opiniaoDe(perto.preco)?.nivel ?? "")
                ? null
                : `${reaisCurtos(perto.acimaCents)} acima do teto.`,
            ])}
          </ul>
        </section>
      ) : null}
      {compras.faltam.length ? (
        <section aria-labelledby="faltam" className="flex flex-col gap-2">
          <SectionTitle id="faltam">Ainda faltam</SectionTitle>
          <ul className={lista}>
            {compras.faltam.map((f) => (
              <li key={`${f.qual}-${f.datas[0]}`}>
                <Link
                  href={f.preco?.comprar ?? `/app/monitor/${f.monitorId}`}
                  className="hover:bg-fundo-sutil -mx-2 flex min-h-12 items-center justify-between gap-3 rounded-lg px-2 py-2.5"
                >
                  <span className="text-texto-forte">
                    {f.qual === "ida" ? "Ida" : "Volta"} de {datasOu(f.datas)}
                  </span>{" "}
                  {f.preco ? (
                    <span className="font-placa text-texto-forte text-xl font-bold">
                      {reaisCurtos(f.preco.cents)}
                    </span>
                  ) : (
                    <span className="text-apagado text-right">Sem preço ainda</span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

function Resposta({ compras: c }: { compras: ComprasDaSemana }) {
  const teto = c.tetoCents === null ? null : reaisCurtos(c.tetoCents);
  const falhou = naoConseguiVer(c);
  const n = c.sugestoes.length;
  if (c.tipo === "compras") {
    const soma = reaisCurtos(c.sugestoes.reduce((t, s) => t + s.preco.cents, 0));
    return (
      <Frase
        titulo={`${n} dentro do teto`}
        linhas={[
          [
            teto
              ? `Até ${teto}${n > 1 ? " cada uma" : ""}.`
              : "Cada preço vale pelo teto do seu monitor.",
            n > 1 ? `As ${n === 2 ? "duas" : "três"} somam ${soma}.` : null,
          ]
            .filter(Boolean)
            .join(" "),
          falhou,
        ]}
      />
    );
  }
  if (c.tipo === "completo")
    return (
      <Frase
        titulo="Hoje, nada para comprar"
        linhas={["Nenhum trecho falta nos próximos 5 meses."]}
      />
    );
  if (c.tipo === "nao-vi")
    return (
      <>
        <Frase
          titulo={falhou?.replace(/\.$/, "") ?? ""}
          linhas={["Por isso, não sei se há algo bom."]}
        />
        <Link href="/app/monitor" className={`${acaoDeLinha} self-start`}>
          Ver o motivo em Preços <span aria-hidden>›</span>
        </Link>
      </>
    );
  return (
    <Frase
      titulo="Hoje, nada para comprar"
      linhas={[
        !c.maisPerto
          ? "Nenhum preço apareceu nos seus dias e horários."
          : teto
            ? `Nenhum preço visto está em ${teto} ou menos.`
            : "Nenhum preço visto está dentro do teto.",
      ]}
    />
  );
}

function Frase({ titulo, linhas }: { titulo: string; linhas: (string | null)[] }) {
  return (
    <div className="flex flex-col gap-1">
      <h2 id="hoje" className="font-placa text-texto-forte text-2xl leading-tight font-bold">
        {titulo}
      </h2>
      {linhas.map((l) =>
        l ? (
          <p key={l} className="text-texto-medio">
            {l}
          </p>
        ) : null,
      )}
    </div>
  );
}

/** Uma passagem à venda: a janela, a rota, o dia e o preço grande. A linha toda é o toque. */
function Passagem({
  preco,
  rota,
  dentro,
  notas,
}: {
  preco: PrecoVisto;
  rota: Pick<MonitorRow, "origin" | "destination"> | undefined;
  dentro: boolean;
  notas: ReactNode[];
}) {
  if (!rota) return null;
  const companhia = companhiaDo(preco);
  const embaixo = notas.filter(Boolean);
  return (
    <li>
      <Link
        href={preco.comprar ?? `/app/monitor/${preco.monitorId}`}
        className="hover:bg-fundo-sutil -mx-2 grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-xl px-2 py-3.5"
      >
        <Janela origem={rota.origin} hora={preco.time} />
        <span className="flex min-w-0 flex-col">
          <span className="font-placa text-texto-forte text-lg leading-tight font-semibold">
            {cidadeCurta(rota.origin)} → {cidadeCurta(rota.destination)}
          </span>{" "}
          <span className="text-apagado text-sm">
            <span className="text-texto-medio font-medium">{diaEHora(preco.date, preco.time)}</span>
            {companhia ? ` · ${companhia}` : null}
          </span>
        </span>{" "}
        <span className="flex flex-col items-end">
          <span className="font-placa text-texto-forte text-2xl leading-tight font-bold whitespace-nowrap">
            {reaisCurtos(preco.cents)}
          </span>{" "}
          <span className="font-placa text-ceu text-base font-medium whitespace-nowrap">
            {dentro && preco.comprar ? "Comprar" : "Ver"} <span aria-hidden>›</span>
          </span>
        </span>
        {embaixo.length ? (
          <span className="text-texto-medio col-start-2 col-end-4 flex flex-col text-sm">
            {embaixo.map((n, i) => (
              <span key={i}>{n}</span>
            ))}
          </span>
        ) : null}
      </Link>
    </li>
  );
}

function SemRotina({ homeCity }: { homeCity: string | null }) {
  return (
    <section className="flex flex-col items-start gap-3">
      <p className="text-texto-medio">
        {homeCity
          ? "Esta tela usa os monitores de preço de toda semana. Crie um para a ida e um para a volta."
          : "Diga a cidade onde você mora para o app saber o que é ida e o que é volta."}
      </p>
      {homeCity ? (
        <LinkButton href="/app/monitor/novo">Novo monitor</LinkButton>
      ) : (
        <LinkButton href="/app/perfil">Abrir o perfil</LinkButton>
      )}
    </section>
  );
}
