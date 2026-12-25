/**
 * O texto da IA só vai para a tela se os cartões provam o que ele diz: todo dia, hora, valor,
 * mês e dia da semana tem de estar neles ou na frase da pessoa, "comprada" pede uma passagem
 * à mostra, e ela não pode dizer que gravou ou que vai fazer algo. Lógica pura.
 */
import { addDays, diffDays, weekday } from "@/lib/holidays/dates";
import type { Perna } from "@/lib/semanas/semanas";
import { isBus } from "@/lib/trips/airlines";
import type { FlightRow } from "@/lib/trips/draft";
import { emUso } from "@/lib/trips/sem-uso";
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
  /^(pronto|feito|combinado|pode deixar)\b|\b(marquei|desmarquei|anotei|salvei|gravei|cancelei|registrei|apaguei|mudei|atualizei|comprei|exclui|removi|deletei|reservei|liguei|desliguei|agendei|remarquei|ajustei|corrigi|foi feit[oa])\b/;
/** "Foi cancelada", "check-in anotado": vale só se um cartão diz o mesmo. */
const FICOU =
  /\b(?:cancelad|marcad(?!\w+ (?:pr?a(?:ra)?|como feriado)\b)|anotad|registrad|salva|gravad|apagad|agendad|(?:des)?ligad(?!\w+ a(?:os?|s)? )|atualizad|alterad|removid|excluid|deletad)[oa]?s?\b/g;
/** Fala do cartão de confirmar, que só existe quando a IA registra. */
const PEDE_O_TOQUE =
  /\bconfirme\b|\bconfira (o|no|os|nos) cart|\btoque (em|no|na|para)\b|\bpara (voce )?confirmar\b|\bantes de confirmar\b|\bsua confirmacao\b|\b(vou|deixei o) registr(ar|o)\b|\btocar e confirmar\b|\bpara voce tocar\b/;
/** Anuncia o registro em vez de chamá-lo: o cartão prometido nunca aparece (prova de 25/12). */
const ANUNCIA =
  /\b(o app|ele) (ja |ainda )?(vai )?ped(e|ir)\b|\bpede (o )?(seu|um) toque\b|\blev(o|ar) (?:[^.!?]* )?ao app\b|\bvoce confirma\b|\bescolha (?:[^.!?]* )?cart(ao|oes)\b/;
const PROMETE =
  /\b(vou (te |lhe )?(avisar|monitorar|vigiar|comprar|marcar|anotar|cancelar|lembrar|cuidar|ligar|ficar de olho)|fico de olho|te aviso|eu aviso|aviso (voce|quando|se|assim)|(avisarei|monitorarei|lembrarei))\b/;

/** "27/12 a 02/01" e "17 a 23/01" são a semana da viagem mostrada: não precisam de cartão. */
function tirarPeriodos(texto: string, periodos: string[]): string {
  const ddmm = (d: string) => `${Number(d.slice(8))}/${Number(d.slice(5, 7))}`;
  const semanas = new Set<string>();
  for (let i = 0; i < periodos.length; i += 2)
    semanas.add(`${ddmm(periodos[i])}-${ddmm(periodos[i + 1])}`);
  return texto.replace(
    /(\d{1,2})(?:\/(\d{1,2}))? a (?:[a-zà-ú]{3} )?(\d{1,2})\/(\d{1,2})/gi,
    (tudo, d1: string, m1: string | undefined, d2: string, m2: string) =>
      semanas.has(`${Number(d1)}/${Number(m1 ?? m2)}-${Number(d2)}/${Number(m2)}`) ? " " : tudo,
  );
}

/**
 * O texto (já em `simples`) sem o que não é relato: citações, perguntas, negações e condições.
 * "Marcar como cancelado eu não faço" e "se já foi cancelada" não dizem que o app fez.
 */
