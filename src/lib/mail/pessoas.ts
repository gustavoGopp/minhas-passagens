import type { BookingDraft } from "@/lib/trips/draft";

const TITULO = /^(mr|mrs|ms|miss|mstr|sr|sra|srta|dr|dra)\.?\s+(?=\S)/;

/** "ANA LIMA SOUZA", "Sra. Ana Souza" e "SOUZA/ANA MRS" → "ana". */
function primeiroNome(nome: string): string {
  const depoisDaBarra = nome.includes("/") ? nome.slice(nome.indexOf("/") + 1) : nome;
  return (
    depoisDaBarra
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
      .toLowerCase()
      .replace(TITULO, "")
      .split(/\s+/)[0] ?? ""
  );
}

/**
 * Os dois lados trazem nome e nenhum primeiro nome se repete: são pessoas diferentes. Cada
 * site escreve o nome completo de um jeito, por isso só o primeiro nome conta. Serve para
 * perguntar à pessoa, não para juntar passagens sozinho (juntar.ts exige o nome inteiro).
 */
export function saoOutrasPessoas(
  a: Pick<BookingDraft, "legs">,
  b: Pick<BookingDraft, "legs">,
): boolean {
  const nomes = (d: Pick<BookingDraft, "legs">) =>
    new Set(d.legs.map((l) => primeiroNome(l.passenger)).filter(Boolean));
  const [na, nb] = [nomes(a), nomes(b)];
  return na.size > 0 && nb.size > 0 && ![...na].some((n) => nb.has(n));
}
