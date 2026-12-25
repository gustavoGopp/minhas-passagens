/**
 * Quanto o voo atrasou, lido da frase sem IA (linha 14 da tabela aprovada em 24/12/2026).
 * "Atrasou 5 horas" é um tempo; "para as 23h30", uma hora do relógio. A conta decide se a
 * pessoa tem direito a outro voo ou ao dinheiro: o que não fecha, e a frase com qualquer
 * palavra que o app não conhece, vira pergunta. Lógica pura.
 */
import { simples } from "./datas-da-frase";

const DIA_MIN = 1440;
const MEIO_DIA_MIN = 720;

const ATE_QUINZE =
  "zero uma duas tres quatro cinco seis sete oito nove dez onze doze treze quatorze quinze dezesseis dezessete dezoito dezenove".split(
    " ",
  );
const DEZENAS: Record<string, number> = { vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50 };
const valorDe = (palavra: string) =>
  ({ um: 1, dois: 2, catorze: 14 })[palavra] ?? ATE_QUINZE.indexOf(palavra);
const UNIDADE = `um|dois|catorze|${ATE_QUINZE.join("|")}`;

/** Números por extenso viram algarismos, e as horas ficam num formato só. */
function preparar(frase: string): string {
  return (
    simples(frase)
      // Datas e o número do voo não são horas.
      .replace(
        /\bdia \d{1,2}\b(?:\/\d{1,2}(?:\/\d{2,4})?)?|\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g,
        "dia",
      )
      .replace(/\b(?:voo )?(?:[a-z]{2}|g3)[ -]?\d{3,4}\b/g, "voo")
      .replace(
        /\b(?:mais (?:do )?que|mais de|acima de|pass(?:ou|a) de)(?= \S+ (?:horas?|min))/g,
        "mais de",
      )
      .replace(/\bmeia[- ]noite\b/g, "0h00")
      .replace(/\bmeio[- ]dia\b/g, "12h00")
      .replace(/\bmeia hora\b/g, "30 minutos")
      .replace(
        new RegExp(`\\b(${Object.keys(DEZENAS).join("|")})(?: e (${UNIDADE}))?\\b`, "g"),
        (_, dezena: string, u?: string) => String(DEZENAS[dezena] + (u ? valorDe(u) : 0)),
      )
      .replace(new RegExp(`\\b(${UNIDADE})\\b`, "g"), (p) => String(valorDe(p)))
      // "Às 23 e 30", "das 9 e meia", "para as 9 da noite": sempre hora do relógio.
      .replace(/\b(d?as|pras) (\d{1,2}) e (meia|\d{2})\b(?! min)/g, (_, a, h, m) =>
        [a, `${h}h${m === "meia" ? "30" : m}`].join(" "),
      )
      .replace(/\b(d?as|pras) (\d{1,2})(?![\d:h]| ?h| min)/g, "$1 $2h")
  );
}

interface Relogio {
  hora: number;
  minuto: number | null;
  turno?: string;
  amanha: boolean;
}

const TEMPO =
  /\b(\d{1,2})(?::(\d{2})h?|( ?h(\d{2})?\b)| horas?\b)(?:(?: e)? (\d{1,2})(?![\d:]| ?h)(?: ?min[a-z]*)?|( e meia))?(?: da (manha|tarde|noite|madrugada))?|\b(\d{1,3}) ?min[a-z]*/g;
const ANTES_DE_DURACAO =
  /\batras[a-z]*(?: (?:em|de|e|previsto|total|mais|menos|quase|uns|umas|por|ja|cerca))* $|\b(?:mais de|quase|umas|uns|cerca de) $/;
const DEPOIS_DE_DURACAO = /^ (?:de atraso|atrasad|mais tarde|depois|a mais)/;
const DE_DURACAO = /\batras[a-z]*\b(?!.*\b(?:voo|onibus) de $).* de $/;
const ANTES_DE_RELOGIO =
  /\b(?:d?as|pras|para|pra|de|sai|sair|saindo|saida|saia|horario|partida|amanha) $/;

/** As palavras que não mudam a conta. Fora daqui ("até", "menos", "chega"), o app pergunta. */
const CONHECIDAS = new Set(
  `a as o os um uma uns umas e de do da dos das no na em por pelo pela para pra pras com que
  meu minha nosso nossa este esse voo aviao onibus passagem viagem ida volta dia hoje amanha
  agora ja so oi puxa nossa infelizmente atraso atrasou atrasado atrasada atrasaram atrasando
  sai sair saindo saida saia vai ir ser foi era esta ta estar estava ficou fica mudou mudaram
  passou passaram remarcado remarcaram remarcou adiado adiou adiaram novo nova horario partida
  hora horas previsto prevista estimado estimada total tempo mais quase cerca depois tarde vez
  disse disseram avisou avisaram informou informaram falaram companhia aerea eles azul gol latam
  santos dumont galeao congonhas guarulhos viracopos campinas sao paulo rio janeiro sp rj
  segunda terca quarta quinta sexta sabado domingo feira`.split(/\s+/),
);
const soConhecidas = (resto: string) =>
  resto
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .every((p) => CONHECIDAS.has(p));

