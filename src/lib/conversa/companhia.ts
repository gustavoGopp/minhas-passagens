/**
 * "Cancelaram meu voo", "meu voo atrasou": qual é o voo, quanto atrasou e o que a pessoa
 * pode pedir (tabela aprovada pelo dono em 24/12/2026, linhas 12 a 18). Nada é gravado.
 * As regras de cada caso estão em lib/protecao/direitos.ts. Lógica pura.
 */
import {
  ajudaDoVoo,
  direitoNaMudanca,
  ehInternacional,
  jaEODia,
  noDiaDoVoo,
  telaDaAjuda,
  type Caso,
} from "@/lib/protecao/direitos";
import { horaCurta } from "@/lib/protecao/desistencia";
import { isBus } from "@/lib/trips/airlines";
import type { FlightRow } from "@/lib/trips/draft";
import { falaSoDoVoo, lerAtraso } from "./atraso";
import { nota, viagem, type Bloco } from "./blocos";
import { partidaLocal, type Contexto } from "./contexto";
import { disseAlgo, oQueDisse, simples, type Dito } from "./datas-da-frase";
import type { Decisao } from "./decidir";
import { apontadas, combina } from "./qual-viagem";
import type { Entendido } from "./schema";

/** Quem cancelou, pelo que a frase diz; null quando ela não diz, "os dois" quando confunde. */
export function cancelouQuem(frase: string): "pessoa" | "companhia" | "os dois" | null {
  const t = simples(frase);
  const negaPessoa = /\bnao (?:fui eu(?: (?:que|quem) cancel[a-z]+)?|cancelei)\b/g;
  const daPessoa =
    /\b(?:cancelei|cancelamos|desmarquei|desmarcamos|fui eu(?: (?:que|quem) cancel[a-z]+)?|(?<!\b(?:gol|azul|latam|companhia|aerea) (?:ja )?)(?:tinha|tenho|havia) cancelado|cancelad[oa] por mim|nao foi (?:a |o )?[a-z]+ (?:que|quem) cancel[a-z]+|(?:a gente|ele|ela|minha (?!companhia|passagem|viagem|reserva)[a-z]+|meu (?!voo|onibus|aviao)[a-z]+) (?:ja )?cancelou)\b/g;
  const semNegacao = t.replace(negaPessoa, " ");
  const pessoa = semNegacao.search(daPessoa) >= 0;
  const companhia =
    semNegacao !== t || /\b(?:cancelaram|cancelou|cancelad[oa]s?)\b/.test(t.replace(daPessoa, " "));
  if (pessoa && companhia) return "os dois";
  return pessoa ? "pessoa" : companhia ? "companhia" : null;
}

/** "Se atrasar", "não atrasou": a frase fala do que não aconteceu. */
const naoAtrasou = (frase: string) =>
  /\b(?:se|caso|talvez|sera|nunca|nem|nao)\b[^.,?!]{0,40}\batras/.test(simples(frase));

/** O que se diz em volta de "cancelaram meu voo" sem mudar o que aconteceu. */
const EM_VOLTA = [
  /\bnao (?:acredito|creio|entendo|e possivel)(?: que)?\b/g,
  /\bnao (?:me |nos )?(?:avisaram|avisou)(?: que)?\b/g,
  /\bnao (?:consigo|consegui) (?:embarcar|viajar|voltar)(?: porque)?\b/g,
  /\bnao (?:fui eu(?: (?:que|quem) cancel[a-z]+)?|cancelei)\b/g,
  /\b(?:e agora|(?:e )?(?:o )?que (?:eu )?(?:faco|posso fazer)|como (?:eu )?faco|(?:e )?quais (?:sao )?(?:os )?meus direitos)\b[ ?!.]*/g,
  /\b(?:me ajud[ae]|socorro|por favor)\b/g,
];
/** Conhecidas no atraso, mas aqui mudam o sentido: "vai ser", "quase", "foi só atraso". */
const MUDA_O_SENTIDO = /\b(?:vai|ser|quase|mais|horario|previst[ao]|estimad[ao]|atras[a-z]*)\b/;
const soFalaDoVoo = (t: string) => !MUDA_O_SENTIDO.test(simples(t)) && falaSoDoVoo(t);
const CONFIRMA =
  /^(?:sim|foi|foram|ja|isso|claro|aham|cancelaram)(?:[ ,]+(?:sim|foi|ja|isso|mesmo|eles|cancelaram|cancelou|cancelado|a companhia|a azul|a gol|a latam))*[ .!]*$/;
