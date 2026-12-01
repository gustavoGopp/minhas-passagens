import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getCurrentUser } from "@/lib/auth/current-user";
import { PendingButton } from "@/components/pending-button";
import { airlineName, CHANNELS } from "@/lib/trips/airlines";
import { draftFromRows } from "@/lib/trips/draft";
import { getTrip } from "@/lib/trips/repo";
import { formatMoney } from "@/lib/trips/summary";
import { deleteBookingAction, setStatusAction } from "../actions";
import { BookingForm } from "../booking-form";
import { CreditForm } from "../../creditos/credit-form";
import { CreditList } from "../../creditos/credit-list";
import { listCredits } from "@/lib/trips/credits-repo";

export const metadata = { title: "Passagem" };

export default function PassagemPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <main className="flex flex-col gap-6">
      <Link href="/app" className="text-apagado text-sm underline underline-offset-4">
        ← Passagens
      </Link>
      <Suspense fallback={<p className="text-apagado text-sm">Carregando…</p>}>
        <Detail params={params} />
      </Suspense>
    </main>
  );
}

async function Detail({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [trip, allCredits] = await Promise.all([getTrip(user.id, id), listCredits(user.id)]);
  if (!trip) notFound();
  const credits = allCredits.filter((c) => c.booking_id === id);
  const { booking: b } = trip;
  const price =
    b.channel === "miles"
      ? `${(b.miles ?? 0).toLocaleString("pt-BR")} milhas + ${formatMoney(b.taxes_cents ?? 0, b.currency)}`
      : b.amount_cents != null
        ? formatMoney(b.amount_cents, b.currency)
        : "Valor não informado";

  return (
    <>
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          {airlineName(b.airline)}{" "}
          {b.locator ? <span className="font-mono">{b.locator}</span> : null}
        </h1>
        <p className="text-apagado text-sm">
          {price} · {CHANNELS.find((c) => c.code === b.channel)?.name}
          {b.seller ? ` (${b.seller})` : ""} · {b.tag === "work" ? "Trabalho" : "Pessoal"}
          {b.status === "cancelled"
            ? " · Cancelada"
            : b.status === "rebooked"
              ? " · Remarcada"
              : ""}
        </p>
      </header>

      <BookingForm initial={draftFromRows(b, trip.flights)} />

      <section className="border-linha flex flex-col gap-3 border-t pt-4">
        <h2 className="font-semibold">Reembolsos e créditos desta passagem</h2>
        <CreditList
          credits={credits}
          today={new Date().toISOString().slice(0, 10)}
          showBookingLink={false}
        />
        <details className="border-linha bg-superficie rounded-xl border p-3">
          <summary className="cursor-pointer text-sm font-medium">
            Registrar reembolso ou crédito
          </summary>
          <div className="pt-3">
            <CreditForm bookingId={b.id} defaultProvider={b.seller ?? airlineName(b.airline)} />
          </div>
        </details>
      </section>

      <section className="border-linha flex flex-wrap gap-3 border-t pt-4">
        <form action={setStatusAction}>
          <input type="hidden" name="id" value={b.id} />
          <input
            type="hidden"
            name="status"
            value={b.status === "cancelled" ? "active" : "cancelled"}
          />
          <button className="border-linha-forte rounded-lg border px-3 py-2 text-sm" type="submit">
            {b.status === "cancelled" ? "Reativar" : "Marcar como cancelada"}
          </button>
        </form>
        <form action={deleteBookingAction}>
          <input type="hidden" name="id" value={b.id} />
          <PendingButton
            className="border-erro-linha text-erro rounded-lg border px-3 py-2 text-sm"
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
      </section>
    </>
  );
}
