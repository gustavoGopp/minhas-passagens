import { airlineName } from "@/lib/trips/airlines";
import type { BookingDraft } from "@/lib/trips/draft";
import type { Mudanca } from "./dedupe";

/**
 * Textos da revisão do que veio do Gmail (visual A3): contagens em palavras, sem
 * "nova(s)", e cada passagem encontrada com a rota, o dia e o resto em uma linha.
 */

type Tipo = "new" | "update" | "cancel" | "duplicate";

const NOMES: Record<Tipo, [string, string]> = {
  new: ["nova", "novas"],
  update: ["remarcação", "remarcações"],
  cancel: ["cancelamento", "cancelamentos"],
  duplicate: ["já cadastrada", "já cadastradas"],
};

const vezes = (n: number, [um, varios]: [string, string]) => `${n} ${n === 1 ? um : varios}`;

/** ["a", "b", "c"] → "a, b e c". */
function emLista(itens: string[]) {
  return itens.length < 2 ? itens.join("") : `${itens.slice(0, -1).join(", ")} e ${itens.at(-1)}`;
}

/**
 * `junto`: e-mails que entraram na linha de outra passagem do mesmo lote (compra +
 * lembrete, por exemplo). Não são passagens a mais nem "já cadastradas".
 */
export function resumoDaRevisao(contagem: Record<Tipo, number> & { junto?: number }): string {
  const ordem: Tipo[] = ["new", "update", "cancel", "duplicate"];
  const total = ordem.reduce((n, t) => n + contagem[t], 0);
  const partes = ordem.filter((t) => contagem[t]).map((t) => vezes(contagem[t], NOMES[t]));
  const juntos = contagem.junto
    ? `; mais ${vezes(contagem.junto, ["e-mail da mesma passagem", "e-mails das mesmas passagens"])}`
    : "";
  return `${vezes(total, ["passagem encontrada", "passagens encontradas"])}: ${emLista(partes)}${juntos}`;
}

export function resultadoDaImportacao(r: {
  imported: number;
  updated: number;
  cancelled: number;
}): string {
  const partes = (
    [
      [r.imported, NOMES.new],
      [r.updated, NOMES.update],
      [r.cancelled, NOMES.cancel],
    ] as const
  )
    .filter(([n]) => n)
    .map(([n, nome]) => vezes(n, [...nome]));
  return partes.length ? `Importadas: ${emLista(partes)}.` : "Nada foi importado.";
}

const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

/** "qua 09/12/2026 às 07:00", do horário local do aeroporto como veio no e-mail. */
function quando(local: string) {
  if (!local) return "";
  const dia = new Date(`${local.slice(0, 10)}T12:00:00Z`).getUTCDay();
  const data = local.slice(0, 10).split("-").reverse().join("/");
  return `${SEMANA[dia]} ${data} às ${local.slice(11, 16)}`;
}

export function vistaDoCandidato(
  d: Pick<BookingDraft, "airline" | "locator" | "amount" | "miles" | "status" | "legs">,
) {
  const milhas = Number(d.miles);
  return {
    rota: d.legs.map((l) => `${l.origin} → ${l.destination}`).join(" · "),
    quando: quando(d.legs[0]?.departure_local ?? ""),
    apoio: [
      airlineName(d.airline),
      d.locator ? `localizador ${d.locator}` : null,
      d.amount ? `R$ ${d.amount}` : milhas ? `${milhas.toLocaleString("pt-BR")} milhas` : null,
      d.status === "cancelled" ? "cancelada" : null,
    ]
      .filter(Boolean)
      .join(", "),
  };
}

/**
 * O que a leitura deixou marcado para conferir ("Conferir: ..."), guardado nas observações:
 * a pessoa precisa ver antes de importar, não só depois, na passagem.
 */
export function avisosDaLeitura(notas: string | null | undefined): string[] {
  const linhas = (notas ?? "").split("\n").map((l) => l.trim());
  return [...new Set(linhas.filter((l) => l.startsWith("Conferir:")))];
}

/** O "antes e depois" de um e-mail que mexe em passagem já cadastrada: uma frase por trecho. */
export function linhasDaMudanca(m: Mudanca | undefined): string[] {
  if (!m) return [];
  return [
    ...m.muda.map((t) => `${t.rota}: antes ${quando(t.antes)}; depois ${quando(t.depois)}.`),
    ...m.entra.map((t) => `${t.rota}: trecho novo, ${quando(t.depois)}.`),
    ...m.sai.map((t) => `${t.rota} de ${quando(t.antes)}: sai da passagem.`),
  ];
}

/**
 * Texto da linha de um e-mail que entrou na passagem de outra linha do mesmo lote
 * (resposta do dono em 04/12: diz o código; sem código, a rota e o dia).
 */
export function textoDoJunto(d: Pick<BookingDraft, "locator" | "legs"> | undefined): string {
  if (!d) return "Junto com outra linha";
  const codigo = d.locator.trim().toUpperCase();
  if (codigo) return `Junto com a passagem ${codigo}`;
  const l = d.legs[0];
  if (!l) return "Junto com outra linha";
  return `Junto com a passagem de ${l.origin} → ${l.destination}, ${quando(l.departure_local).split(" às ")[0]}`;
}
