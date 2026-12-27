/** As semanas da rotina na aba Viagens, uma linha para cada. Lógica pura. */
import { partesDoVoo } from "./partes-do-voo";
import { MONTH_NAMES } from "@/lib/calendar/grid";
import type { Perna, Semana } from "@/lib/semanas/semanas";
import { ddmm } from "@/lib/semanas/textos";
import { isBus } from "@/lib/trips/airlines";

export type Qual = "ida" | "volta";
export interface Lado {
  qual: Qual;
  perna: Perna;
}

export interface LinhaDaSemana {
  inicio: string;
  /** O último dia da viagem: diz em que mês a semana aparece. */
  ate: string;
  /** `folga`: nada comprado e nada a comprar. */
  tipo: "pronta" | "falta" | "folga";
  /** "10 a 14/01". */
  dias: string;
  /** "dom 17:30, falta a volta". */
  texto: string;
  lados: Lado[];
  /** Os "Não viajo" desta semana, para desfazer. */
  marcas: string[];
  semana: Semana;
}

/** "10 a 14/01"; na virada do mês, "31/01 a 04/02". */
export function periodo(de: string, ate: string): string {
  if (de === ate) return ddmm(de);
  return `${de.slice(0, 7) === ate.slice(0, 7) ? de.slice(8, 10) : ddmm(de)} a ${ddmm(ate)}`;
}

function textoDoLado({ qual, perna }: Lado): string {
  switch (perna.tipo) {
    case "comprada":
    case "sem-uso": {
      const { semana, hora } = partesDoVoo(perna.voo);
      const como = isBus(perna.voo.airline) ? " de ônibus" : "";
      return `${semana} ${hora}${como}${perna.tipo === "sem-uso" ? " que não vou usar" : ""}`;
    }
    case "falta":
      return `falta a ${qual}`;
    case "outro-meio":
      return `${qual} por outro meio`;
    case "sem-viagem":
      return `não vou na ${qual}`;
    case "feriado":
      return `${qual} dispensada pelo feriado`;
    case "passou":
      return `a ${qual} já passou`;
  }
}

const diasDoLado = ({ perna }: Lado): string[] => {
  if (perna.tipo === "falta") return perna.datas;
  return perna.tipo === "comprada" || perna.tipo === "sem-uso" ? [partesDoVoo(perna.voo).dia] : [];
};

export function linhaDaSemana(s: Semana): LinhaDaSemana {
  const lados = (["ida", "volta"] as const).flatMap((qual) => {
    const perna = s[qual];
    return perna ? [{ qual, perna }] : [];
  });
  const marcas = lados.flatMap(({ perna }) => (perna.tipo === "sem-viagem" ? perna.marcas : []));
  const dias = lados.flatMap(diasDoLado).sort();
  const base = { inicio: s.inicio, lados, marcas, semana: s };
  if (!dias.length && !lados.some((l) => l.perna.tipo === "outro-meio")) {
    const semViagem = lados.some((l) => l.perna.tipo === "sem-viagem");
    const motivo = semViagem ? "Você não viaja" : "Não precisa viajar";
    return {
      ...base,
      tipo: "folga",
      ate: s.fim,
      dias: periodo(s.inicio, s.fim),
      texto: [...s.feriados, motivo].join(". "),
    };
  }
  const [de, ate] = [dias[0] ?? s.inicio, dias.at(-1) ?? s.fim];
  const faltam = lados.filter((l) => l.perna.tipo === "falta").length;
  const texto = faltam === 2 ? "Faltam a ida e a volta" : lados.map(textoDoLado).join(", ");
  return {
    ...base,
    tipo: faltam ? "falta" : "pronta",
    ate,
    dias: periodo(de, ate),
    texto: [texto, ...s.feriados].join(". "),
  };
}

export function porMes(linhas: LinhaDaSemana[]): { mes: string; linhas: LinhaDaSemana[] }[] {
  const meses = new Map<string, LinhaDaSemana[]>();
  for (const l of linhas) {
    const mes = l.ate.slice(0, 7);
    meses.set(mes, [...(meses.get(mes) ?? []), l]);
  }
  return [...meses].map(([mes, doMes]) => ({
    mes: MONTH_NAMES[Number(mes.slice(5)) - 1],
    linhas: doMes,
  }));
}

/** "Faltam 5 trechos até 20/02." */
export function faltamAte(semanas: Semana[]): string {
  const n = semanas.flatMap((s) => [s.ida, s.volta]).filter((p) => p?.tipo === "falta").length;
  const ate = ddmm(semanas.at(-1)?.fim ?? "");
  if (!n) return `Tudo comprado até ${ate}.`;
  return n === 1 ? `Falta 1 trecho até ${ate}.` : `Faltam ${n} trechos até ${ate}.`;
}
