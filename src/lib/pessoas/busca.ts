/**
 * Buscas de preço para outras pessoas (14 exemplos aprovados pelo dono em 27/12/2026, em
 * busca.test.ts): o que o formulário aceita, e o que a aba Pessoas mostra. Lógica pura.
 */
import { isKnownAirport, listAirports } from "@/lib/airports";
import { cidadeCurta } from "@/lib/dia-do-voo/janela";
import { addDays, diffDays, weekday } from "@/lib/holidays/dates";
import { normalizeAirline } from "@/lib/prices/filter";
import { reaisCurtos } from "@/lib/prices/lista";
import { cidadeDoTrecho } from "@/lib/prices/resolvidas";
import { WEEKDAYS_PT } from "@/lib/prices/rule";
import type { MonitorInput } from "@/lib/prices/schema";
import type { MonitorRule } from "@/lib/prices/types";
import { jaPassou } from "@/lib/prices/vencidos";
import { airlineName } from "@/lib/trips/airlines";
import { parseMoney } from "@/lib/trips/money";

/** Uma busca olha até um ano à frente. */
const SEMANAS = 52;
const MAX_NOME = 40;
/** "Pode variar": dias a mais e a menos. */
export const VARIACOES = [0, 1, 2, 3] as const;

/** Os campos como a pessoa digitou. */
export interface FormularioDaBusca {
  para: string;
  de: string;
  ate: string;
  ida: string;
  volta: string;
  varia: string;
  teto: string;
  conexao: boolean;
}

const semAcento = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Mn}/gu, "")
    .toLowerCase()
    .trim();
/** Como a pessoa chama a cidade, quando o começo do nome serviria a várias. */
const APELIDO: Record<string, string> = { rio: "rio de janeiro", sampa: "sao paulo" };

/** Código ou cidade: "SDU", "Salvador", "Salvador (SSA)". Na dúvida entre dois, pergunta. */
export function aeroportoDigitado(texto: string): { iata: string } | { erro: string } {
  const codigo = (/\(([a-z]{3})\)\s*$/i.exec(texto)?.[1] ?? texto).trim().toUpperCase();
  if (/^[A-Z]{3}$/.test(codigo) && isKnownAirport(codigo)) return { iata: codigo };
  const t = semAcento(texto);
  const cidade = APELIDO[t] ?? t;
  const achados = cidade
    ? listAirports().filter((a) => semAcento(cidadeDoTrecho(a.city)) === cidade)
    : [];
  if (achados.length === 1) return { iata: achados[0].iata };
  if (achados.length)
    return {
      erro: `${texto.trim()} tem mais de um aeroporto. Escreva o código: ${achados
        .map((a) => `${a.iata} (${a.name})`)
        .join(" ou ")}.`,
    };
  return {
    erro: texto.trim()
      ? `Não conheço o aeroporto "${texto.trim()}". Escreva a cidade ou o código de 3 letras.`
      : "Diga de onde sai e para onde vai.",
  };
}

