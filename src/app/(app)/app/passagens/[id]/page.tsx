import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { Ceu } from "@/components/ceu";
import { CartaoDeEmbarque } from "@/components/cartao-de-embarque";
import { Checkin } from "@/components/checkin";
import { CopiarLocalizador } from "@/components/copiar-localizador";
import { PendingButton } from "@/components/pending-button";
import { AvisoDoEndereco } from "@/components/aviso-do-endereco";
import {
  lista,
  Esperando,
  LinkButton,
  SectionTitle,
  Voltar,
  acaoDeLinha,
  acaoDePerigo,
  Abridor,
} from "@/components/ui";
import { cartoesDe } from "@/lib/cartao-de-embarque";
import { airportTimeZone } from "@/lib/airports";
import { getCurrentUser } from "@/lib/auth/current-user";
import { ceuDe } from "@/lib/dia-do-voo/ceu";
import { cidadeCurta } from "@/lib/dia-do-voo/janela";
import { airlineName, isBus } from "@/lib/trips/airlines";
import { listCreditUses, listCredits } from "@/lib/trips/credits-repo";
import { creditosParaUsar, valorSugerido } from "@/lib/trips/uso-de-credito";
import { DEFAULT_TZ, todayInBrazil, type FlightRow } from "@/lib/trips/draft";
import {
  chegada,
  compradaEm,
  diaDoTrecho,
  nomesDosTrechos,
  resumoDaPassagem,
} from "@/lib/trips/passagem";
import { getTrip } from "@/lib/trips/repo";
import { formatBRL, formatMoney } from "@/lib/trips/summary";
import { numeroDoVoo } from "@/lib/trips/visual";
import { utcToLocal } from "@/lib/trips/time";
import { CreditForm } from "../../creditos/credit-form";
import { CreditList } from "../../creditos/credit-list";
import { Ajuda } from "./ajuda/tela";
import { Editar } from "./editar";
import { NaoVouUsar } from "./nao-vou-usar";
import { PagoComCredito } from "./pago-com-credito";
import { PrazoParaDesistir } from "./prazo-para-desistir";
import { deleteBookingAction, setStatusAction } from "../actions";

export const metadata = { title: "Passagem" };

type Params = Promise<{ id: string }>;

type Busca = Record<string, string | string[] | undefined>;

/**
 * A viagem: a passagem para olhar. No mesmo endereço, `?editar=1` abre o formulário e
 * `?ajuda=1` diz o que pedir quando a companhia muda ou cancela o voo.
 */
export default function PassagemPage(props: { params: Params; searchParams: Promise<Busca> }) {
  return (
    <main className="flex flex-col gap-6">
      <Suspense fallback={<Esperando />}>
        <Viagem {...props} />
      </Suspense>
    </main>
  );
}