const NEGA = /^(?:ainda |claro que |foi )?nao(?: foi| cancelaram| atrasou| obrigad[oa])?[ .!]*$/;

/**
 * A frase conta, sem dúvida, que o voo foi cancelado. Pergunta, hipótese ou qualquer palavra
 * que o app não conhece ("quase", "pode ser", "da minha irmã") não conta: ele pergunta.
 */
function contaQueCancelou(frase: string): boolean {
  const t = EM_VOLTA.reduce(
    (s, r) => s.replace(r, " "),
    simples(frase).replace(/\bacab(?:aram|ou) de cancelar\b/g, "cancelaram"),
  );
  const cancelou =
    /\b(?:cancelaram|cancelou|cancelad[oa]s?)\b|^[ ,]*(?:foi (?:a|o) (?:companhia|azul|gol|latam)|foram eles)\b/;
  return (
    cancelou.test(t) &&
    !t.includes("?") &&
    soFalaDoVoo(t.replace(/\b(?:cancelaram|cancelou|cancelad[oa]s?|foram)\b/g, " "))
  );
}

/** Já cancelaram? A resposta curta ("sim", "a do dia 21") se apoia no que foi dito antes. */
function cancelaramMesmo(frase: string, antes: string): "sim" | "duvida" {
  if (contaQueCancelou(frase)) return "sim";
  if (!antes) return "duvida";
  return CONFIRMA.test(simples(frase)) || (soFalaDoVoo(frase) && contaQueCancelou(antes))
    ? "sim"
    : "duvida";
}

const CIDADES: [string, string[]][] = [
  ["(?:o )?(?:rio|rj)", ["SDU", "GIG"]],
  ["(?:sao paulo|sp)", ["CGH", "GRU", "VCP"]],
  ["(?:o )?santos dumont", ["SDU"]],
  ["(?:o )?galeao", ["GIG"]],
  ["congonhas", ["CGH"]],
  ["guarulhos", ["GRU"]],
];
/** "Para o Rio", "de São Paulo": a cidade dita é a do voo. */
function combinaComACidade(frase: string, f: FlightRow): boolean {
  const t = simples(frase);
  return CIDADES.every(
    ([nome, aeroportos]) =>
      (!new RegExp(`\\b(?:para|pra|pro) ${nome}\\b`).test(t) ||
        aeroportos.includes(f.destination)) &&
      (!new RegExp(`\\b(?:do|de) ${nome}\\b`).test(t) || aeroportos.includes(f.origin)),
  );
}

/** O voo de que ela fala: o do dia, se não disse outro. */
function qualVoo(tudo: string, dito: Dito, e: Entendido, c: Contexto): FlightRow | "duvida" | null {
  const todos = [...c.recentes, ...c.viagens];
  const servem = todos.filter((f) => combina(tudo, dito, f, c) && combinaComACidade(tudo, f));
  if (!servem.length) return todos.length ? "duvida" : null;
  if (servem.length === 1) return servem[0];
  // "Minha volta", sem a rotina para dizer qual é: a IA aponta, ou o app pergunta.
  const qualSentido = /\b(?:ida|volta)\b/.test(simples(tudo)) && !c.rotina;
  if (
    qualSentido ||
    dito.datas.length ||
    dito.horas.length ||
    dito.semana !== null ||
    dito.diasDaSemana.length
  ) {
    const daIA = apontadas(e, c).filter((f) => servem.includes(f));
    return daIA.length === 1 ? daIA[0] : "duvida";
  }
  const deHoje = servem.filter((f) => noDiaDoVoo(f, c.now));
  return deHoje.length === 1 ? deHoje[0] : "duvida";
}

