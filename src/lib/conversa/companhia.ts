/**
 * "Cancelaram meu voo", "meu voo atrasou": qual é o voo, quanto atrasou e o que a pessoa
 * pode pedir (tabela aprovada pelo dono em 24/12/2026, linhas 12 a 18). Nada é gravado.
 * As regras de cada caso estão em lib/protecao/direitos.ts. Lógica pura.
 */
import {
  ajudaDoVoo,
  direitoNaMudanca,
  ehInternacional,
  noDiaDoVoo,
  telaDaAjuda,
  type Caso,
} from "@/lib/protecao/direitos";
import { isBus } from "@/lib/trips/airlines";
import type { FlightRow } from "@/lib/trips/draft";
import { nota, viagem, type Bloco } from "./blocos";
import { partidaLocal, type Contexto } from "./contexto";
import { disseAlgo, simples, type Dito } from "./datas-da-frase";
import type { Decisao } from "./decidir";
import { apontadas, combina } from "./qual-viagem";
import type { Entendido } from "./schema";

/** Quem cancelou, pelo verbo da frase; null quando ela não diz. */
export function cancelouQuem(frase: string): "pessoa" | "companhia" | null {
  const t = simples(frase);
  const pessoa = /\b(cancelei|desmarquei)\b/.test(t);
  const companhia = /\b(cancelaram|cancelou|(foi|foram|esta|ta) cancelad[oa]s?)\b/.test(t);
  return pessoa === companhia ? null : pessoa ? "pessoa" : "companhia";
}

const NUMEROS =
  "zero uma duas tres quatro cinco seis sete oito nove dez onze doze treze quatorze quinze".split(
    " ",
  );
const DIA_MIN = 1440;

/** Quantos minutos de atraso a frase diz; null quando não diz ou deixa dúvida. */
export function atrasoDito(frase: string, saida: string): number | null {
  const t = simples(frase)
    .replace(/\bmeia hora\b/g, "30 minutos")
    .replace(new RegExp(`\\b(${NUMEROS.join("|")})(?= (?:horas?|minutos?)\\b)`, "g"), (n) =>
      String(NUMEROS.indexOf(n)),
    );
  const nova =
    /\b(?:para|pra|pro|pras|(?:sai|saindo|saida|sair|vai sair|parte)(?: \w+)?)(?: (amanha))?(?: (?:as|a))? (\d{1,2})(?:(?::|h)(\d{2})?h?| horas?)?\b(?! ?min)(?: da (manha|tarde|noite|madrugada))?/.exec(
      t,
    );
  if (nova) return ateANovaHora(nova, saida);

  const horas =
    /(?<!\b(?:as|das) )\b(\d{1,2})(?:h(\d{2})?| horas?)\b(?:(?: e)? (\d{1,2}) ?min|( e meia))?/.exec(
      t,
    );
  const minutos = /\b(\d{1,3}) ?min(?:utos?)?\b/.exec(t);
  if (!horas && !minutos) return null;
  const total = horas
    ? Number(horas[1]) * 60 + Number(horas[2] ?? horas[3] ?? 0) + (horas[4] ? 30 : 0)
    : Number(minutos![1]);
  if (!total) return null;
  // "Mais de 4 horas" já passou do limite de 4 horas.
  return total + (/\bmais de \d/.test(t) ? 1 : /\bquase \d/.test(t) ? -1 : 0);
}

function ateANovaHora(m: RegExpExecArray, saida: string): number | null {
  const [, amanha, h, min, turno] = m;
  let hora = Number(h);
  if (hora > 23 || Number(min ?? 0) > 59) return null;
  if ((turno === "tarde" || turno === "noite") && hora < 12) hora += 12;
  const antes = Number(saida.slice(11, 13)) * 60 + Number(saida.slice(14, 16));
  const nova = hora * 60 + Number(min ?? 0);
  // "Para as 9h" de um voo das 19h: 21h de hoje ou 9h de amanhã?
  const ambigua = !turno && !amanha && !min && hora < 12 && nova < antes && nova + 720 > antes;
  if (ambigua) return null;
  const diferenca = nova - antes + (amanha || nova <= antes ? DIA_MIN : 0);
  return diferenca > 0 ? diferenca : null;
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
  // "Atrasou 5 horas", "para 23h30": a hora dita não é a da saída.
  const sobreOVoo = atraso ? { ...dito, horas: [] } : dito;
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
  const minutos = atrasoDito(frase, saida) ?? atrasoDito(antes, saida);
  if (minutos === null)
    return pergunta("Quanto atrasou? Diga o tempo, como “5 horas”, ou a nova hora com os minutos.");
  if (noDiaDoVoo(voo, c.now)) return responder(voo, { tipo: "atrasado", minutos }, c);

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
        texto: "Você pode escolher:",
        blocos,
        link: { href: telaDaAjuda(voo, caso), nome: "Ver pedido pronto e próximos voos" },
      }
    : {
        tipo: "resposta",
        texto: isBus(voo.airline)
          ? "Com ônibus é direto com quem vendeu:"
          : "Por enquanto, o que a companhia deve é isto:",
        blocos,
        link: { href: `/app/passagens/${voo.booking_id}`, nome: "Abrir passagem" },
      };
}
