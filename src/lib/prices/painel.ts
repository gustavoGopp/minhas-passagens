/**
 * A tela Preços com muitos monitores: o placar por situação, a busca, a lista por rota e a
 * lista por data. Só arruma o que já existe; nenhuma conta de alvo é feita aqui. Lógica pura.
 */
import { findAirport, findForeignAirport } from "@/lib/airports";
import { MONTH_NAMES } from "@/lib/calendar/grid";
import { cidadeCurta } from "@/lib/dia-do-voo/janela";
import { weekday } from "@/lib/holidays/dates";
import { reaisCurtos, type TipoDeEstado } from "./lista";
import { describeRule, WEEKDAYS_PT } from "./rule";
import type { MonitorRule } from "./types";

/** Até este número de monitores, a tela mostra um por um, com o gráfico grande. */
export const POUCOS_MONITORES = 5;

export type Faixa = "alvo" | "perto" | "acima" | "sem-preco" | "parado";
const FAIXAS: Faixa[] = ["alvo", "perto", "acima", "sem-preco", "parado"];

export function faixaDe(tipo: TipoDeEstado): Faixa {
  if (tipo === "alvo" || tipo === "perto" || tipo === "acima") return tipo;
  return tipo === "sem-preco" || tipo === "sem-checagem" || tipo === "ja-partiram"
    ? "sem-preco"
    : "parado";
}

/** "qui 07/01". */
export const diaCurto = (data: string) =>
  `${WEEKDAYS_PT[weekday(data)].slice(0, 3)} ${data.slice(8, 10)}/${data.slice(5, 7)}`;

/** O nome do monitor; sem nome, de que datas ele trata (a rota já está no título do grupo). */
export function tituloDe(nome: string | null, rule: MonitorRule): string {
  if (nome) return nome;
  if (rule.kind === "weekly") {
    const dias = [...new Set(rule.slots.map((s) => WEEKDAYS_PT[s.weekday]))];
    return `Toda semana: ${new Intl.ListFormat("pt-BR").format(dias)}`;
  }
  if (rule.kind !== "dates" || !rule.ranges.length) return describeRule(rule);
  const [r, ...resto] = rule.ranges;
  const primeira =
    r.start === r.end ? diaCurto(r.start) : `${diaCurto(r.start)} a ${diaCurto(r.end)}`;
  if (!resto.length) return primeira;
  return `${primeira} e mais ${resto.length} ${resto.length === 1 ? "data" : "datas"}`;
}

interface NaTela {
  origem: string;
  destino: string;
  titulo: string;
  tipo: TipoDeEstado;
}

export interface ItemDoPainel extends NaTela {
  id: string;
  precoCents: number | null;
  alvoCents: number;
}

/** O voo mais barato de um dia, na última checagem de um monitor. */
export interface PrecoDeUmDia extends NaTela {
  monitorId: string;
  /** "2027-01-18" e "06:10", no horário do aeroporto de saída. */
  data: string;
  hora: string;
  companhia: string;
  precoCents: number;
}

export function contar(itens: { tipo: TipoDeEstado }[]): Record<Faixa, number> {
  const c: Record<Faixa, number> = { alvo: 0, perto: 0, acima: 0, "sem-preco": 0, parado: 0 };
  for (const i of itens) c[faixaDe(i.tipo)]++;
  return c;
}

export interface Filtro {
  ver: Faixa | null;
  por: "rota" | "data";
  q: string;
}

type DoEndereco = string | string[] | undefined;

export function filtroDoEndereco(p: {
  ver?: DoEndereco;
  por?: DoEndereco;
  q?: DoEndereco;
}): Filtro {
  return {
    ver: FAIXAS.find((f) => f === p.ver) ?? null,
    por: p.por === "data" ? "data" : "rota",
    q: typeof p.q === "string" ? p.q.trim().slice(0, 60) : "",
  };
}

export function enderecoDoPainel(f: Filtro): string {
  const p = new URLSearchParams();
  if (f.ver) p.set("ver", f.ver);
  if (f.por === "data") p.set("por", "data");
  if (f.q) p.set("q", f.q);
  return p.size ? `/app/monitor?${p}` : "/app/monitor";
}

const semAcento = (t: string) =>
  t
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

const rotaDe = (i: NaTela) => `${cidadeCurta(i.origem)} → ${cidadeCurta(i.destino)}`;

