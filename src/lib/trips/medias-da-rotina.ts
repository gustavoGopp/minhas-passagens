import { cidadeDe, cidadeDoTrecho } from "@/lib/prices/resolvidas";
import { vezes } from "./gastos";
import type { RouteLine } from "./reports";

/**
 * O preço médio de voo da ida e da volta, entre a cidade de casa e a cidade aonde a pessoa
 * mais vai. Ônibus fica de fora: a média diz se a passagem de avião está cara.
 */
export function mediasDaRotina(
  rotas: RouteLine[],
  homeCity: string | null,
): { nome: string; cents: number; apoio: string }[] {
  if (!homeCity) return [];
  const casa = cidadeDoTrecho(homeCity);
  const voos = rotas
    .filter((r) => !r.onibus)
    .map((r) => {
      const [de, para] = r.route.split("→").map(cidadeDe);
      return { ...r, de, para };
    })
    .filter((r) => (r.de === casa) !== (r.para === casa));
  const porCidade = new Map<string, number>();
  for (const v of voos) {
    const outra = v.de === casa ? v.para : v.de;
    porCidade.set(outra, (porCidade.get(outra) ?? 0) + v.legs);
  }
  const [outra] = [...porCidade].sort((a, b) => b[1] - a[1])[0] ?? [];
  const media = (nome: string, doSentido: typeof voos) => {
    const legs = doSentido.reduce((t, v) => t + v.legs, 0);
    if (!legs) return [];
    const soma = doSentido.reduce((t, v) => t + v.avgCents * v.legs, 0);
    return [{ nome, cents: Math.round(soma / legs), apoio: vezes(legs, "voo", "voos") }];
  };
  return [
    ...media(
      "Preço médio da ida",
      voos.filter((v) => v.de === casa && v.para === outra),
    ),
    ...media(
      "Preço médio da volta",
      voos.filter((v) => v.para === casa && v.de === outra),
    ),
  ];
}
