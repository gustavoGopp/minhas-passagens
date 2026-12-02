import { Suspense } from "react";
import { LinhaDeViagem } from "@/components/linha-de-viagem";
import { PendingButton } from "@/components/pending-button";
import { acaoDeLinha, button, Estado, SectionTitle, Voltar } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { vistaDoCandidato } from "@/lib/mail/revisao";
import { resumoDaReserva } from "@/lib/trips/conferir";
import { rascunhoGuardado, type BookingRow, type FlightRow } from "@/lib/trips/draft";
import { listTrips } from "@/lib/trips/repo";
import { reviewItems } from "@/lib/trips/review";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  deleteRepeatedAction,
  fixYearAction,
  keepFlightDateAction,
  restoreAllDeletedAction,
  restoreDeletedAction,
} from "./actions";

export const metadata = { title: "Conferir passagens" };

const linhaDoItem = "flex flex-col items-start gap-3 py-4";
const apagar = `${acaoDeLinha} text-erro hover:text-erro-forte`;
const br = (iso: string) => iso.split("-").reverse().join("/");

/**
 * Conferir passagens (visual A3, docs/DESIGN.md): um assunto por item, com a
 * sugestão em palavras, as viagens em linha de viagem e as ações de contorno;
 * apagar é discreto e pergunta antes.
 */
export default function ConferirPage() {
  return (
    <main className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <Voltar href="/app">Início</Voltar>
        <h1 className="text-2xl font-semibold tracking-tight">Conferir passagens</h1>
        <p className="text-texto-medio">
          Só o que parece errado depois da importação. Cada item tem a sugestão e um botão: um toque
          e pronto.
        </p>
      </div>
      <Suspense fallback={<p className="text-apagado text-sm">Carregando…</p>}>
        <Items />
      </Suspense>
      <Suspense fallback={null}>
        <Deleted />
      </Suspense>
    </main>
  );
}

/** As viagens da reserva em linha de viagem; a nota diz o que a distingue. */
function Summary({ b, flights }: { b: BookingRow; flights: FlightRow[] }) {
  return (
    <ul className="divide-linha border-linha flex w-full flex-col divide-y border-y">
      {flights.map((f) => (
        <li key={f.id}>
          <LinhaDeViagem f={f} nota={resumoDaReserva(b)} />
        </li>
      ))}
    </ul>
  );
}

async function Items() {
  const user = await getCurrentUser();
  const { bookings, flights } = await listTrips(user.id);
  const items = reviewItems({ bookings, flights, now: new Date().toISOString() });
  const byId = new Map(bookings.map((b) => [b.id, b]));
  const flightsOf = (id: string) => flights.filter((f) => f.booking_id === id);

  if (!items.length) {
    return (
      <div className="flex flex-col gap-1">
        <Estado tom="ok">Tudo certo</Estado>
        <p className="text-texto-medio pl-7">Nada para conferir agora.</p>
      </div>
    );
  }

  return (
    <ol className="divide-linha border-linha flex flex-col divide-y border-y">
      {items.map((item, i) => {
        if (item.kind === "date") {
          const b = byId.get(item.bookingId)!;
          return (
            <li key={`d-${item.bookingId}`} className={linhaDoItem}>
              <Estado tom="confira">Confira a data</Estado>
              <h2 className="text-texto-forte text-lg font-semibold">
                {i + 1}. Voo em {br(item.flightDay)}, mas a compra foi em {br(item.purchasedOn)}
              </h2>
              <p className="text-texto-medio">
                {item.suggestedYear
                  ? `O voo está bem antes da compra: quase certamente é de ${item.suggestedYear}, e o ano foi lido errado no e-mail.`
                  : "O voo está poucos dias antes da compra. Confira qual das duas datas está errada."}
              </p>
              <Summary b={b} flights={flightsOf(b.id)} />
              <AcoesDaData bookingId={b.id} dia={item.flightDay} sugerido={item.suggestedYear} />
            </li>
          );
        }
        return (
          <li key={`r-${item.bookingIds.join("-")}`} className={linhaDoItem}>
            <Estado tom="confira">Compra repetida</Estado>
            <h2 className="text-texto-forte text-lg font-semibold">
              {i + 1}. A mesma viagem aparece {item.bookingIds.length} vezes (
              {item.route.replace("→", " → ")} em {br(item.day)})
            </h2>
            <p className="text-texto-medio">
              Normalmente é o mesmo voo vindo de dois e-mails (agência e companhia). Apague a que
              sobrar.
            </p>
            {item.bookingIds.map((id, n) => {
              const b = byId.get(id);
              if (!b) return null;
              return (
                <div key={id} className="flex w-full flex-col gap-1">
                  <p className="text-apagado text-sm font-medium">Cópia {n + 1}</p>
                  <Summary b={b} flights={flightsOf(id)} />
                  <form action={deleteRepeatedAction}>
                    <input type="hidden" name="booking" value={id} />
                    <PendingButton
                      className={apagar}
                      pendingLabel="Apagando…"
                      confirm={`Apagar a cópia ${n + 1}? A outra continua.`}
                    >
                      Apagar a cópia {n + 1}
                    </PendingButton>
                  </form>
                </div>
              );
            })}
          </li>
        );
      })}
    </ol>
  );
}

