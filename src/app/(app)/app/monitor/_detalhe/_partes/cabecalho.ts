import { reaisCurtos, type EntradaDaLinha, type LinhaDoMonitor } from "@/lib/prices/lista";

type Monitor = Pick<EntradaDaLinha["monitor"], "name" | "origin" | "destination" | "target_cents">;

/**
 * Cabeçalho do monitor por dentro (L4 da auditoria de telas): a rota e o alvo uma vez só.
 * Sem nome, a rota já é o título e a linha de baixo traz só os dias e horários. O alvo
 * fica na linha de detalhes; da linha de apoio da lista sai a parte "rota · alvo" e fica
 * o resto (o que fazer, o voo mais barato, os próximos feriados).
 */
export function cabecalhoDoMonitor(
  linha: Pick<LinhaDoMonitor, "apoio">,
  m: Monitor,
  regra: string,
): { subtitulo: string; apoio: string } {
  const rota = `${m.origin} → ${m.destination}`;
  const alvo = reaisCurtos(m.target_cents);
  const repetido = [`${rota} · alvo ${alvo}`, `Alvo ${alvo}`].find((p) =>
    linha.apoio.startsWith(p),
  );
  const apoio = repetido ? linha.apoio.slice(repetido.length).replace(/^\.\s*/, "") : linha.apoio;
  return { subtitulo: m.name ? `${rota} · ${regra}` : regra, apoio };
}
