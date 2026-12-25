/**
 * O texto da IA só vai para a tela se os cartões provam o que ele diz: todo dia, hora, valor,
 * mês e dia da semana tem de estar neles ou na frase da pessoa, "comprada" pede uma passagem
 * à mostra, e ela não pode dizer que gravou ou que vai fazer algo. Lógica pura.
 */
import { addDays, diffDays, weekday } from "@/lib/holidays/dates";
import { isBus } from "@/lib/trips/airlines";
import { emTexto } from "./blocos";
import type { Contexto } from "./contexto";
import {
  combinaComODia,
  diasDaSemanaDitos,
  falaDeIntervalo,
  mesesDitos,
  numerosDitos,
  oQueDisse,
  simples,
} from "./datas-da-frase";
import type { Mostrado } from "./mostrar";

export const MAX_TEXTO = 400;

/** "R$ 1.234,50" vira "1234,50": o ponto do milhar não separa dois números. */
const semMilhar = (t: string) => t.replace(/(\d)\.(\d{3})(?!\d)/g, "$1$2");
const numeros = (t: string) => (semMilhar(t).match(/\d+/g) ?? []).map(Number);

const FEZ =
  /\b(marquei|desmarquei|anotei|salvei|gravei|cancelei|registrei|apaguei|mudei|atualizei|comprei|reservei|liguei|desliguei|agendei|remarquei|ajustei|corrigi)\b/;
const PROMETE =
  /\b(vou (te |lhe )?(avisar|monitorar|vigiar|comprar|marcar|anotar|cancelar|lembrar|cuidar|ligar|ficar de olho)|te aviso|eu aviso|aviso voce)\b/;