/** "O voo das 19h atrasou": só a hora colada ao voo é a da saída. */
const horaDaSaida = (frase: string, hoje: string) => {
  const m =
    /\b(?:voo|onibus) (?:das|de) (\d{1,2}(?:h\d{0,2}|:\d{2}| horas))(?! (?:para|pra|pras)\b)/.exec(
      simples(frase),
    );
  return m ? oQueDisse(`às ${m[1].replace(" horas", "h")}`, "", hoje).horas : [];
};

/** "Que sai amanhã" diz qual é o voo; "sai amanhã às 7h", a nova saída. */
const semODiaNovo = (frase: string) =>
  simples(frase).replace(
    /(?<!\b(?:voo|aviao|onibus) que )\b(?:para|pra|saida|sai|sair|ficou)[ ,]+(?:o )?(?:(?:depois de )?amanha|dia \d|segunda|terca|quarta|quinta|sexta|sabado|domingo)\b.*$/,
    "",
  );

/** "Cancelaram e remarcaram para domingo": o que vem depois fala do voo novo. */
const semOVooNovo = (frase: string) =>
  simples(frase).replace(
    /(\bcancel(?:aram|ou|ad[oa])\b.*?)(?<!\b(?:voo|onibus) que )\b(?:remarc[a-z]*|nov[oa]|mud(?:ou|aram)|pass(?:ou|aram)|adiad[oa]|adiaram|agora e|ficou|sai)\b.*$/,
    "$1",
  );

const pergunta = (texto: string): Decisao => ({ tipo: "pergunta", texto });

export function companhiaMudou(frase: string, antes: string, e: Entendido, c: Contexto): Decisao {
  const atraso = e.acao === "voo_atrasou";
  if (antes && NEGA.test(simples(frase)))
    return { tipo: "resposta", texto: "Certo: não mudei nada." };
  if ((!atraso && cancelaramMesmo(frase, antes) === "duvida") || (atraso && naoAtrasou(frase)))
    return pergunta("A companhia já cancelou ou atrasou o voo? Se já, me diga o que aconteceu.");
  // "Atrasou 5 horas", "para 23h30": a hora dita não é a da saída.
  // Nem o dia novo: "só sai amanhã às 7h" fala do voo de hoje.
  const limpa = atraso ? semODiaNovo : semOVooNovo;
  const tudo = `${limpa(antes)} ${limpa(frase)}`;
  const semNovo = oQueDisse(limpa(frase), limpa(antes), c.hoje);
  const sobreOVoo = atraso ? { ...semNovo, horas: horaDaSaida(tudo, c.hoje) } : semNovo;
  const voo = qualVoo(tudo, sobreOVoo, e, c);
  if (!voo)
    return {
      tipo: "resposta",
      texto: "Não achei viagem marcada para hoje nem para a frente.",
      link: { href: "/app/passagens", nome: "Passagens" },
    };
  if (voo === "duvida")
    return pergunta(
      disseAlgo(sobreOVoo)
        ? "Não achei uma viagem só assim. Qual é o dia e a hora da saída?"
        : "Qual viagem? Diga o dia, como “a do dia 14/01”.",
    );
  if (isBus(voo.airline)) return responder(voo, { tipo: "cancelado" }, c);
  if (!atraso) return responder(voo, { tipo: "cancelado" }, c);

  if (/\b(adiant|antecip)/.test(simples(tudo)))
    return {
      tipo: "resposta",
      texto: "Mudança para mais cedo eu confiro pelo e-mail da companhia.",
      link: { href: "/app/passagens/importar", nome: "Importar do Gmail" },
    };
  const saida = partidaLocal(voo);
  // A dúvida na frase nova não volta ao tempo dito antes.
  const agora = lerAtraso(frase, saida, c.hoje);
  const minutos = agora === undefined ? lerAtraso(antes, saida, c.hoje) : agora;
  if (minutos === null || minutos === undefined)
    return pergunta(
      "Quanto atrasou? Diga o tempo, como “5 horas”, ou a nova hora, como “sai às 23h30” ou “sai amanhã às 7h”.",
    );
  // Na véspera à noite, só o atraso de mais de 4 horas é tratado como o do dia.
  if (jaEODia(voo, c.now) || (minutos > 240 && noDiaDoVoo(voo, c.now)))
    return responder(voo, { tipo: "atrasado", minutos }, c);

  // Avisado antes do dia: vale a regra da mudança de horário.
  const para = new Date(Date.parse(voo.departs_at) + minutos * 60_000).toISOString();
  const direito = direitoNaMudanca({
    saiAntes: voo.departs_at,
    saiDepois: para,
    chegaAntes: null,
    chegaDepois: null,
    avisadoEm: c.now,
    internacional: ehInternacional(voo),
  });
  if (direito) return responder(voo, { tipo: "mudou", para }, c);
  return {
    tipo: "resposta",
    texto: `${entendi({ tipo: "mudou", para }, voo)}Com uma diferença pequena assim, avisada antes, a companhia não é obrigada a trocar.`,
    blocos: [viagem(voo, c.now)],
    link: { href: `/app/passagens/${voo.booking_id}`, nome: "Abrir passagem" },
  };
}

