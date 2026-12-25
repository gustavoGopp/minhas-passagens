/**
 * O texto da IA só vai para a tela se os cartões provam o que ele diz: todo dia, hora, valor,
 * mês e dia da semana tem de estar neles ou na frase da pessoa, "comprada" pede uma passagem
 * à mostra, e ela não pode dizer que gravou ou que vai fazer algo. Lógica pura.
 */
import { addDays, diffDays, weekday } from "@/lib/holidays/dates";
import type { Perna } from "@/lib/semanas/semanas";
import { isBus } from "@/lib/trips/airlines";
import type { FlightRow } from "@/lib/trips/draft";
import { emTexto } from "./blocos";
import { finsDeSemana, partidaLocal, sentidoDe, type Contexto } from "./contexto";
import {
  combinaComAHora,
  combinaComODia,
  diasDaSemanaDitos,
  falaDeIntervalo,
  mesesDitos,
  numerosDitos,
  oQueDisse,
  simples,
  type Dito,
} from "./datas-da-frase";
import type { Mostrado } from "./mostrar";

export const MAX_TEXTO = 400;

/** "R$ 1.234,50" vira "1234,50": o ponto do milhar não separa dois números. */
const semMilhar = (t: string) => t.replace(/(\d)\.(\d{3})(?!\d)/g, "$1$2");
const numeros = (t: string) => (semMilhar(t).match(/\d+/g) ?? []).map(Number);

const FEZ =
  /^(pronto|feito|combinado|pode deixar)\b|\b(marquei|desmarquei|anotei|salvei|gravei|cancelei|registrei|apaguei|mudei|atualizei|comprei|reservei|liguei|desliguei|agendei|remarquei|ajustei|corrigi)\b/;
/** "Foi cancelada", "check-in anotado": vale só se um cartão diz o mesmo. */
const FICOU =
  /\b(?:cancelad|marcad(?!\w+ pr?a(?:ra)? )|anotad|registrad|salva|gravad|apagad|agendad|(?:des)?ligad|atualizad|alterad|removid)[oa]?s?\b/g;
const PROMETE =
  /\b(vou (te |lhe )?(avisar|monitorar|vigiar|comprar|marcar|anotar|cancelar|lembrar|cuidar|ligar|ficar de olho)|fico de olho|te aviso|eu aviso|aviso (voce|quando|se|assim)|(avisarei|monitorarei|lembrarei))\b/;

/** As horas de um texto, em minutos: "19h", "7:30", "às 7 da noite". */
function horasEscritas(texto: string): number[] {
  const achadas = simples(texto).matchAll(
    /\b(?:(\d{1,2})(?:h(\d{2})?|:(\d{2}))|as (\d{1,2})(?=\s*(?:$|[.,;!?]| da | horas| e )))(?: horas)?(?: da (manha|tarde|noite))?/g,
  );
  return [...achadas].map((x) => {
    const h = Number(x[1] ?? x[4]);
    return (h < 12 && /tarde|noite/.test(x[5] ?? "") ? h + 12 : h) * 60 + Number(x[2] ?? x[3] ?? 0);
  });
}
const valoresEscritos = (texto: string) =>
  [...semMilhar(texto).matchAll(/R\$\s*(\d+(?:,\d{1,2})?)/g)].map((x) =>
    Number(x[1].replace(",", ".")),
  );