async function Viagem(props: { params: Params; searchParams: Promise<Busca> }) {
  const [{ id }, busca] = await Promise.all([props.params, props.searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  if (busca.editar) return <Editar id={id} />;
  if (busca.ajuda) return <Ajuda id={id} busca={busca} />;
  return (
    <>
      <Voltar solto href="/app/viagens">
        Viagens
      </Voltar>
      <AvisoDoEndereco busca={props.searchParams} tipo="passagem" parametro="salvo" />
      <Passagem id={id} />
    </>
  );
}

const horaDe = (f: FlightRow) =>
  utcToLocal(f.departs_at, airportTimeZone(f.origin) ?? DEFAULT_TZ).slice(11, 16);

function Trecho({
  f,
  nome,
  now,
  children,
}: {
  f: FlightRow;
  nome: string;
  now: string;
  children?: ReactNode;
}) {
  const chega = chegada(f);
  const pontos = [f.origin_place, f.destination_place].filter(Boolean).join(" → ");
  const extra = isBus(f.airline)
    ? [pontos, chega ? `chega ${chega}` : null]
    : [
        chega ? `chega ${chega}` : null,
        f.flight_number ? `voo ${numeroDoVoo(f.flight_number, f.airline)}` : null,
      ];
  return (
    <section aria-labelledby={`trecho-${f.id}`} className="flex flex-col gap-1 py-3">
      <h3 id={`trecho-${f.id}`} className="text-apagado">
        {nome}, <span className="text-texto-forte">{diaDoTrecho(f, now)}</span>
      </h3>
      <div className={`flex flex-wrap items-center gap-x-4 ${f.sem_uso ? "text-texto-medio" : ""}`}>
        <span className="font-placa -ml-0.5 text-6xl leading-none font-bold tracking-tight tabular-nums">
          {horaDe(f)}
        </span>
        <span className="flex flex-col">
          <span className="font-placa text-2xl leading-tight font-semibold">
            {cidadeCurta(f.origin)} → {cidadeCurta(f.destination)}
          </span>{" "}
          <span className="text-apagado">
            {f.origin} → {f.destination}
          </span>
        </span>
      </div>
      {extra.some(Boolean) ? (
        <p className="text-texto-medio">{extra.filter(Boolean).join(", ")}</p>
      ) : null}
      {children}
    </section>
  );
}

/** "da ida", "da volta", "do trecho 2"; vazio quando a passagem tem um trecho só. */
function dePara(nome: string, total: number): string {
  if (total === 1) return "";
  if (nome === "Ida") return "da ida";
  if (nome === "Volta") return "da volta";
  return `do ${nome.toLowerCase()}`;
}

async function Passagem({ id }: { id: string }) {
  const user = await getCurrentUser();
  const [trip, todos, usosTodos] = await Promise.all([
    getTrip(user.id, id),
    listCredits(user.id),
    listCreditUses(user.id),
  ]);
  if (!trip) notFound();
  const { booking: b } = trip;
  const trechos = [...trip.flights].sort((x, y) => x.departs_at.localeCompare(y.departs_at));
  const nomes = nomesDosTrechos(trechos);
  const now = new Date().toISOString();
  const proximo = trechos.findIndex((f) => f.departs_at > now && !f.sem_uso);
  const cartoes = b.status === "active" ? cartoesDe(trechos, now) : [];
  const onibus = isBus(b.airline);
  // O céu é o do próximo trecho; na passagem que já passou, o do último.
  const capa = trechos[proximo] ?? trechos.at(-1);

  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-placa text-3xl font-bold">Passagem</h1>
        <LinkButton href={`/app/passagens/${b.id}?editar=1`} variant="secondary">
          Editar
        </LinkButton>
      </div>

      <section aria-labelledby="resumo" className="bg-superficie overflow-hidden rounded-3xl">
        {capa ? (
          <Ceu
            ceu={ceuDe(capa.origin, horaDe(capa))}
            className={`h-36 sm:h-44 ${capa.sem_uso ? "opacity-50 grayscale" : ""}`}
          />
        ) : null}
        <div className="flex flex-col gap-2 p-4 sm:p-5">
          <h2 id="resumo" className="font-placa text-apagado text-lg font-semibold">
            {resumoDaPassagem(b.airline, trechos)}
          </h2>
          {b.status !== "active" ? (
            <p
              className={b.status === "cancelled" ? "text-erro font-semibold" : "text-texto-medio"}
            >
              <span aria-hidden>{b.status === "cancelled" ? "✕ " : "↻ "}</span>
              {b.status === "cancelled" ? "Cancelada" : "Remarcada"}
            </p>
          ) : null}
          <div className="divide-linha flex flex-col divide-y">
            {trechos.map((f, i) => (
              <Trecho key={f.id} f={f} nome={nomes[i]} now={now}>
                {b.status === "active" ? <NaoVouUsar f={f} daPassagem={trechos} now={now} /> : null}
              </Trecho>
            ))}
          </div>
          <div className="border-linha flex flex-col gap-2 border-t pt-3">
            {proximo >= 0 && b.status === "active" ? (
              <Checkin
                f={trechos[proximo]}
                tz={airportTimeZone(trechos[proximo].origin) ?? DEFAULT_TZ}
                now={now}
                de={dePara(nomes[proximo], trechos.length)}
              />
            ) : null}
            {cartoes.map((c, i) => (
              <CartaoDeEmbarque key={c.flightId} trecho={c} principal={i === 0 && c.checkinFeito} />
            ))}
            {b.locator ? (
              <p className="text-apagado flex items-center gap-2 text-sm">
                {onibus ? "Reserva" : "Localizador"}
                <b
                  id={`localizador-${b.id}`}
                  className="font-placa text-texto-forte text-lg font-semibold tracking-[0.12em]"
                >
                  {b.locator}
                </b>
                <CopiarLocalizador codigo={b.locator} alvoId={`localizador-${b.id}`} />
              </p>
            ) : null}
          </div>
        </div>
      </section>

      {b.status === "active" && !onibus ? (
        <Suspense fallback={null}>
          <PrazoParaDesistir userId={user.id} bookingId={b.id} now={now} />
        </Suspense>
      ) : null}

      <Compra b={b} />

      <PagoComCredito
        bookingId={b.id}
        opcoes={creditosParaUsar(todos, b, todayInBrazil(now)).map((c) => ({
          id: c.id,
          nome: `${c.provider ?? "Sem fornecedor"} · saldo ${formatBRL(c.remaining_cents ?? c.amount_cents)}`,
          sugerido: (valorSugerido(b, c, usosTodos) / 100).toFixed(2).replace(".", ","),
        }))}
        usos={usosTodos
          .filter((u) => u.booking_id === b.id)
          .map((u) => ({
            id: u.id,
            fornecedor: todos.find((c) => c.id === u.credit_id)?.provider ?? "Sem fornecedor",
            valor: formatBRL(u.amount_cents),
          }))}
      />

      <section aria-labelledby="creditos" className="flex flex-col gap-2">
        <SectionTitle id="creditos">Reembolsos e créditos desta passagem</SectionTitle>
        <CreditList
          credits={todos.filter((c) => c.booking_id === id)}
          today={todayInBrazil(now)}
          usos={usosTodos}
          showBookingLink={false}
        />
        <details className="group">
          <Abridor>Registrar reembolso ou crédito</Abridor>
          <div className="pt-2">
            <CreditForm
              bookingId={b.id}
              defaultProvider={b.seller ?? airlineName(b.airline)}
              destaque={false}
            />
          </div>
        </details>
      </section>

      <CancelarOuApagar b={b} />
    </>
  );
}

type Reserva = NonNullable<Awaited<ReturnType<typeof getTrip>>>["booking"];

function Compra({ b }: { b: Reserva }) {
  const valor =
    b.channel === "miles"
      ? `${(b.miles ?? 0).toLocaleString("pt-BR")} milhas + ${formatMoney(b.taxes_cents ?? 0, b.currency)}`
      : b.amount_cents != null
        ? formatMoney(b.amount_cents, b.currency)
        : "Não informado";
  return (
    <section aria-labelledby="compra" className="flex flex-col gap-2">
      <SectionTitle id="compra">Compra</SectionTitle>
      <dl className={lista}>
        {[
          [
            "Valor pago",
            <span key="v" className="font-placa text-lg font-semibold">
              {valor}
            </span>,
          ],
          ["Comprada", compradaEm(b.purchased_on, b.channel, b.seller)],
          ["Etiqueta", b.tag === "work" ? "Trabalho" : "Pessoal"],
          ...(b.notes
            ? [
                [
                  "Observações",
                  <span key="o" className="whitespace-pre-line">
                    {b.notes}
                  </span>,
                ],
              ]
            : []),
        ].map(([rotulo, conteudo]) => (
          <div
            key={String(rotulo)}
            className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)] items-baseline gap-x-3 py-2.5"
          >
            <dt className="text-apagado">{rotulo}</dt>
            <dd>{conteudo}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** Cancelar e apagar, discretos no fim. "Apagar" pergunta antes (cenário C13). */
function CancelarOuApagar({ b }: { b: Reserva }) {
  return (
    <section aria-label="Cancelar ou apagar" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-6">
        <form action={setStatusAction}>
          <input type="hidden" name="id" value={b.id} />
          <input
            type="hidden"
            name="status"
            value={b.status === "cancelled" ? "active" : "cancelled"}
          />
          <button className={acaoDeLinha} type="submit">
            {b.status === "cancelled" ? "Reativar" : "Marcar como cancelada"}
          </button>
        </form>
        <form action={deleteBookingAction}>
          <input type="hidden" name="id" value={b.id} />
          <PendingButton
            className={acaoDePerigo}
            pendingLabel="Apagando…"
            confirm={
              b.source === "email"
                ? "Apagar esta passagem? Ela veio do Gmail: dá para restaurar em Conferir por 30 dias."
                : "Apagar esta passagem e os trechos dela? Não dá para desfazer."
            }
          >
            Apagar
          </PendingButton>
        </form>
      </div>
      <p className="text-apagado text-sm">
        Cancelada, a passagem continua no histórico. Apagada, some do app.
      </p>
    </section>
  );
}
