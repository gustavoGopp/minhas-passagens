/**
 * O preço é bom? A resposta sai do que o app já viu no mesmo trecho (16 exemplos aprovados
 * pelo dono em 26/12/2026, em `opiniao.test.ts`). Só conta: não prevê se o preço vai subir
 * ou cair, não muda o teto e não decide aviso nenhum. Lógica pura.
 */
import { addDays, diffDays } from "@/lib/holidays/dates";
import { reaisCurtos } from "./lista";

/** Preço mais velho do que isto não diz como o trecho está hoje. */
export const HISTORICO_DIAS = 90;
/** Voo a até 60 dias se compara com preço visto a até 60 dias do voo; os outros, entre si. */
const PERTO_DIAS = 60;
/** Com menos datas de voo do que isto, o app não opina. */
const DATAS_MINIMAS = 8;
const CARO = 1.2;
/** Só sugere esperar com mais do que estes dias pela frente. */
const DA_PARA_ESPERAR_DIAS = 30;
/** O teto só vira pergunta com um mês de preços; o "não" para baixar vale outro mês. */
const MES_DIAS = 30;
const NAO_PARA_SUBIR_DIAS = 90;
/** "Bem abaixo do teto": pelo menos 10%. */
const BEM_ABAIXO = 0.9;

/** O preço de uma data de voo, no dia em que o app a viu. */
export interface PrecoGuardado {
  data: string;
  vistoEm: string;
  cents: number;
}

export interface Resumo {
  precos: number;
  /** Datas de voo diferentes. */
  datas: number;
  menorCents: number;
  /** Um quarto dos preços vistos vai até aqui. */
  baratoAteCents: number;
  /** Metade custou menos do que isto; metade, mais. */
  meioCents: number;
  /** Datas que tiveram algum preço barato. */
  datasBaratas: number;
}

/** O histórico do trecho, separado pela distância do voo; `null` quando não há o que basta. */
export interface Historico {
  perto: Resumo | null;
  longe: Resumo | null;
}

export type Nivel = "barato" | "normal" | "caro";

export interface Opiniao {
  /** `null`: o app não opina, e a frase diz por quê. */
  nivel: Nivel | null;
  frase: string;
  /** Quantos preços e datas sustentam a opinião. */
  precos: number;
  datas: number;
  /** Cabe no teto, mas já houve melhor e há tempo: o conselho é esperar. */
  daParaEsperar?: true;
}

const faixa = (data: string, dia: string) =>
  diffDays(dia, data) <= PERTO_DIAS ? "perto" : "longe";

/** A mesma data, vista várias vezes no mesmo dia, vale uma vez: pelo menor preço. */
function umPorDia(precos: PrecoGuardado[]): PrecoGuardado[] {
  const menores = new Map<string, PrecoGuardado>();
  for (const p of precos) {
    const chave = `${p.data}|${p.vistoEm}`;
    const atual = menores.get(chave);
    if (!atual || p.cents < atual.cents) menores.set(chave, p);
  }
  return [...menores.values()];
}

const entre = (precos: PrecoGuardado[], de: string, ate: string) =>
  precos.filter((p) => p.vistoEm >= de && p.vistoEm <= ate);

function resumir(precos: PrecoGuardado[]): Resumo | null {
  const datas = new Set(precos.map((p) => p.data)).size;
  if (datas < DATAS_MINIMAS) return null;
  const cents = precos.map((p) => p.cents).sort((a, b) => a - b);
  const n = cents.length;
  const baratoAteCents = cents[Math.ceil(n / 4) - 1];
  return {
    precos: n,
    datas,
    menorCents: cents[0],
    baratoAteCents,
    meioCents: Math.round((cents[Math.floor((n - 1) / 2)] + cents[Math.floor(n / 2)]) / 2),
    datasBaratas: new Set(precos.filter((p) => p.cents <= baratoAteCents).map((p) => p.data)).size,
  };
}

/**
 * O histórico como estava em `hoje`: para uma compra antiga, é o dia da compra. `precos`: só
 * deste trecho, nos horários da pessoa, sem data perto de feriado e confirmados no Google.
 */
export function resumirHistorico(
  precos: PrecoGuardado[],
  hoje: string,
  dias = HISTORICO_DIAS,
): Historico {
  const vistos = umPorDia(entre(precos, addDays(hoje, -dias), hoje));
  return {
    perto: resumir(vistos.filter((p) => faixa(p.data, p.vistoEm) === "perto")),
    longe: resumir(vistos.filter((p) => faixa(p.data, p.vistoEm) === "longe")),
  };
}

