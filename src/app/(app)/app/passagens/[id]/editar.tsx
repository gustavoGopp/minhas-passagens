import { notFound } from "next/navigation";
import { Voltar } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { draftFromRows } from "@/lib/trips/draft";
import { getTrip } from "@/lib/trips/repo";
import { BookingForm } from "../booking-form";

/** Editar uma passagem (`?editar=1`): o formulário de sempre. Salvar volta para ela. */
export async function Editar({ id }: { id: string }) {
  const user = await getCurrentUser();
  const trip = await getTrip(user.id, id);
  if (!trip) notFound();
  return (
    <>
      <Voltar solto href={`/app/passagens/${id}`}>
        Passagem
      </Voltar>
      <h1 className="font-placa text-3xl font-bold">Editar passagem</h1>
      <BookingForm initial={draftFromRows(trip.booking, trip.flights)} />
    </>
  );
}