/** O que há de errado no texto, em frases que a IA lê para corrigir; vazio: pode mostrar. */
export function conferirTexto(
  texto: string,
  m: Mostrado,
  /** O que a pessoa disse agora e antes, nesta conversa. */
  ditas: string,
  hoje: string,
): string[] {
  const problemas: string[] = [];
  const t = simples(texto);
  if (!texto.trim()) return ["O texto veio vazio."];
  if (texto.length > MAX_TEXTO) problemas.push(`Passe de ${MAX_TEXTO} letras não: resuma.`);
  if (m.desconhecidos.length)
    problemas.push(`Estes códigos não existem: ${m.desconhecidos.join(", ")}.`);

  const cartoes = m.blocos.map((b) => emTexto(b)).join("\n");
  const provados = new Set([
    ...numeros(cartoes),
    ...numerosDitos(ditas),
    ...m.dias.flatMap((d) => d.split("-").map(Number)),
    // Contar os cartões à mostra pode: "são 3".
    ...Array.from({ length: m.blocos.length + 1 }, (_, i) => i),
  ]);
  const soltos = [...new Set(numeros(texto))].filter((n) => !provados.has(n));
  if (soltos.length)
    problemas.push(
      `Estes números não estão nos cartões de "mostrar" nem na frase da pessoa: ${soltos.join(", ")}.`,
    );
  // "07/01" e "11/01" certos não provam "11/07".
  const datas = new Set([
    ...m.dias.map((d) => `${Number(d.slice(8))}/${Number(d.slice(5, 7))}`),
    ...[...`${cartoes}\n${ditas}`.matchAll(/(\d{1,2})\/(\d{1,2})/g)].map(
      (x) => `${Number(x[1])}/${Number(x[2])}`,
    ),
  ]);
  const trocadas = [...texto.matchAll(/\b(\d{1,2})\/(\d{1,2})\b/g)].filter(
    (x) =>
      !datas.has(`${Number(x[1])}/${Number(x[2])}`) &&
      numeros(x[0]).every((n) => provados.has(n)) &&
      !numerosDitos(ditas).has(Number(x[1])),
  );
  if (trocadas.length)
    problemas.push(`Estas datas não estão nos cartões: ${trocadas.map((x) => x[0]).join(", ")}.`);

  const semana = new Set([...m.dias.map(weekday), ...diasDaSemanaDitos(ditas)]);
  if (diasDaSemanaDitos(texto).some((d) => !semana.has(d)))
    problemas.push("O dia da semana dito não é o de nenhum cartão mostrado.");
  const meses = new Set([
    ...m.dias.map((d) => Number(d.slice(5, 7))),
    ...mesesDitos(ditas),
    ...mesesDitos(cartoes),
  ]);
  if (mesesDitos(texto).some((x) => !meses.has(x)))
    problemas.push("O mês dito não é o de nenhum cartão mostrado.");
  if (/\bamanha\b/.test(t) && !m.dias.includes(addDays(hoje, 1)) && !/amanha/.test(simples(ditas)))
    problemas.push('Nada do que está em "mostrar" é amanhã.');

  const positivo = t.replace(/\b(nao|nem|sem|nada|nenhum[a]?|falta(m)?)\b[^.,;:!?]*/g, " ");
  const afirma = /^sim\b/.test(t) || /\b(comprad[oa]s?|garantid[oa]s?|tudo certo)\b/.test(positivo);
  if (afirma && !m.compradas)
    problemas.push('Só diga "sim" ou "comprada" mostrando a passagem comprada.');
  const dizQueFalta = /\b(falt\w*|nao|nem|sem|so|ainda|menos|mas)\b/.test(t);
  if (afirma && m.faltam && !dizQueFalta)
    problemas.push("Um dos trechos mostrados ainda falta comprar: diga isso no texto.");
  const falta = /\bfalta(m|ndo)?\b/.test(t.replace(/\b(nao|nada|nenhum[a]?) (te )?falta\w*/g, " "));
  if (falta && !m.faltam && !/falta \w+ (dia|hora)/.test(t))
    problemas.push('Para dizer que falta comprar, ponha o trecho em "mostrar".');

  // O que está entre aspas é sugestão do que dizer, não relato.
  const negado = t
    .replace(/[“"][^”"]*[”"]/g, " ")
    .replace(/\bnao (te |lhe )?\w+/g, " ")
    .replace(/\bvoce \w+/g, " ");
  if (FEZ.test(negado))
    problemas.push('Você não gravou nada. Para registrar o que a pessoa contou, use "registrar".');
  if (PROMETE.test(negado)) problemas.push("Não prometa avisar nem fazer nada depois.");
  return problemas;
}

/** "Semana do dia 21", "fim de semana do dia 9": o trecho pode sair uns dias antes ou depois. */
const FOLGA_DA_SEMANA = 5;

/**
 * Os cartões respondem ao que a pessoa pediu? Confere sem IA o dia que ela disse e o "próximo
 * voo": apontar a viagem errada é o erro que um texto certo não deixa ver.
 */
export function conferirPedido(frase: string, texto: string, m: Mostrado, c: Contexto): string[] {
  const t = simples(frase);
  const problemas: string[] = [];
  const nega = /\b(nao|nada|nenhum[a]?)\b/.test(simples(texto));
  const dito = oQueDisse(frase, "", c.hoje);
  if (dito.datas.length && m.compradas + m.faltam > 0 && !falaDeIntervalo(frase) && !nega) {
    const folga = /semana/.test(t) ? FOLGA_DA_SEMANA : 0;
    const perto = Array.from({ length: 366 + 31 }, (_, i) => addDays(c.hoje, i - 31));
    const citados = perto.filter((d) => combinaComODia(dito, [d], [], "algum"));
    if (!m.dias.some((d) => citados.some((x) => Math.abs(diffDays(d, x)) <= folga)))
      problemas.push(
        "Nada do que está em mostrar é do dia que a pessoa disse: procure de novo ou diga que não há.",
      );
  }
  const proximo = /\bproxim[oa] (voo|viagem)\b(?!.*\b(para|pra|pro|de|da|do)\b)/.exec(t);
  if (proximo && !/\b(ida|volta|onibus|buser|azul|gol|latam)\b/.test(t)) {
    const primeira = c.viagens.find(
      (f) =>
        Date.parse(f.departs_at) > Date.parse(c.now) && (proximo[1] !== "voo" || !isBus(f.airline)),
    );
    if (primeira && !m.passagens.includes(primeira.booking_id))
      problemas.push(`A próxima é v${c.viagens.indexOf(primeira) + 1}.`);
  }
  return problemas;
}