export function opinar(input: {
  cents: number;
  /** O dia do voo. */
  data: string;
  hoje: string;
  tetoCents: number;
  pertoDeFeriado: boolean;
  /** O preço veio do Google (a fonte grátis pode mostrar preço que já não existe). */
  confirmado: boolean;
  historico: Historico;
  /** Dá para comprar agora? Sem voo aberto hoje, a frase não diz "Compre" (dono, 28/12/2026). */
  podeComprar?: boolean;
}): Opiniao {
  const { cents, tetoCents } = input;
  const semOpiniao = (frase: string): Opiniao => ({ nivel: null, frase, precos: 0, datas: 0 });
  if (!input.confirmado) return semOpiniao("Preço não confirmado no Google. Sem opinião.");
  if (input.pertoDeFeriado) return semOpiniao("Perto de feriado. Não comparo com dias comuns.");
  const h = input.historico[faixa(input.data, input.hoje)];
  if (!h) return semOpiniao("Ainda não sei se é bom: vi poucos preços. O teto continua valendo.");

  const nivel: Nivel =
    cents <= h.baratoAteCents ? "barato" : cents >= h.meioCents * CARO ? "caro" : "normal";
  const esperar = diffDays(input.hoje, input.data) > DA_PARA_ESPERAR_DIAS;
  const acima = reaisCurtos(cents - tetoCents);
  const frase = () => {
    if (cents <= tetoCents) {
      if (nivel === "barato") {
        if (cents < h.menorCents) return "Barato. O menor que já vi. Compre.";
        if (cents === h.menorCents) return "Barato. Igual ao menor que já vi. Compre.";
        return "Barato e dentro do teto. Compre.";
      }
      return esperar
        ? `Cabe no teto, mas ${h.datasBaratas} das ${h.datas} datas que vi custaram ${reaisCurtos(h.baratoAteCents)} ou menos. Dá para esperar.`
        : "Cabe no teto e falta pouco. Compre.";
    }
    if (nivel === "barato") return `Barato para este trecho, mas ${acima} acima do seu teto.`;
    if (nivel === "normal") return `Normal. ${acima} acima do teto.`;
    const doMeio = `Caro: ${reaisCurtos(cents - h.meioCents)} acima do preço do meio.`;
    return esperar ? `${doMeio} Dá para esperar.` : doMeio;
  };
  const noTeto = cents <= tetoCents && nivel !== "barato" && esperar;
  return {
    nivel,
    frase: input.podeComprar === false ? frase().replace(" Compre.", "") : frase(),
    precos: h.precos,
    datas: h.datas,
    ...(noTeto && { daParaEsperar: true as const }),
  };
}

export type TipoDePergunta = "baixar" | "subir";

export interface RespostaDoTeto {
  pergunta: TipoDePergunta;
  aceitou: boolean;
  dia: string;
}

export interface PerguntaDoTeto {
  pergunta: TipoDePergunta;
  sugeridoCents: number;
  motivo: string;
  frase: string;
}

/** A pergunta sobre o teto deste trecho, se houver uma hoje. O teto só muda com o toque dele. */
export function perguntaDoTeto(input: {
  precos: PrecoGuardado[];
  hoje: string;
  tetoCents: number;
  respostas: RespostaDoTeto[];
}): PerguntaDoTeto | null {
  const { hoje, tetoCents } = input;
  // Sem um mês inteiro de buscas, "nenhum preço em 30 dias" ainda não pode ser dito.
  const umMesAtras = addDays(hoje, -MES_DIAS);
  if (!input.precos.some((p) => p.vistoEm <= umMesAtras)) return null;
  const calada = input.respostas.some((r) => {
    const passaram = diffDays(r.dia, hoje);
    return passaram < MES_DIAS && r.aceitou;
  });
  if (calada) return null;
  const disseNao = (pergunta: TipoDePergunta, dias: number) =>
    input.respostas.some(
      (r) => r.pergunta === pergunta && !r.aceitou && diffDays(r.dia, hoje) < dias,
    );

  const doMes = umPorDia(entre(input.precos, umMesAtras, hoje));
  const h = resumirHistorico(input.precos, hoje, MES_DIAS);
  const resumos = [h.perto, h.longe].filter((r) => r !== null);
  if (!resumos.length) return null;
  // Voo perto costuma custar mais: o teto novo tem de servir para os dois.
  const baratoAte = Math.max(...resumos.map((r) => r.baratoAteCents));
  // Teto em reais inteiros, para cima: o preço barato continua cabendo.
  const sugeridoCents = Math.ceil(baratoAte / 100) * 100;
  const ate = reaisCurtos(sugeridoCents);

  if (doMes.every((p) => p.cents > tetoCents))
    return disseNao("subir", NAO_PARA_SUBIR_DIAS)
      ? null
      : {
          pergunta: "subir",
          sugeridoCents,
          motivo: `Seu teto não pegou nenhum dos ${doMes.length} preços. Os baratos vão até ${ate}.`,
          frase: "Quer outro teto só para este trecho?",
        };
  if (sugeridoCents > tetoCents * BEM_ABAIXO || disseNao("baixar", MES_DIAS)) return null;
  return {
    pergunta: "baixar",
    sugeridoCents,
    motivo: `Os preços baratos deste trecho vão até ${ate}.`,
    frase: `Quer baixar o teto para ${ate}?`,
  };
}

/**
 * Quanto a compra economizou diante do preço do meio no dia em que foi feita; `null` se
 * algum trecho não tem com o que comparar (não conta nem a favor nem contra).
 */
export function economiaDaCompra(
  pagoCents: number,
  compradaEm: string,
  trechos: { data: string; pertoDeFeriado: boolean; historico: Historico }[],
): { cents: number; frase: string } | null {
  if (!trechos.length) return null;
  let meios = 0;
  for (const t of trechos) {
    const h = t.pertoDeFeriado ? null : t.historico[faixa(t.data, compradaEm)];
    if (!h) return null;
    meios += h.meioCents;
  }
  const cents = meios - pagoCents;
  if (!cents) return { cents, frase: "Pagou o preço do meio." };
  return {
    cents,
    frase: cents > 0 ? `Economizou ${reaisCurtos(cents)}.` : `Pagou ${reaisCurtos(-cents)} a mais.`,
  };
}