/** Quantos minutos de atraso a frase diz; null quando não diz ou deixa dúvida. */
export const atrasoDito = (frase: string, saida: string): number | null =>
  lerAtraso(frase, saida) ?? null;

/** null é dúvida; undefined, a frase não fala de tempo (ou só da hora da saída). */
export function lerAtraso(frase: string, saida: string): number | null | undefined {
  const t = preparar(frase);
  const resto = t.replace(TEMPO, " ");
  if (resto === t && !/\d/.test(t)) return undefined;
  if (!soConhecidas(resto)) return null;
  const tempos: number[] = [];
  const relogios: Relogio[] = [];
  for (const m of t.matchAll(TEMPO)) {
    const antes = t.slice(0, m.index);
    const depois = t.slice(m.index + m[0].length);
    const [, h, minDoisPontos, comH, minH, mais, meia, turno, soMinutos] = m;
    // "Mais de 4 horas" já passou do limite de 4 horas.
    const ajuste = /\bmais de $/.test(antes) ? 1 : /\bquase $/.test(antes) ? -1 : 0;
    if (soMinutos) {
      tempos.push(Number(soMinutos) + ajuste);
      continue;
    }
    const hora = Number(h);
    const minutos = minDoisPontos ?? minH ?? mais ?? (meia ? "30" : undefined);
    if (hora > 23 || Number(minutos ?? 0) > 59) return null;
    const porExtenso = !comH && !minDoisPontos;
    const cedo = hora <= 12 && !turno;
    // "Sai em 2 horas" conta a partir de agora.
    if (/(?<!\batras[a-z]*) em $/.test(antes)) return null;
    // "O atraso passou para 3h", "sai 3 horas": tempo ou hora do relógio?
    if (cedo && /\batraso\b.*\b(?:para|pra) $/.test(antes)) return null;
    if (
      cedo &&
      porExtenso &&
      /\b(?:para|pra|sai|sair|saindo|amanha) $/.test(antes) &&
      !/^ (?:mais tarde|depois|atrasad|de atraso)/.test(depois)
    )
      return null;
    const deParaOutra = /^ (?:para|pra|pras|ate)\b/.test(depois);
    const duracao =
      !deParaOutra &&
      !minDoisPontos &&
      !turno &&
      (porExtenso || hora <= 12) &&
      (ANTES_DE_DURACAO.test(antes) || DE_DURACAO.test(antes) || DEPOIS_DE_DURACAO.test(depois));
    // "Atrasou 3:30": três horas e meia, ou às 3h30?
    if (
      minDoisPontos &&
      cedo &&
      (/\batras[a-z]*(?: de)? $/.test(antes) || !ANTES_DE_RELOGIO.test(antes))
    )
      return null;
    const relogio = Boolean(
      minDoisPontos || turno || ANTES_DE_RELOGIO.test(antes) || (comH && hora > 12),
    );
    if (duracao || (!relogio && (porExtenso || !minH))) {
      tempos.push(hora * 60 + Number(minutos ?? 0) + ajuste);
      continue;
    }
    // "2h30" sozinho: duas horas e meia, ou às 2h30 da manhã?
    if (!relogio && hora > 0) return null;
    relogios.push({
      hora: (turno === "tarde" || turno === "noite") && hora < 12 ? hora + 12 : hora,
      minuto: minutos === undefined ? null : Number(minutos),
      turno,
      amanha: /\bamanha(?: (?:as|a))? $/.test(antes) || /^ (?:de )?amanha\b/.test(depois),
    });
  }
  return conferir(tempos, relogios, saida);
}

/** Tudo o que a frase disse precisa dar a mesma conta. */
function conferir(tempos: number[], relogios: Relogio[], saida: string): number | null | undefined {
  const [h, min] = [Number(saida.slice(11, 13)), Number(saida.slice(14, 16))];
  const ehASaida = (r: Relogio) =>
    !r.amanha &&
    (r.hora === h || (!r.turno && r.hora < 12 && r.hora + 12 === h)) &&
    (r.minuto === null || r.minuto === min);
  const novas = relogios.filter((r) => !ehASaida(r)).map((r) => ateANovaHora(r, h * 60 + min));
  const contas = new Set([...tempos, ...novas]);
  if (!contas.size) return undefined;
  if (contas.size !== 1) return null;
  const [minutos] = contas;
  return minutos !== null && minutos > 0 ? minutos : null;
}

function ateANovaHora(r: Relogio, antes: number): number | null {
  const nova = r.hora * 60 + (r.minuto ?? 0);
  const claro = Boolean(r.turno) || r.amanha;
  // "Para as 9h" de um voo das 19h: 21h de hoje ou 9h de amanhã?
  if (!claro && r.minuto === null && r.hora < 12 && nova < antes && nova + MEIO_DIA_MIN > antes)
    return null;
  const diferenca = nova - antes + (r.amanha || nova <= antes ? DIA_MIN : 0);
  // Mais de 12 horas sem dizer "amanhã": quase sempre é outra hora na frase.
  return claro || diferenca <= MEIO_DIA_MIN ? diferenca : null;
}