/** O texto (já em `simples`) diz que algo está comprado? */
function afirmaCompra(t: string) {
  const positivo = t.replace(/\b(nao|nem|sem|nada|nenhum[a]?|falta(m)?)\b[^.,;:!?]*/g, " ");
  const afirma = /^sim\b/.test(t) || /\b(comprad[oa]s?|garantid[oa]s?|tudo certo)\b/.test(positivo);
  return { afirma, positivo };
}
const mostraSentido = (m: Mostrado, s: "ida" | "volta") =>
  m.sentidos.some((x) => x === s || x === null);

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
  const extenso = [...numerosDitos(texto)].filter((n) => n > 2 && !provados.has(n));
  if (!soltos.length && extenso.length)
    problemas.push(`Não está nos cartões: ${extenso.join(", ")}. Escreva em algarismos.`);
  // O 7 de "07/01" não prova "às 7h", nem o de "21/01" prova "R$ 21".
  const horas = new Set([
    ...horasEscritas(cartoes),
    ...ditas
      .split("\n")
      .flatMap((f) =>
        oQueDisse(f, "", hoje).horas.flatMap((h) => h.horas.map((x) => x * 60 + (h.minuto ?? 0))),
      ),
  ]);
  if (horasEscritas(texto).some((h) => !horas.has(h)))
    problemas.push("A hora dita não é a de nenhum cartão mostrado.");
  const valores = new Set(valoresEscritos(cartoes));
  if (valoresEscritos(texto).some((v) => !valores.has(v) && !numerosDitos(ditas).has(v)))
    problemas.push("O valor em reais dito não é o de nenhum cartão mostrado.");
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

  const { afirma, positivo } = afirmaCompra(t);
  if (afirma && !m.compradas)
    problemas.push('Só diga "sim" ou "comprada" mostrando a passagem comprada.');
  const dizQueFalta = /\b(falt\w*|nao|nem|sem|so|ainda|menos|mas)\b/.test(t);
  if (afirma && m.faltam && !dizQueFalta)
    problemas.push("Um dos trechos mostrados ainda falta comprar: diga isso no texto.");
  const sentido = oQueDisse(positivo, "", hoje).sentido;
  if (afirma && m.compradas && sentido && !mostraSentido(m, sentido))
    problemas.push(`A ${sentido} não está entre as compradas mostradas.`);
  const falta = /\bfalta(m|ndo)?\b/.test(t.replace(/\b(nao|nada|nenhum[a]?) (te )?falta\w*/g, " "));
  if (falta && !m.faltam && !/falta \w+ (dia|hora)/.test(t))
    problemas.push('Para dizer que falta comprar, ponha o trecho em "mostrar".');

  // O que está entre aspas é sugestão do que dizer, não relato.
  const semAspas = t.replace(/[“"][^”"]*[”"]/g, " ");
  const negado = semAspas.replace(/\bnao (te |lhe )?\w+/g, " ").replace(/\bvoce \w+/g, " ");
  // "Não está cancelada" e "se já foi cancelada" não dizem que o app fez.
  const relato = semAspas.replace(/\b(nao (?!se preocupe)|se (?!preocupe))[^.,;:!?]*/g, " ");
  const nosCartoes = simples(cartoes);
  const ficou = (relato.match(FICOU) ?? []).some((x) => !nosCartoes.includes(x.slice(0, -1)));
  if (FEZ.test(negado) || ficou)
    problemas.push('Você não gravou nada. Para registrar o que a pessoa contou, use "registrar".');
  if (PROMETE.test(negado)) problemas.push("Não prometa avisar nem fazer nada depois.");
  return problemas;
}

/** "Semana do dia 21", "fim de semana do dia 9": o trecho pode sair uns dias antes ou depois. */
const FOLGA_DA_SEMANA = 5;

const TEM =
  /\b(ja comprei|comprad[oa]s?|tenho|to com|ja tem|tem (algum |alguma )?(voo|passagem|viagem|onibus))\b/;
/** "Não achei viagens em janeiro", "você ainda não comprou". */
const DIZ_QUE_NAO_HA =
  /\bnao (achei|encontrei|vi|ha|tem|existem?)\b|\bnenhum[a]? (viagem|voo|passagem)\b/;
const DIZ_QUE_NAO_TEM = /^(nao|nada|nenhum[a]?)\b|\bnao (comprou|tem)\b|\bnenhuma?\b/;
const COMPANHIAS = { AD: /\bazul\b/, G3: /\bgol\b/, LA: /\b(latam|tam)\b/ };

/** O que a pessoa tem comprado no dia, na semana ou no mês da pergunta. */
function oQueTem(t: string, dito: Dito, c: Contexto): { alguma: boolean; todas: boolean } {
  const companhia = Object.entries(COMPANHIAS).find(([, r]) => r.test(t))?.[0];
  const serve = (f: FlightRow) =>
    (!dito.sentido || sentidoDe(f, c) === dito.sentido) &&
    (!companhia || f.airline === companhia) &&
    (!/\b(voos?|aviao)\b/.test(t) || !isBus(f.airline)) &&
    (!/\b(onibus|buser)\b/.test(t) || isBus(f.airline)) &&
    combinaComAHora(dito, partidaLocal(f));
  const pernas = (ps: (Perna | null)[]) => {
    const boas = ps.map((p) => p?.tipo === "comprada" && serve(p.voo));
    return { alguma: boas.some(Boolean), todas: boas.length > 0 && boas.every(Boolean) };
  };
  const casa = (dia: string) => combinaComODia(dito, [dia], proximos, "algum");
  const proximos = Array.from({ length: 366 }, (_, i) => [addDays(c.hoje, i)]);
  if (dito.datas.length && /semana/.test(t)) {
    const semanas = c.semanas ?? [];
    if (/\bfi(m|ns) de semana\b/.test(t)) {
      const fim = finsDeSemana(c).find((x) => casa(x.sabado) || casa(x.domingo));
      return pernas(fim ? [semanas[fim.volta].volta, semanas[fim.ida].ida] : []);
    }
    const s = semanas.find((x) =>
      Array.from({ length: diffDays(x.inicio, x.fim) + 1 }, (_, i) => addDays(x.inicio, i)).some(
        casa,
      ),
    );
    if (!s) return pernas([]);
    return pernas(dito.sentido ? [s[dito.sentido]] : [s.ida, s.volta]);
  }
  const alguma = c.viagens.some((f) => serve(f) && casa(partidaLocal(f).slice(0, 10)));
  return { alguma, todas: alguma };
}

/** O total mostrado é do mês, do ano e do meio que a pessoa disse? */
function outroGasto(t: string, dito: Dito, m: Mostrado): boolean {
  const [onibus, aviao] = [/\b(onibus|busao|buser)\b/.test(t), /\b(aviao|voos?)\b/.test(t)];
  const meio = onibus === aviao ? null : onibus ? "onibus" : "aviao";
  const companhia = Object.entries(COMPANHIAS).find(([, r]) => r.test(t))?.[0];
  const mes = (x: string) => Number(x.slice(5));
  return (
    m.gastos.length > 0 &&
    !m.gastos.some(
      (g) =>
        (!meio || g.meio === meio) &&
        (!companhia || g.companhia === companhia) &&
        (!dito.anos.length || dito.anos.includes(Number(g.de.slice(0, 4)))) &&
        (!dito.meses.length ||
          (dito.meses.includes(mes(g.de)) &&
            (dito.meses.includes(mes(g.ate)) || falaDeIntervalo(t)))),
    )
  );
}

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
  const resposta = simples(texto);
  const interroga = TEM.test(t);
  if ((dito.datas.length || dito.meses.length) && !falaDeIntervalo(frase)) {
    const tem = oQueTem(t, dito, c);
    if (
      (interroga && dito.datas.length && DIZ_QUE_NAO_TEM.test(resposta) && tem.todas) ||
      (DIZ_QUE_NAO_HA.test(resposta) &&
        !/\bnada (de )?errad/.test(resposta) &&
        tem.alguma &&
        (!interroga || !dito.datas.length))
    )
      problemas.push("Não diga que não há: existe passagem comprada para isso no contexto.");
  }
  const dizQueFalta = /\b(falt\w*|nao|nem|sem|so|ainda|menos|mas)\b/.test(resposta);
  if (
    interroga &&
    dito.sentido &&
    m.compradas > 0 &&
    afirmaCompra(resposta).afirma &&
    !dizQueFalta &&
    !mostraSentido(m, dito.sentido)
  )
    problemas.push(`A pessoa perguntou da ${dito.sentido}, e ela não está entre as compradas.`);
  if (outroGasto(t, dito, m))
    problemas.push("A soma mostrada não é do período ou do tipo que a pessoa disse: some de novo.");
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
