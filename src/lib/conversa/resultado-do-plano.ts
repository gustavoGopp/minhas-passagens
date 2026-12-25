/** O título do resultado: quantos foram feitos, sem dizer "feito" do que não foi. Lógica pura. */
import type { Linha } from "./plano-tipos";

const quantos = (n: number, um: string, varios: string) =>
  n ? [n === 1 ? `Um ${um}.` : `${n} ${varios}.`] : [];

export function tituloDoResultado(linhas: Linha[], desfazendo = false): string {
  const conta = (e: Linha["estado"]) => linhas.filter((l) => l.estado === e).length;
  const feitos = conta("feito");
  const total = linhas.length;
  if (feitos === total) {
    if (desfazendo) return "Desfeito.";
    return total === 1 ? "Pronto, feito." : `Pronto, fiz os ${total}.`;
  }
  const incertos = conta("incerto");
  const comeco = feitos
    ? `${desfazendo ? "Desfiz" : "Fiz"} ${feitos} de ${total}.`
    : incertos === total
      ? ""
      : `Não ${desfazendo ? "desfiz" : "fiz"} ${total === 1 ? "esse" : `nenhum dos ${total}`}.`;
  return [
    comeco,
    ...quantos(conta("falhou"), "não gravou", "não gravaram"),
    ...quantos(
      conta("fora"),
      desfazendo ? "ficou como está" : "ficou sem fazer",
      desfazendo ? "ficaram como estão" : "ficaram sem fazer",
    ),
    ...(incertos
      ? [
          feitos || incertos < total
            ? `Não consegui confirmar ${incertos === 1 ? "um" : incertos}.`
            : `Não consegui confirmar ${incertos} de ${total}.`,
        ]
      : []),
  ]
    .filter(Boolean)
    .join(" ");
}
