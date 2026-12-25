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
import { isBus } from "@/lib/trips/airlines";
import type { FlightRow } from "@/lib/trips/draft";
import { lerAtraso } from "./atraso";
import { nota, viagem, type Bloco } from "./blocos";
import { partidaLocal, type Contexto } from "./contexto";
import { disseAlgo, oQueDisse, simples, type Dito } from "./datas-da-frase";
import type { Decisao } from "./decidir";
import { apontadas, combina } from "./qual-viagem";
import type { Entendido } from "./schema";

/** Quem cancelou, pelo que a frase diz; null quando ela não diz. */
export function cancelouQuem(frase: string): "pessoa" | "companhia" | null {
  const t = simples(frase);
  const negaPessoa = /\bnao (?:fui eu(?: (?:que|quem) cancel[a-z]+)?|cancelei)\b/g;
  const daPessoa =
    /\b(?:cancelei|cancelamos|desmarquei|desmarcamos|fui eu(?: (?:que|quem) cancel[a-z]+)?|(?<!\b(?:gol|azul|latam|companhia|aerea) (?:ja )?)(?:tinha|tenho|havia) cancelado|cancelad[oa] por mim|nao foi (?:a |o )?[a-z]+ (?:que|quem) cancel[a-z]+|(?:a gente|ele|ela|minha (?!companhia|passagem|viagem|reserva)[a-z]+|meu (?!voo|onibus|aviao)[a-z]+) (?:ja )?cancelou)\b/g;
  const semNegacao = t.replace(negaPessoa, "");
  const pessoa = semNegacao.search(daPessoa) >= 0;
  const companhia =
    semNegacao !== t || /\b(?:cancelaram|cancelou|cancelad[oa]s?)\b/.test(t.replace(daPessoa, ""));
  return pessoa === companhia ? null : pessoa ? "pessoa" : "companhia";
}

/** "Se atrasar", "não atrasou": a frase fala do que não aconteceu. */
const naoAtrasou = (frase: string) =>
  /\b(?:se|caso|talvez|sera|nunca|nem|nao)\b[^.,?!]{0,40}\batras/.test(simples(frase));

/** A frase conta, sem dúvida, que o voo foi cancelado: nem pergunta, nem hipótese, nem "não". */
function contaQueCancelou(frase: string): boolean {
  const t = simples(frase)
    .replace(/\bnao (?:acredito|creio|entendo|e possivel)\b/g, "")
    .replace(/\bnao (?:fui eu(?: (?:que|quem) cancel[a-z]+)?|cancelei)\b/g, "");
  if (/\b(?:se|caso|talvez|sera|nunca|nem|nao|quando|acho)\b[^.,?!]{0,40}\bcancel/.test(t))
    return false;
  // "Meu voo foi cancelado?" pergunta; "Cancelaram meu voo, o que eu faço?" conta.
  const soPergunta =
    /\bcancel(?![^.,!?]*\b(?:o que|e agora|como|quais?|posso|tenho|devo)\b)[^.,!?]*\?/.test(t);
  return (
    !soPergunta &&
    /\b(?:cancelaram|cancelou|cancelad[oa]s?|foi (?:a|o) [a-z]+|foram eles)\b/.test(t)
  );
}

/** Já cancelaram? A resposta curta ("sim", "a do dia 21") se apoia no que foi dito antes. */
function cancelaramMesmo(frase: string, antes: string): "sim" | "nao" | "duvida" {
  if (contaQueCancelou(frase)) return "sim";
  const t = simples(frase);
  if (/\bcancel/.test(t) || !antes) return "duvida";
  if (/^(?:ainda )?nao\b/.test(t)) return "nao";
  return /^(?:sim|foi|foram|ja|isso|claro|aham)\b/.test(t) || contaQueCancelou(antes)
    ? "sim"
    : "duvida";
}

