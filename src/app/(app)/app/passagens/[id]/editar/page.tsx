import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Voltar } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { draftFromRows } from "@/lib/trips/draft";
import { getTrip } from "@/lib/trips/repo";
import { BookingForm } from "../../booking-form";

export const metadata = { title: "Editar passagem" };

type Params = Promise<{ id: string }>;

/** Editar uma passagem: o formulário de sempre. Salvar volta para a passagem. */
export default function EditarPassagemPage({ params }: { params: Params }) {
  return (
    <main className="flex flex-col gap-6">
      <Suspense fallback={<p className="text-apagado text-sm">Carregando…</p>}>
        <Editar params={params} />
      </Suspense>
    </main>
  );
}

async function Editar({ params }: { params: Params }) {
  const user = await getCurrentUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const trip = await getTrip(user.id, id);
  if (!trip) notFound();
  return (
    <>
      <Voltar href={`/app/passagens/${id}`}>Passagem</Voltar>
      <h1 className="text-2xl font-semibold tracking-tight">Editar passagem</h1>
      <BookingForm initial={draftFromRows(trip.booking, trip.flights)} />
    </>
  );
}