function dataCerta(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const d = new Date(`${iso}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
}

type Lida = { ok: true; para: string; trechos: MonitorInput[] } | { ok: false; erro: string };

/** O formulário vira uma busca por sentido. `nomes`: as pessoas que já estão na aba. */
export function lerBusca(f: FormularioDaBusca, ctx: { hoje: string; nomes: string[] }): Lida {
  const nao = (erro: string): Lida => ({ ok: false, erro });
  const nome = f.para.trim().replace(/\s+/g, " ");
  if (!nome) return nao("Diga para quem é a passagem.");
  if (nome.length > MAX_NOME) return nao(`O nome pode ter até ${MAX_NOME} letras.`);
  const [de, ate] = [f.de, f.ate].map(aeroportoDigitado);
  if ("erro" in de) return nao(de.erro);
  if ("erro" in ate) return nao(ate.erro);
  if (de.iata === ate.iata) return nao("A saída e o destino estão iguais.");
  const varia = VARIACOES.find((v) => String(v) === f.varia);
  if (varia === undefined) return nao("Escolha quantos dias a viagem pode variar.");
  if (!dataCerta(f.ida)) return nao("Escolha o dia da ida.");
  if (f.volta && !dataCerta(f.volta)) return nao("O dia da volta não existe.");
  if (addDays(f.ida, varia) <= ctx.hoje) return nao("A viagem precisa ser de amanhã em diante.");
  if (f.volta && f.volta < f.ida) return nao("A volta está antes da ida.");
  if (addDays(f.volta || f.ida, varia) > addDays(ctx.hoje, SEMANAS * 7))
    return nao("O app olha no máximo um ano à frente.");
  const teto = parseMoney(f.teto);
  if (!teto.ok || !teto.cents || teto.cents < 0)
    return nao(`Diga até quanto pagar, em reais.${teto.ok ? "" : ` ${teto.message}`}`);
  const cents = teto.cents;

  const trecho = (origin: string, destination: string, dia: string): MonitorInput => ({
    name: "",
    kind: "dates",
    origin,
    destination,
    rule: {
      kind: "dates",
      ranges: [
        { start: addDays(dia, -varia), end: addDays(dia, varia), from: "00:00", to: "23:59" },
      ],
    },
    horizon_weeks: SEMANAS,
    // Um valor só: até aqui avisa, acima não.
    target_cents: cents,
    margin_cents: 0,
    margin_pct: null,
    airlines: [],
    allow_connections: f.conexao,
    max_duration_min: null,
    frequency: "daily",
    provider: "travelpayouts",
    active: true,
  });
  return {
    ok: true,
    para: ctx.nomes.find((n) => semAcento(n) === semAcento(nome)) ?? nome,
    trechos: [
      trecho(de.iata, ate.iata, f.ida),
      ...(f.volta ? [trecho(ate.iata, de.iata, f.volta)] : []),
    ],
  };
}

const intervalo = (rule: MonitorRule) => (rule.kind === "dates" ? rule.ranges[0] : undefined);

/** Uma busca gravada, de volta aos campos: cada sentido se edita sozinho. */
export function daBuscaParaOFormulario(
  b: Pick<
    MonitorInput,
    "origin" | "destination" | "rule" | "target_cents" | "allow_connections"
  > & {
    para: string;
  },
): FormularioDaBusca {
  const r = intervalo(b.rule);
  const varia = r ? Math.floor(diffDays(r.start, r.end) / 2) : 0;
  return {
    para: b.para,
    de: b.origin,
    ate: b.destination,
    ida: r ? addDays(r.start, varia) : "",
    volta: "",
    varia: String(varia),
    teto: (b.target_cents / 100).toFixed(2).replace(".", ",").replace(/,00$/, ""),
    conexao: b.allow_connections,
  };
}

export type TipoDaBusca = "dentro" | "acima" | "sem-preco" | "falhou" | "encerrada";

export interface LinhaDaBusca {
  titulo: string;
  quando: string;
  estado: { tipo: TipoDaBusca; texto: string };
  preco: string | null;
}

export interface BuscaGravada {
  origin: string;
  destination: string;
  rule: MonitorRule;
  target_cents: number;
  active: boolean;
  comprada_em: string | null;
  last_error: string | null;
}

/** O voo mais barato da última checagem. */
export interface PrecoDaBusca {
  cents: number;
  data: string;
  hora: string;
  companhia: string;
}

const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const dia = (iso: string) => `${WEEKDAYS_PT[weekday(iso)].slice(0, 3)} ${ddmm(iso)}`;

/** "sex 12/02", "de 10 a 14/02, o dia mais barato". */
export function diasDaBusca(rule: MonitorRule): string {
  const r = intervalo(rule);
  if (!r) return "";
  if (r.start === r.end) return dia(r.start);
  const mesmoMes = r.start.slice(0, 7) === r.end.slice(0, 7);
  return `de ${mesmoMes ? r.start.slice(8, 10) : ddmm(r.start)} a ${ddmm(r.end)}, o dia mais barato`;
}

export const rotaDaBusca = (b: Pick<BuscaGravada, "origin" | "destination">) =>
  `${cidadeCurta(b.origin)} → ${cidadeCurta(b.destination)}`;

/** A busca acabou: comprada, ou com todos os dias no passado. */
export function encerrada(b: BuscaGravada, hoje: string): string | null {
  if (b.comprada_em) return "Comprada";
  if (jaPassou(b.rule, hoje)) return "A data passou";
  return b.active ? null : "Parada";
}

function estadoDe(b: BuscaGravada, preco: PrecoDaBusca | null): LinhaDaBusca["estado"] {
  if (b.last_error) return { tipo: "falhou", texto: "A última busca falhou" };
  if (!preco) return { tipo: "sem-preco", texto: "Ainda sem preço" };
  const passa = preco.cents - b.target_cents;
  return passa > 0
    ? { tipo: "acima", texto: `${reaisCurtos(passa)} acima do teto` }
    : { tipo: "dentro", texto: "Dentro do teto" };
}

export function linhaDaBusca(e: {
  busca: BuscaGravada;
  preco: PrecoDaBusca | null;
  hoje: string;
}): LinhaDaBusca {
  const { busca, hoje } = e;
  const fim = encerrada(busca, hoje);
  const estado: LinhaDaBusca["estado"] = fim
    ? { tipo: "encerrada", texto: fim }
    : estadoDe(busca, e.preco);
  // Com a busca encerrada ou falhada, um preço antigo pareceria de agora.
  const preco = estado.tipo === "dentro" || estado.tipo === "acima" ? e.preco : null;
  return {
    titulo: rotaDaBusca(busca),
    quando: preco
      ? `${dia(preco.data)} às ${preco.hora}, ${airlineName(normalizeAirline(preco.companhia))}`
      : diasDaBusca(busca.rule),
    estado,
    preco: preco ? reaisCurtos(preco.cents) : null,
  };
}

/** As buscas abertas por pessoa, na ordem em que foram criadas, e as encerradas à parte. */
export function porPessoa<T extends { para: string; linha: { estado: { tipo: string } } }>(
  buscas: T[],
): { pessoas: { para: string; buscas: T[] }[]; encerradas: T[] } {
  const grupos = new Map<string, T[]>();
  const encerradas: T[] = [];
  for (const b of buscas) {
    if (b.linha.estado.tipo === "encerrada") encerradas.push(b);
    else grupos.set(b.para, [...(grupos.get(b.para) ?? []), b]);
  }
  return { pessoas: [...grupos].map(([para, dela]) => ({ para, buscas: dela })), encerradas };
}

/** Os aeroportos para a lista de sugestões do campo: "SSA", "Salvador, …". */
export const sugestoesDeAeroporto = () =>
  listAirports().map((a) => ({ iata: a.iata, nome: `${a.city}, ${a.name}` }));
