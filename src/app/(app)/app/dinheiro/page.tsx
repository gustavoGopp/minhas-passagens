import Link from "next/link";
import { Suspense } from "react";
import { Abridor, acaoDeLinha, Esperando, lista, LinkButton } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { registrarFalha } from "@/lib/falhas";
import { vouchersPendentes } from "@/lib/mail/vouchers-repo";
import { getProfile } from "@/lib/profiles/repo";
import { proximoVencimento, saldoTotal } from "@/lib/trips/creditos";
import { listCreditUses, listCredits } from "@/lib/trips/credits-repo";
import { DEFAULT_TZ } from "@/lib/trips/draft";
import { foraDaSoma, passagensSemValor, resumoDoAno, semValorDoAno } from "@/lib/trips/gastos";
import { mediasDaRotina } from "@/lib/trips/medias-da-rotina";
import { averageByRoute, otherCurrencyTotals, spendByMonth } from "@/lib/trips/reports";
import { listTrips } from "@/lib/trips/repo";
import { formatBRL } from "@/lib/trips/summary";
import { utcToLocal } from "@/lib/trips/time";
import { mesesDoGrafico } from "@/lib/trips/visual";
import { Creditos } from "../creditos/tela";
import { VouchersDoEmail } from "../creditos/vouchers";
import { Colunas } from "../gastos/_partes/colunas";
import { DetalhesDosGastos, Economia, SemValor } from "../gastos/tela";

export const metadata = { title: "Dinheiro" };

type Busca = Promise<Record<string, string | string[] | undefined>>;

/**
 * Dinheiro: o ano em um número, quanto as compras economizaram, o crédito que ainda dá para
 * usar e o preço médio de cada sentido. O resto abre na própria tela (`?ver=gastos`, `?ver=creditos`).
 */
export default function DinheiroPage({ searchParams }: { searchParams: Busca }) {
  return (
    <main className="flex flex-col gap-6">
      <h1 className="font-placa text-3xl font-bold">Dinheiro</h1>
      <Suspense fallback={<Esperando />}>
        <Conteudo searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Conteudo({ searchParams }: { searchParams: Busca }) {
  const user = await getCurrentUser();
  const [{ bookings, flights }, credits, usos, perfil, { ver }] = await Promise.all([
    listTrips(user.id),
    listCredits(user.id),
    listCreditUses(user.id),
    getProfile(user.id),
    searchParams,
  ]);
  const vouchers = await vouchersPendentes(user.id, credits).catch(async (e) => {
    // Os créditos continuam na tela; a falha fica no registro.
    await registrarFalha("dinheiro:vouchers", e);
    return [];
  });
  const hoje = utcToLocal(new Date().toISOString(), DEFAULT_TZ).slice(0, 10);
  const ano = hoje.slice(0, 4);
  const meses = spendByMonth(bookings, credits, usos).slice(0, 12);
  const medias = mediasDaRotina(averageByRoute(bookings, flights), perfil?.home_city ?? null);
  const fora = foraDaSoma(otherCurrencyTotals(bookings));
  return (
    <>
      {bookings.length ? (
        <DoAno ano={ano} resumo={resumoDoAno(meses, ano)} meses={mesesDoGrafico(meses)} />
      ) : (
        <div className="flex flex-col items-start gap-3">
          <p className="text-texto-medio">Cadastre passagens para ver quanto gastou.</p>
          <LinkButton href="/app/nova">Nova passagem</LinkButton>
        </div>
      )}
      {fora ? <p className="text-texto-medio text-sm">{fora}</p> : null}
      {bookings.length ? (
        <Suspense fallback={null}>
          <Economia userId={user.id} ano={ano} bookings={bookings} flights={flights} />
        </Suspense>
      ) : null}
      <ParaUsar credits={credits} hoje={hoje} />
      <VouchersDoEmail vouchers={vouchers} />
      {medias.length ? (
        <ul className={lista}>
          {medias.map((m) => (
            <li key={m.nome} className="flex min-h-14 items-center justify-between gap-3 py-3">
              <span className="flex flex-col">
                <span className="text-texto-forte">{m.nome}</span>
                <span className="text-apagado text-sm">{m.apoio}</span>
              </span>
              <span className="font-placa text-xl font-bold tabular-nums">
                {formatBRL(m.cents)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <SemValor lista={passagensSemValor(bookings, flights)} />
      <div className="flex flex-col">
        {bookings.length ? (
          <details className="group" open={ver === "gastos"}>
            <Abridor>Ver por companhia, canal e mês</Abridor>
            <div className="flex flex-col gap-6 pt-3 pb-4">
              <DetalhesDosGastos bookings={bookings} flights={flights} meses={meses} />
            </div>
          </details>
        ) : null}
        <details className="group" open={ver === "creditos"}>
          <Abridor>Créditos e reembolsos</Abridor>
          <div className="flex flex-col gap-6 pt-3">
            <Creditos credits={credits} usos={usos} hoje={hoje} />
          </div>
        </details>
      </div>
    </>
  );
}

function DoAno({
  ano,
  resumo,
  meses,
}: {
  ano: string;
  resumo: ReturnType<typeof resumoDoAno>;
  meses: { month: string; netCents: number }[];
}) {
  const semValor = resumo && semValorDoAno(resumo);
  return (
    <section
      aria-labelledby="do-ano"
      className="bg-superficie flex flex-col gap-4 rounded-2xl p-4 sm:p-5"
    >
      <div className="flex flex-col gap-1">
        <h2 id="do-ano" className="font-placa text-apagado text-base font-semibold">
          Em {ano}
        </h2>
        {resumo ? (
          <>
            <p className="font-placa text-texto-forte text-6xl leading-none font-bold tracking-tight tabular-nums">
              {formatBRL(resumo.liquidoCents)}
            </p>
            <p className="text-texto-medio">{resumo.apoio}</p>
            {semValor ? (
              <p className="text-texto-medio">
                {semValor}{" "}
                <a className="text-texto-forte underline" href="#sem-valor">
                  Ver quais
                </a>
              </p>
            ) : null}
          </>
        ) : (
          <p className="text-texto-medio">Nenhuma compra neste ano ainda.</p>
        )}
      </div>
      {meses.length ? <Colunas meses={meses} /> : null}
    </section>
  );
}

/** O bilhete com o que dá para usar; sem saldo, não aparece. */
function ParaUsar({ credits, hoje }: { credits: Parameters<typeof saldoTotal>[0]; hoje: string }) {
  const total = saldoTotal(credits, hoje);
  if (!total.quantos) return null;
  return (
    <section
      aria-labelledby="para-usar"
      className="bilhete bg-superficie flex items-center justify-between gap-3 rounded-2xl px-7 py-5"
    >
      <div className="flex flex-col gap-1">
        <h2 id="para-usar" className="font-placa text-apagado font-semibold">
          Créditos para usar
        </h2>
        <p className="font-placa text-texto-forte text-4xl leading-none font-bold tabular-nums">
          {formatBRL(total.cents)}
        </p>
        <p className="text-texto-medio text-sm">{proximoVencimento(credits, hoje)}</p>
      </div>
      <Link href="/app/dinheiro?ver=creditos#registros" className={acaoDeLinha}>
        Ver<span className="sr-only"> os créditos</span> <span aria-hidden>›</span>
      </Link>
    </section>
  );
}