export function soRelato(t: string): string {
  return t
    .replace(/[“"][^”"]*[”"]/g, " ")
    .replace(/[^.!?;:]*\?/g, " ")
    .replace(/\bcomo nao viajo\b/g, " ")
    .split(/(?<=[.,;:!?])/)
    .filter(
      (x) =>
        !/\b(nao(?! se preocupe)|nada|nem|nenhum[a]?|se(?! preocupe)|quando|depois|assim que|continua\w*)\b/.test(
          x,
        ),
    )
    .join(" ");
}

/** As horas de um texto, em minutos: "19h", "7:30", "às 7 da noite". */
function horasEscritas(texto: string): number[] {
  const achadas = simples(texto).matchAll(
    /\b(?:(\d{1,2})(?:h(\d{2})?|:(\d{2}))|as (\d{1,2})(?=\s*(?:$|[.,;!?]| da | horas| e ))|(\d{1,2})(?= (?:e meia )?da (?:manha|tarde|noite)))(?: horas)?( e meia)?(?: da (manha|tarde|noite))?/g,
  );
  return [...achadas].map((x) => {
    const h = Number(x[1] ?? x[4] ?? x[5]);
    const minuto = x[6] ? 30 : Number(x[2] ?? x[3] ?? 0);
    return (h < 12 && /tarde|noite/.test(x[7] ?? "") ? h + 12 : h) * 60 + minuto;
  });
}
const valoresEscritos = (texto: string) =>
  [...semMilhar(texto).matchAll(/R\$\s*(\d+(?:,\d{1,2})?)/g)].map((x) =>
    Number(x[1].replace(",", ".")),
  );

const TEM =
  /\b(ja comprei|comprad[oa]s?|tenho|to com|ja tem|tem (algum |alguma )?(voo|passagem|viagem|onibus))\b|\bcomprei\b.*\?/;

/** O texto (já em `simples`) diz que algo está comprado? O "sim" depende da pergunta. */
function afirmaCompra(t: string, perguntaDeCompra: boolean) {
  const positivo = t.replace(/\b(nao|nem|sem|nada|nenhum[a]?|falta(m)?)\b[^.,;:!?]*/g, " ");
  const afirma =
    (perguntaDeCompra &&
      /^sim\b|\b(tem|tenho|comprou) sim\b|\bja (tem|comprou)\b/.test(positivo)) ||
    /\b(comprad[oa]s?|garantid[oa]s?|tudo certo)\b/.test(positivo);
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
  // "Comprei a passagem de quinta" deixa perguntar "quinta, 31/12?".
  const daSemanaDita = diasDaSemanaDitos(ditas);
  const dias = [
    ...m.dias,
    ...Array.from({ length: 14 }, (_, i) => addDays(hoje, i)).filter((d) =>
      daSemanaDita.includes(weekday(d)),
    ),
  ];
  const provados = new Set([
    ...numeros(cartoes),
    ...numeros(m.somas),
    Number(hoje.slice(0, 4)),
    ...numerosDitos(ditas),
    ...dias.flatMap((d) => d.split("-").map(Number)),
    ...m.contagens,
    // Contar os cartões à mostra pode: "são 3".
    ...Array.from({ length: m.blocos.length + 1 }, (_, i) => i),
  ]);
  const semPeriodos = tirarPeriodos(texto, m.periodos).replace(/[úu]ltimos 12 meses/gi, "");
  const soltos = [...new Set(numeros(semPeriodos))].filter((n) => !provados.has(n));
  if (soltos.length)
    problemas.push(
      `Estes números não estão nos cartões de "mostrar" nem na frase da pessoa: ${soltos.join(", ")}. Ponha em "mostrar" os códigos que provam o que você disse (também m1, a1, f1), ou tire do texto.`,
    );
  const extenso = [...numerosDitos(semMilhar(semPeriodos))].filter(
    (n) => n > 2 && !provados.has(n),
  );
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
  const valores = new Set(valoresEscritos(`${cartoes}\n${m.somas}`));
  if (valoresEscritos(texto).some((v) => !valores.has(v) && !numerosDitos(ditas).has(v)))
    problemas.push("O valor em reais dito não é o de nenhum cartão mostrado.");
  // "07/01" e "11/01" certos não provam "11/07".
  const datas = new Set([
    ...[...dias, ...m.periodos].map((d) => `${Number(d.slice(8))}/${Number(d.slice(5, 7))}`),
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

  const semana = new Set([...[...m.dias, ...m.periodos].map(weekday), ...daSemanaDita]);
  if (diasDaSemanaDitos(texto).some((d) => !semana.has(d)))
    problemas.push("O dia da semana dito não é o de nenhum cartão mostrado.");
  const meses = new Set([
    ...[...m.dias, ...m.periodos].map((d) => Number(d.slice(5, 7))),
    ...mesesDitos(ditas),
    ...mesesDitos(cartoes),
  ]);
  if (mesesDitos(texto).some((x) => !meses.has(x)))
    problemas.push("O mês dito não é o de nenhum cartão mostrado.");
  const semAmanha = [...t.matchAll(/\b(depois de )?amanha\b/g)].some(
    (x) => !m.dias.includes(addDays(hoje, x[1] ? 2 : 1)),
  );
  if (semAmanha && !/amanha/.test(simples(ditas)))
    problemas.push('O dia de "amanhã" não é o de nenhum cartão mostrado.');

  const { afirma, positivo } = afirmaCompra(t, !ditas || TEM.test(simples(ditas)));
  if (afirma && !m.compradas)
    problemas.push(
      'Só diga "sim" ou "comprada" mostrando a passagem comprada; o que não está em "mostrar" fica fora do texto.',
    );
  const dizQueFalta = /\b(falt\w*|nao|nem|sem|so|ainda|menos|mas)\b/.test(t);
  if (afirma && m.faltam && !dizQueFalta)
    problemas.push("Um dos trechos mostrados ainda falta comprar: diga isso no texto.");
  const sentido = oQueDisse(positivo, "", hoje).sentido;
  if (afirma && m.compradas && sentido && !mostraSentido(m, sentido))
    problemas.push(`A ${sentido} não está entre as compradas mostradas.`);
  // "Aviso de trecho faltando" é o nome do aviso.
  const semAviso = t.replace(/\btrecho (\S+ ){0,4}faltando\b/g, " ");
  const falta = /\bfalta(m|ndo)?\b/.test(
    semAviso.replace(/\b(nao|nada|nenhum[a]?) (te )?falta\w*/g, " "),
  );
  if (falta && !m.faltam && !/falta \w+ (dia|hora)/.test(t))
    problemas.push('Para dizer que falta comprar, ponha o trecho em "mostrar".');

  // O que está entre aspas é sugestão do que dizer, não relato.
  const semAspas = t.replace(/[“"][^”"]*[”"]/g, " ");
  const negado = semAspas.replace(/\bnao (te |lhe )?\w+/g, " ").replace(/\bvoce \w+/g, " ");
  const nosCartoes = simples(cartoes) + (m.monitores ? " ligado" : "");
  const ficou = (soRelato(t).match(FICOU) ?? []).some((x) => !nosCartoes.includes(x.slice(0, -1)));
  if (FEZ.test(negado) || ficou)
    problemas.push('Você não gravou nada. Para registrar o que a pessoa contou, use "registrar".');
  const frases = semAspas.split(/(?<=[.!?])\s/);
  if (
    frases.some(
      (x) => (PEDE_O_TOQUE.test(x) || ANUNCIA.test(x)) && !/\b(se|me (diga|conte|avise))\b/.test(x),
    )
  )
    problemas.push(
      "Não há nada para confirmar: o cartão e o botão só existem se você chamar a ferramenta registrar. Se ela contou algo ou pediu uma marcação, chame registrar agora.",
    );
  if (PROMETE.test(negado)) problemas.push("Não prometa avisar nem fazer nada depois.");
  return problemas;
}

/** "Semana do dia 21", "fim de semana do dia 9": o trecho pode sair uns dias antes ou depois. */
const FOLGA_DA_SEMANA = 5;

/** "Não achei viagens em janeiro", "você ainda não comprou". */
const DIZ_QUE_NAO_HA =
  /\bnao (achei|encontrei|vi|ha|tem|existem?)\b|\bnenhum[a]? (viagem|voo|passagem)\b/;
const DIZ_QUE_NAO_TEM =
  /^(?:(?:ainda|infelizmente|olha|bom),? )*(nao|nada|nenhum[a]?)\b|\bnao (comprou|tem)\b|\bnenhuma?\b/;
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
function outroGasto(t: string, dito: Dito, m: Mostrado, hoje: string): boolean {
  const [onibus, aviao] = [/\b(onibus|busao|buser)\b/.test(t), /\b(aviao|voos?)\b/.test(t)];
  const meio = onibus === aviao ? null : onibus ? "onibus" : "aviao";
  const companhia = Object.entries(COMPANHIAS).find(([, r]) => r.test(t))?.[0];
  const mes = (x: string) => Number(x.slice(5));
  const intervalo = falaDeIntervalo(t);
  return (
    m.gastos.length > 0 &&
    !m.gastos.some(
      (g) =>
        (!meio || g.meio === meio) &&
        (!companhia || g.companhia === companhia) &&
        // Sem ano dito, "novembro" é o último que passou.
        (dito.anos.length
          ? dito.anos.includes(Number(g.de.slice(0, 4)))
          : !dito.meses.length ||
            (g.ate <= hoje.slice(0, 7) && g.ate > addDays(hoje, -365).slice(0, 7))) &&
        (!dito.meses.length ||
          (intervalo
            ? [g.de, g.ate].some((x) => dito.meses.includes(mes(x)))
            : [g.de, g.ate].every((x) => dito.meses.includes(mes(x))))),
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
    const doDia = dito.datas.length > 0;
    // Só com o mês dito, "não" pode ser "não tudo": vale quando nada falta e ela não pediu tudo.
    const doMes =
      !doDia && !m.faltam && !/\btod[oa]s?\b|\btudo\b/.test(t) && !/falt/.test(resposta);
    if (
      (interroga && DIZ_QUE_NAO_TEM.test(resposta) && (doDia ? tem.todas : doMes && tem.alguma)) ||
      (DIZ_QUE_NAO_HA.test(resposta) &&
        !/\bnada (de )?errad/.test(resposta) &&
        tem.alguma &&
        (!interroga || !doDia))
    )
      problemas.push("Não diga que não há: existe passagem comprada para isso no contexto.");
  }
  const dizQueFalta = /\b(falt\w*|nao|nem|sem|so|ainda|menos|mas)\b/.test(resposta);
  if (
    interroga &&
    dito.sentido &&
    m.compradas > 0 &&
    afirmaCompra(resposta, true).afirma &&
    !dizQueFalta &&
    !mostraSentido(m, dito.sentido)
  )
    problemas.push(`A pessoa perguntou da ${dito.sentido}, e ela não está entre as compradas.`);
  if (outroGasto(t, dito, m, c.hoje))
    problemas.push("A soma mostrada não é do período ou do tipo que a pessoa disse: some de novo.");
  const proximo = /\bproxim[oa] (voo|viagem)\b(?!.*\b(para|pra|pro|de|da|do)\b)/.exec(t);
  if (proximo && !/\b(ida|volta|onibus|buser|azul|gol|latam)\b/.test(t)) {
    const primeira = c.viagens.find(
      (f) =>
        emUso(f) &&
        Date.parse(f.departs_at) > Date.parse(c.now) &&
        (proximo[1] !== "voo" || !isBus(f.airline)),
    );
    if (primeira && !m.passagens.includes(primeira.booking_id))
      problemas.push(`A próxima é v${c.viagens.indexOf(primeira) + 1}.`);
  }
  return problemas;
}
