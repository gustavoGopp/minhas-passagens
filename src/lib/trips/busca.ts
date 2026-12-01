import { findAirport } from "@/lib/airports";
import { airlineName } from "./airlines";

/**
 * Busca da lista de Passagens (cenário C16): por localizador, aeroporto (código ou
 * cidade) ou companhia, sem ligar para maiúsculas nem acentos. O localizador traz
 * todos os trechos da reserva; no ônibus, os pontos de embarque e desembarque também
 * contam.
 */

const normal = (t: string) =>
  t
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();

type Viagem = {
  booking_id: string;
  origin: string;
  destination: string;
  airline: string;
  origin_place?: string | null;
  destination_place?: string | null;
};

export function buscarViagens<T extends Viagem>(
  viagens: T[],
  localizadores: Map<string, string | null>,
  busca: string,
): T[] {
  const q = normal(busca);
  if (!q) return viagens;
  return viagens.filter((v) => {
    const campos = [
      localizadores.get(v.booking_id) ?? "",
      v.origin,
      v.destination,
      findAirport(v.origin)?.city ?? "",
      findAirport(v.destination)?.city ?? "",
      airlineName(v.airline),
      v.origin_place ?? "",
      v.destination_place ?? "",
    ];
    return campos.some((c) => normal(c).includes(q));
  });
}