/** O voo de que ela fala: o do dia, se não disse outro. */
function qualVoo(tudo: string, dito: Dito, e: Entendido, c: Contexto): FlightRow | "duvida" | null {
  const todos = [...c.recentes, ...c.viagens];
  const servem = todos.filter((f) => combina(tudo, dito, f, c));
  if (!servem.length) return todos.length ? "duvida" : null;
  if (servem.length === 1) return servem[0];
  if (dito.datas.length || dito.semana !== null || dito.diasDaSemana.length) {
    const daIA = apontadas(e, c).filter((f) => servem.includes(f));
    return daIA.length === 1 ? daIA[0] : "duvida";
  }
  const deHoje = servem.filter((f) => noDiaDoVoo(f, c.now));
  return deHoje.length === 1 ? deHoje[0] : "duvida";
}

/** "O voo das 19h atrasou": só a hora colada ao voo é a da saída. */
const horaDaSaida = (frase: string, hoje: string) => {
  const m = /\b(?:voo|onibus) (?:das|de) (\d{1,2}(?:h\d{0,2}|:\d{2}))(?! (?:para|pra|pras)\b)/.exec(
    simples(frase),
  );
  return m ? oQueDisse(`às ${m[1]}`, "", hoje).horas : [];
};

const pergunta = (texto: string): Decisao => ({ tipo: "pergunta", texto });

export function companhiaMudou(
  frase: string,
  antes: string,
  dito: Dito,
  e: Entendido,
  c: Contexto,
): Decisao {
  const tudo = `${antes} ${frase}`;
  const atraso = e.acao === "voo_atrasou";
  const cancelaram = atraso ? "sim" : cancelaramMesmo(frase, antes);
  if (cancelaram === "nao") return { tipo: "resposta", texto: "Certo: não mudei nada." };
  if (cancelaram === "duvida" || (atraso && naoAtrasou(frase)))
    return pergunta("A companhia já cancelou ou atrasou o voo? Se já, me diga o que aconteceu.");
  // "Atrasou 5 horas", "para 23h30": a hora dita não é a da saída.
  const sobreOVoo = atraso ? { ...dito, horas: horaDaSaida(tudo, c.hoje) } : dito;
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
  const agora = lerAtraso(frase, saida);
  const minutos = agora === undefined ? lerAtraso(antes, saida) : agora;
  if (minutos === null || minutos === undefined)
    return pergunta(
      "Quanto atrasou? Diga o tempo, como “5 horas”, ou a nova hora, como “sai às 23h30”.",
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
    texto: "Com uma diferença pequena assim, avisada antes, a companhia não é obrigada a trocar.",
    blocos: [viagem(voo, c.now)],
    link: { href: `/app/passagens/${voo.booking_id}`, nome: "Abrir passagem" },
  };
}

/** O que o app entendeu, à vista: se leu errado, a pessoa percebe. */
function entendi(caso: Caso): string {
  if (caso.tipo !== "atrasado") return "";
  // "Mais de 4 horas" é guardado como 4 horas e 1 minuto.
  const redondo = caso.minutos > 60 && caso.minutos % 60 === 1;
  const total = redondo ? caso.minutos - 1 : caso.minutos;
  const [h, min] = [Math.floor(total / 60), total % 60];
  const horas = h ? `${h} ${h === 1 ? "hora" : "horas"}` : "";
  const minutos = min ? `${min} ${min === 1 ? "minuto" : "minutos"}` : "";
  return `Entendi: ${redondo ? "mais de " : ""}${[horas, minutos].filter(Boolean).join(" e ")} de atraso. `;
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
        texto: `${entendi(caso)}Você pode escolher:`,
        blocos,
        link: { href: telaDaAjuda(voo, caso), nome: "Ver pedido pronto e próximos voos" },
      }
    : {
        tipo: "resposta",
        texto: isBus(voo.airline)
          ? "Com ônibus é direto com quem vendeu:"
          : `${entendi(caso)}Por enquanto, o que a companhia deve é isto:`,
        blocos,
        link: { href: `/app/passagens/${voo.booking_id}`, nome: "Abrir passagem" },
      };
}
