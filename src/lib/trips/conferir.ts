import { airlineName } from "./airlines";
import type { BookingRow } from "./draft";
import { formatMoney } from "./summary";

/**
 * Nota embaixo da linha de viagem na tela Conferir: o que distingue uma reserva da
 * outra (localizador, valor) e a data da compra com o ano, que é o que se confere.
 */
export function resumoDaReserva(
  b: Pick<
    BookingRow,
    "airline" | "locator" | "amount_cents" | "currency" | "miles" | "purchased_on"
  >,
): string {
  return [
    airlineName(b.airline),
    b.locator ? `localizador ${b.locator}` : null,
    b.amount_cents != null
      ? formatMoney(b.amount_cents, b.currency)
      : b.miles
        ? `${b.miles.toLocaleString("pt-BR")} milhas`
        : null,
    b.purchased_on ? `comprada em ${b.purchased_on.split("-").reverse().join("/")}` : null,
  ]
    .filter(Boolean)
    .join(", ");
}
