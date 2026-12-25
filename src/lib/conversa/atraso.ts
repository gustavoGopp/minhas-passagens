/**
 * Quanto o voo atrasou, lido da frase sem IA (linha 14 da tabela aprovada em 24/12/2026).
 * "Atrasou 5 horas" é um tempo; "para as 23h30", uma hora do relógio. A conta decide se a
 * pessoa tem direito a outro voo ou ao dinheiro: o que não fecha, e a frase com qualquer
 * palavra que o app não conhece, vira pergunta. Lógica pura.
 */
import { diffDays } from "@/lib/holidays/dates";
import { simples } from "./datas-da-frase";

const DIA_MIN = 1440;
const MEIO_DIA_MIN = 720;
const FOLGA_MIN = 180;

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
        /\bdia \d{1,2}(?:\/\d{1,2}(?:\/\d{2,4})?| de [a-z]+)?\b|\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g,
        "diax",
      )
      .replace(/\b(?:voo )?(?:ad|la|jj|g3)[ -]?\d{3,4}\b|\bvoo \d{3,4}\b/g, "voo")
      .replace(/(\d) ?(?:hrs?|hs)\b/g, "$1 horas")
      .replace(/\bum (?=atraso\b)/g, "")
      .replace(
        /\b(?:mais (?:do )?que|mais de|acima de|pass(?:ou|a) de)(?= \S+ (?:horas?|min))/g,
        "mais de",
      )
      .replace(/\b(?:as? )?meia[- ]noite\b/g, "as 0h")
      .replace(/\b(?:as? |ao )?meio[- ]dia\b/g, "as 12h")
      .replace(/\bmeia hora\b/g, "30 minutos")
      .replace(
        new RegExp(`\\b(${Object.keys(DEZENAS).join("|")})(?: e (${UNIDADE}))?\\b`, "g"),
        (_, dezena: string, u?: string) => String(DEZENAS[dezena] + (u ? valorDe(u) : 0)),
      )
      .replace(new RegExp(`\\b(${UNIDADE})\\b`, "g"), (p) => String(valorDe(p)))
      .replace(/\b(d?as|pras) 20 e ([1-3])\b(?! min)/g, "$1 2$2")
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
  /\b(\d{1,2})(?::(\d{2})h?|( ?h(?:(\d{2})(?:min)?)?\b)| horas?\b)(?:(?: e)? (\d{1,2})(?![\d:]| ?h)(?: ?min[a-z]*)?|( e meia))?(?: da (manha|tarde|noite|madrugada))?|\b(\d{1,3}) ?min[a-z]*/g;
const ANTES_DE_DURACAO =
  /\batras[a-z]*(?: (?:em|de|e|o|meu|nosso|voo|previsto|total|quase|uns|umas|por|ja|cerca|mais de))* $|\b(?:mais de|quase|umas|uns|cerca de) $/;
const DEPOIS_DE_DURACAO = /^ (?:de atraso|atrasad|mais tarde|depois|a mais)/;
const DE_DURACAO = /\batras[a-z]*\b(?!.*\b(?:voo|onibus) de $).* de $/;
const ANTES_DE_RELOGIO =
  /\b(?:a|d?as|pras|para|pra|de|sai|sair|saindo|saida|saia|horario|partida|amanha) $/;

const DIA_DA_SEMANA = "(?:segunda|terca|quarta|quinta|sexta|sabado|domingo)(?:[- ]feira)?";
/** "Voo das 19h de quinta", "o do dia 14": o dia da saída, que não entra na conta. */
const DIA_DO_VOO = new RegExp(
  `(\\b(?:voo|onibus|passagem|viagem)(?: d(?:as|e) \\d{1,2}(?:h\\d{0,2}|:\\d{2}))?|^(?:e )?[ao]) d[eoa] (?:diax|hoje|amanha|${DIA_DA_SEMANA})\\b`,
  "g",
);
const QUE_SAI = new RegExp(
  `\\b(voo|onibus) que sai (?:no |na )?(?:diax|amanha|${DIA_DA_SEMANA})\\b(?! (?:as )?\\d)`,
  "g",
);
const OUTRO_DIA = new RegExp(`\\b(?:diax|depois de amanha|${DIA_DA_SEMANA})\\b`);