/** Mudar o ano (sugerido), manter o voo e ajustar a compra, ou apagar. */
function AcoesDaData({
  bookingId,
  dia,
  sugerido,
}: {
  bookingId: string;
  dia: string;
  sugerido: number | null;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
      {sugerido ? (
        <form action={fixYearAction}>
          <input type="hidden" name="booking" value={bookingId} />
          <input type="hidden" name="from" value={Number(dia.slice(0, 4))} />
          <input type="hidden" name="to" value={sugerido} />
          <PendingButton className={button.secondary} pendingLabel="Mudando…">
            Mudar o voo para {sugerido}
          </PendingButton>
        </form>
      ) : null}
      <form action={keepFlightDateAction}>
        <input type="hidden" name="booking" value={bookingId} />
        <input type="hidden" name="day" value={dia} />
        <PendingButton className={button.secondary} pendingLabel="Ajustando…">
          O voo está certo: ajustar a compra
        </PendingButton>
      </form>
      <form action={deleteRepeatedAction}>
        <input type="hidden" name="booking" value={bookingId} />
        <PendingButton
          className={apagar}
          pendingLabel="Apagando…"
          confirm="Apagar esta passagem? Dá para restaurar depois aqui mesmo."
        >
          Não é minha: apagar
        </PendingButton>
      </form>
    </div>
  );
}

/** Passagens importadas que foram apagadas (rascunho guardado por 30 dias): restaurar. */
async function Deleted() {
  const user = await getCurrentUser();
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("import_candidates")
    .select("id, draft, received_at")
    .eq("user_id", user.id)
    .eq("status", "imported")
    .is("booking_id", null)
    .order("received_at", { ascending: false });
  if (!data?.length) return null;
  return (
    <section className="flex flex-col items-start gap-3" aria-labelledby="apagadas">
      <SectionTitle id="apagadas">Apagadas ({data.length})</SectionTitle>
      <p className="text-texto-medio">
        Passagens importadas do Gmail que foram apagadas. Restaure as que eram suas.
      </p>
      <ul className="divide-linha border-linha flex w-full flex-col divide-y border-y">
        {data.map((c) => {
          const v = vistaDoCandidato(rascunhoGuardado(c.draft));
          return (
            <li key={c.id as string} className="flex items-start justify-between gap-3 py-3">
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="font-placa text-texto-forte text-lg font-semibold">{v.rota}</span>
                <span className="text-texto-forte">{v.quando}</span>
                <span className="text-apagado text-sm">{v.apoio}</span>
              </span>
              <form action={restoreDeletedAction}>
                <input type="hidden" name="candidate" value={c.id as string} />
                <PendingButton className={acaoDeLinha} pendingLabel="Restaurando…">
                  Restaurar
                </PendingButton>
              </form>
            </li>
          );
        })}
      </ul>
      {data.length > 1 ? (
        <form action={restoreAllDeletedAction}>
          <PendingButton className={button.secondary} pendingLabel="Restaurando…">
            Restaurar todas ({data.length})
          </PendingButton>
        </form>
      ) : null}
    </section>
  );
}