/** O que o app entendeu, à vista: se leu errado, a pessoa percebe. */
function entendi(caso: Caso, voo: FlightRow): string {
  if (caso.tipo === "mudou") {
    const nova = partidaLocal({ ...voo, departs_at: caso.para });
    return `Entendi: saída ${nova.slice(8, 10)}/${nova.slice(5, 7)}, às ${horaCurta(nova.slice(11, 16))}. `;
  }
  if (caso.tipo !== "atrasado") return "";
  // "Mais de 4 horas" é guardado como 4 horas e 1 minuto; "quase", como 3 horas e 59.
  const sobra = caso.minutos > 60 ? caso.minutos % 60 : 0;
  const total = sobra === 1 ? caso.minutos - 1 : sobra === 59 ? caso.minutos + 1 : caso.minutos;
  const perto = sobra === 1 ? "mais de " : sobra === 59 ? "quase " : "";
  const [h, min] = [Math.floor(total / 60), total % 60];
  const horas = h ? `${h} ${h === 1 ? "hora" : "horas"}` : "";
  const minutos = min ? `${min} ${min === 1 ? "minuto" : "minutos"}` : "";
  return `Entendi: ${perto}${[horas, minutos].filter(Boolean).join(" e ")} de atraso. `;
}

function responder(voo: FlightRow, caso: Caso, c: Contexto): Decisao {
  const passagem = c.passagens.get(voo.booking_id);
  const ajuda = ajudaDoVoo({
    caso,
    voo,
    passagem: passagem ?? { locator: null, channel: "airline", seller: null },
    now: c.now,
  });
  const blocos: Bloco[] = [
    viagem(voo, c.now),
    ...[...ajuda.saidas, ...ajuda.notas].map(nota),
    ...(ajuda.saidas.length ? [] : ajuda.espera.map(nota)),
  ];
  return ajuda.saidas.length
    ? {
        tipo: "resposta",
        texto: `${entendi(caso, voo)}Você pode escolher:`,
        blocos,
        link: { href: telaDaAjuda(voo, caso), nome: "Ver pedido pronto e próximos voos" },
      }
    : {
        tipo: "resposta",
        texto: isBus(voo.airline)
          ? "Com ônibus é direto com quem vendeu:"
          : `${entendi(caso, voo)}Por enquanto, o que a companhia deve é isto:`,
        blocos,
        link: { href: `/app/passagens/${voo.booking_id}`, nome: "Abrir passagem" },
      };
}