/** A resposta curta: "5 horas", "umas 5h", "é 1 hora". */
const SO_O_TEMPO = /^[ ,]*(?:(?:e|foi|foram|sim|umas|uns|quase|mais de|cerca de|ja)[ ,]+)*$/;

/** As palavras que não mudam a conta. Fora daqui ("até", "menos", "chega"), o app pergunta. */
const CONHECIDAS = new Set(
  `a as o os um uma uns umas e de do da dos das no na em por pelo pela para pra pras com que
  meu minha nosso nossa este esse diax voo aviao onibus passagem viagem ida volta dia hoje amanha
  agora ja so oi sim puxa nossa infelizmente atraso atrasou atrasado atrasada atrasaram atrasando atrasar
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
export const atrasoDito = (frase: string, saida: string, hoje?: string): number | null =>
  lerAtraso(frase, saida, hoje) ?? null;

export const falaSoDoVoo = (frase: string) => soConhecidas(preparar(frase).replace(TEMPO, " "));

/**
 * null é dúvida; undefined, a frase não fala de tempo (ou só da hora da saída). `hoje` é o dia
 * em que a pessoa fala: é dele que "amanhã" conta.
 */
export function lerAtraso(
  frase: string,
  saida: string,
  hoje = saida.slice(0, 10),
): number | null | undefined {
  const t = preparar(frase).replace(DIA_DO_VOO, "$1").replace(QUE_SAI, "$1");
  const resto = t.replace(TEMPO, " ");
  if (!soConhecidas(resto) || /\b(?:no horario|na hora)\b/.test(t)) return null;
  if (resto === t)
    return /\b(?:para|pra|ficou|sai|sair) (?:o )?(?:diax|amanha|depois)\b/.test(t)
      ? null
      : undefined;
  // "Remarcado para sexta às 20h": o dia novo não entra na conta, então ela não vale.
  if (OUTRO_DIA.test(t)) return null;
  // "Já atrasou 3 horas e agora mais 3": o app não sabe se soma.
  if (/(?<!\ba )\bmais\b(?! de\b| tarde\b)/.test(t)) return null;
  const tempos: number[] = [];
  const relogios: Relogio[] = [];
  for (const m of t.matchAll(TEMPO)) {
    const antes = t.slice(0, m.index);
    const depois = t.slice(m.index + m[0].length);
    const [, h, minDoisPontos, comH, minH, mais, meia, turno, soMinutos] = m;
    // "Mais de 4 horas" já passou do limite de 4 horas.
    const ajuste = /\bmais de $/.test(antes) ? 1 : /\bquase $/.test(antes) ? -1 : 0;
    // "Meu voo de 1 hora": a duração do voo.
    if (
      /\b(?:voo|onibus|viagem|passagem) de $/.test(antes) &&
      (soMinutos || (!comH && !minDoisPontos && Number(h) <= 12))
    )
      return null;
    if (soMinutos) {
      tempos.push(Number(soMinutos) + ajuste);
      continue;
    }
    const doze = Number(h) === 12 && (turno === "noite" || turno === "madrugada");
    const hora = doze ? 0 : Number(h);
    const minutos = minDoisPontos ?? minH ?? mais ?? (meia ? "30" : undefined);
    if ((hora > 23 && (comH || minDoisPontos)) || Number(minutos ?? 0) > 59) return null;
    const porExtenso = !comH && !minDoisPontos;
    const cedo = hora <= 12 && !turno;
    // "Sai em 2 horas" conta a partir de agora.
    if (/(?<!\batras[a-z]*(?: (?:o |meu |nosso )?voo)?) em $/.test(antes)) return null;
    // "O atraso passou para 3h", "sai 3 horas": tempo ou hora do relógio?
    if (cedo && /\batraso\b.*\b(?:para|pra) $/.test(antes)) return null;
    if (
      cedo &&
      porExtenso &&
      /\b(?:para|pra|sai|sair|saindo|amanha) $/.test(antes) &&
      !/^ (?:mais tarde|depois|atrasad|de atraso)/.test(depois)
    )
      return null;
    // "O atraso passou das 2 horas", "só depois das 23h": não dá para saber quanto.
    if (porExtenso && /\batraso\b/.test(t) && /\bpass(?:ou|a) das $/.test(antes)) return null;
    // "Avisaram às 20h": a hora do aviso.
    if (/\b(?:avis|inform|diss|fal)[a-z]+ as $/.test(antes)) return null;
    if (/\b(?:depois|quase|cerca|mais) (?:de |d)?(?:a|as) $/.test(antes)) return null;
    // "Meu voo para o Rio de 1 hora": a duração do voo.
    const solta = / de $/.test(antes) && !/\batras/.test(antes) && !SO_O_TEMPO.test(antes);
    if (cedo && porExtenso && solta && !/^ de atraso/.test(depois)) return null;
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
      minDoisPontos || hora === 0 || turno || ANTES_DE_RELOGIO.test(antes) || (comH && hora > 12),
    );
    const soOTempo = SO_O_TEMPO.test(antes) && /^[ .!]*$/.test(depois);
    if (duracao || (!relogio && soOTempo && (porExtenso || !minH))) {
      tempos.push(hora * 60 + Number(minutos ?? 0) + ajuste);
      continue;
    }
    // "Agora é 9h", "2h30": é o tempo, ou a hora do relógio?
    if (!relogio) return null;
    relogios.push({
      hora: (turno === "tarde" || turno === "noite") && !doze && hora < 12 ? hora + 12 : hora,
      minuto: minutos === undefined ? null : Number(minutos),
      turno,
      amanha: /\bamanha(?: (?:as|a))? $/.test(antes) || /^ (?:de )?amanha\b/.test(depois),
    });
  }
  // "Amanhã, às 20h": um amanhã que não entrou na conta deixa dúvida.
  if ((t.match(/\bamanha\b/g) ?? []).length > relogios.filter((r) => r.amanha).length) return null;
  if (tempos.length > 1) return null;
  return conferir(tempos, relogios, saida, diffDays(saida.slice(0, 10), hoje) + 1);
}

/** Tudo o que a frase disse precisa dar a mesma conta. */
function conferir(
  tempos: number[],
  relogios: Relogio[],
  saida: string,
  /** Quantos dias depois da saída é o "amanhã" de quem fala. */
  amanha: number,
): number | null | undefined {
  const [h, min] = [Number(saida.slice(11, 13)), Number(saida.slice(14, 16))];
  const ehASaida = (r: Relogio) =>
    (!r.amanha || amanha === 0) &&
    (r.hora === h || (!r.turno && r.hora < 12 && r.hora + 12 === h)) &&
    (r.minuto === null || r.minuto === min);
  const novas = relogios
    .filter((r) => !ehASaida(r))
    .map((r) => ateANovaHora(r, h * 60 + min, amanha));
  const contas = new Set([...tempos, ...novas]);
  if (!contas.size) return undefined;
  if (contas.size !== 1) return null;
  const [minutos] = contas;
  return minutos !== null && minutos > 0 ? minutos : null;
}

function ateANovaHora(r: Relogio, antes: number, amanha: number): number | null {
  const nova = r.hora * 60 + (r.minuto ?? 0);
  if (r.amanha) return nova - antes + amanha * DIA_MIN;
  // "Para as 9h" de um voo das 19h: 21h de hoje ou 9h de amanhã? "Para 8h50" de um das 21h15:
  // 20h50, mais cedo, ou 8h50 de amanhã?
  const podeSerDaTarde = !r.turno && r.hora > 0 && r.hora < 12 && nova < antes;
  if (podeSerDaTarde && nova + MEIO_DIA_MIN > antes - FOLGA_MIN) return null;
  const diferenca = nova - antes + (nova <= antes ? DIA_MIN : 0);
  // Mais de 12 horas sem dizer "amanhã": é outra hora na frase, ou o voo ficou mais cedo.
  return diferenca <= MEIO_DIA_MIN ? diferenca : null;
}