/** "Rio de Janeiro", "Guarulhos": a cidade inteira, além do nome curto da rota. */
const cidade = (iata: string) => (findAirport(iata) ?? findForeignAirport(iata))?.city ?? "";

/** Por situação e por texto: nome do monitor, código do aeroporto ou cidade. */
export function filtrar<T extends NaTela>(itens: T[], f: Pick<Filtro, "ver" | "q">): T[] {
  const q = semAcento(f.q);
  return itens.filter(
    (i) =>
      (!f.ver || faixaDe(i.tipo) === f.ver) &&
      semAcento(
        `${i.titulo} ${i.origem} ${i.destino} ${rotaDe(i)} ${cidade(i.origem)} ${cidade(i.destino)}`,
      ).includes(q),
  );
}

/** Mais perto do alvo primeiro; sem preço depois; parados por último. */
export function pertoDoAlvo(a: ItemDoPainel, b: ItemDoPainel): number {
  const peso = (i: ItemDoPainel) =>
    i.precoCents != null ? i.precoCents / i.alvoCents : faixaDe(i.tipo) === "parado" ? 2e9 : 1e9;
  return peso(a) - peso(b) || a.titulo.localeCompare(b.titulo, "pt-BR");
}

export interface Rota<T extends ItemDoPainel> {
  titulo: string;
  itens: T[];
  /** O menor preço da rota agora; null sem nenhum preço. */
  menorCents: number | null;
}

/** Uma rota por par de cidades (SDU e GIG são Rio), a mais monitorada primeiro. */
export function porRota<T extends ItemDoPainel>(itens: T[]): Rota<T>[] {
  const mapa = new Map<string, T[]>();
  for (const i of itens) mapa.set(rotaDe(i), [...(mapa.get(rotaDe(i)) ?? []), i]);
  return [...mapa]
    .map(([titulo, grupo]) => {
      const precos = grupo.flatMap((i) => i.precoCents ?? []);
      return {
        titulo,
        itens: grupo.sort(pertoDoAlvo),
        menorCents: precos.length ? Math.min(...precos) : null,
      };
    })
    .sort((a, b) => b.itens.length - a.itens.length || a.titulo.localeCompare(b.titulo, "pt-BR"));
}

/** Com alvos diferentes no mesmo dia, vale a melhor situação: nenhum "no alvo" some. */
const melhorTipo = (a: TipoDeEstado, b: TipoDeEstado) =>
  FAIXAS.indexOf(faixaDe(a)) <= FAIXAS.indexOf(faixaDe(b)) ? a : b;

/** Os dias com preço, por mês; no mesmo dia e na mesma rota, só o mais barato. */
export function porData<T extends PrecoDeUmDia>(dias: T[]): { titulo: string; dias: T[] }[] {
  const melhor = new Map<string, T>();
  for (const d of dias) {
    const chave = `${d.data}|${rotaDe(d)}`;
    const atual = melhor.get(chave);
    if (!atual) {
      melhor.set(chave, d);
      continue;
    }
    const tipo = melhorTipo(d.tipo, atual.tipo);
    const troca =
      d.precoCents < atual.precoCents || (d.precoCents === atual.precoCents && tipo !== atual.tipo);
    melhor.set(chave, { ...(troca ? d : atual), tipo });
  }
  const meses = new Map<string, T[]>();
  const emOrdem = [...melhor.values()].sort((a, b) =>
    `${a.data}${a.hora}`.localeCompare(`${b.data}${b.hora}`),
  );
  for (const d of emOrdem) {
    const titulo = `${MONTH_NAMES[Number(d.data.slice(5, 7)) - 1]} de ${d.data.slice(0, 4)}`;
    meses.set(titulo, [...(meses.get(titulo) ?? []), d]);
  }
  return [...meses].map(([titulo, doMes]) => ({ titulo, dias: doMes }));
}

/** "R$ 11 abaixo do alvo", em reais inteiros; diferença de centavos conta como R$ 1. */
export function comparado(precoCents: number, alvoCents: number): string {
  const d = precoCents - alvoCents;
  if (!d) return "igual ao alvo";
  const reais = reaisCurtos(Math.max(1, Math.round(Math.abs(d) / 100)) * 100);
  return `${reais} ${d < 0 ? "abaixo" : "acima"} do alvo`;
}
