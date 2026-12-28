/**
 * Linha de cada monitor na tela Preços: nome, situação (tipo e palavra; o ícone
 * vem do tipo) e uma linha de apoio. Lógica pura.
 */
import { weekday } from "@/lib/holidays/dates";
import { airlineName } from "@/lib/trips/airlines";
import { formatBRL } from "@/lib/trips/summary";
import { nearThreshold } from "./alerts";
import { normalizeAirline } from "./filter";
import { WEEKDAYS_PT } from "./rule";
import type { MonitorConfig, MonitorKind } from "./types";

export type TipoDeEstado =
  | "alvo"
  | "perto"
  | "acima"
  | "sem-preco"
  | "sem-checagem"
  | "pausado"
  | "sem-datas"
  | "ja-passou"
  | "ja-partiram"
  | "sem-chave"
  | "falhou";

export interface EntradaDaLinha {
  monitor: Pick<
    MonitorConfig,
    "origin" | "destination" | "target_cents" | "margin_cents" | "margin_pct"
  > & {
    name: string | null;
    kind: MonitorKind;
    active: boolean;
    last_error: string | null;
  };
  /** A pessoa tem a chave da fonte de preços deste monitor. */
  temChave: boolean;
  /** Datas que o monitor checa daqui para a frente. */
  datas: number;
  /** Todas as datas escolhidas já passaram (src/lib/prices/vencidos.ts). */
  jaPassou?: boolean;
  /** O que `ultimoPreco` devolve: o menor preço e o da mesma data na checagem anterior. */
  ultima: { preco: number | null; anterior: number | null; jaPartiram?: true } | null;
  /** O voo mais barato da última checagem, se houver. */
  maisBarato: {
    data: string;
    hora: string;
    companhia: string;
    /** false: só a fonte grátis viu, e o preço pode já não existir. */
    confirmado?: boolean;
  } | null;
  /** Para monitor de feriadão: "Próximos: Natal (25 a 27/12)…". */
  proximos?: string;
}

export interface LinhaDoMonitor {
  titulo: string;
  estado: { tipo: TipoDeEstado; palavra: string; resto: string };
  /** Preço grande à direita, só quando há preço. */
  preco: string | null;
  apoio: string;
}

/** "R$ 239"; com centavos só quando há ("R$ 239,50"). */
export function reaisCurtos(cents: number): string {
  return formatBRL(cents).replace(/,00$/, "");
}

function estadoDe(e: EntradaDaLinha): TipoDeEstado {
  const m = e.monitor;
  if (e.jaPassou) return "ja-passou";
  if (!m.active) return "pausado";
  if (!e.temChave) return "sem-chave";
  if (m.last_error) return "falhou";
  if (!e.datas) return "sem-datas";
  if (!e.ultima) return "sem-checagem";
  const p = e.ultima.preco;
  if (p == null) return e.ultima.jaPartiram ? "ja-partiram" : "sem-preco";
  if (p <= m.target_cents) return "alvo";
  return p <= nearThreshold(m) ? "perto" : "acima";
}

const PALAVRA: Record<TipoDeEstado, string> = {
  alvo: "No alvo",
  perto: "Perto do alvo",
  acima: "Acima do alvo",
  "sem-preco": "Sem preço na última checagem",
  "sem-checagem": "Sem checagem ainda",
  pausado: "Pausado",
  "sem-datas": "Sem datas para checar",
  "ja-partiram": "Os voos com preço já partiram",
  "ja-passou": "As datas já passaram",
  "sem-chave": "Falta a chave da fonte de preços",
  falhou: "A última checagem falhou",
};

/** "seg 07/12 às 06:10, Gol. Caiu de R$ 264." */
function apoioComPreco(e: EntradaDaLinha, preco: number): string {
  const partes: string[] = [];
  const b = e.maisBarato;
  if (b) {
    const dia = `${WEEKDAYS_PT[weekday(b.data)].slice(0, 3)} ${b.data.slice(8, 10)}/${b.data.slice(5, 7)}`;
    partes.push(`${dia} às ${b.hora}, ${airlineName(normalizeAirline(b.companhia))}.`);
  }
  const antes = e.ultima?.anterior;
  if (antes != null && antes !== preco) {
    partes.push(`${antes > preco ? "Caiu" : "Subiu"} de ${reaisCurtos(antes)}.`);
  }
  if (b?.confirmado === false) partes.push("Não confirmado no Google.");
  return partes.join(" ");
}

/** "SDU → CGH · alvo R$ 250"; sem nome, a rota já é o título: "Alvo R$ 250". */
function rotaEAlvo(m: EntradaDaLinha["monitor"]): string {
  const alvo = reaisCurtos(m.target_cents);
  return m.name ? `${m.origin} → ${m.destination} · alvo ${alvo}` : `Alvo ${alvo}`;
}

/** Sem preço para mostrar: o alvo sempre à vista, e o que fazer quando há problema. */
function apoioSemPreco(e: EntradaDaLinha, tipo: TipoDeEstado): string {
  const m = e.monitor;
  const problema =
    tipo === "sem-chave"
      ? "Cole a chave em Ajustes → Chaves."
      : tipo === "falhou"
        ? (m.last_error ?? "")
        : tipo === "sem-datas"
          ? "Nenhuma data pela frente: edite ou apague o monitor."
          : tipo === "ja-passou"
            ? "Escolha outras datas ou apague o monitor."
            : null;
  if (problema != null) return `${rotaEAlvo(m)}. ${problema}`.trim();
  if (m.kind === "holiday" && e.proximos) return e.proximos;
  return rotaEAlvo(m);
}

export function linhaDoMonitor(e: EntradaDaLinha): LinhaDoMonitor {
  const m = e.monitor;
  const tipo = estadoDe(e);
  const comPreco = tipo === "alvo" || tipo === "perto" || tipo === "acima";
  const preco = comPreco ? (e.ultima?.preco ?? null) : null;
  const apoio = preco != null ? apoioComPreco(e, preco) : apoioSemPreco(e, tipo);
  return {
    titulo: m.name || `${m.origin} → ${m.destination}`,
    estado: {
      tipo,
      palavra: PALAVRA[tipo],
      resto: comPreco ? `de ${reaisCurtos(m.target_cents)}` : "",
    },
    preco: preco != null ? reaisCurtos(preco) : null,
    apoio,
  };
}
