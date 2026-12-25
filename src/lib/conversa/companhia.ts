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
import { atrasoDito } from "./atraso";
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
    /\b(?:cancelei|desmarquei|fui eu(?: (?:que|quem) cancel[a-z]+)?|(?:tinha|tenho|havia) cancelado|cancelad[oa] por mim)\b/g;
  const semNegacao = t.replace(negaPessoa, "");
  const pessoa = semNegacao.search(daPessoa) >= 0;
  const companhia =
    semNegacao !== t || /\b(?:cancelaram|cancelou|cancelad[oa]s?)\b/.test(t.replace(daPessoa, ""));
  return pessoa === companhia ? null : pessoa ? "pessoa" : "companhia";
}

/** "E se cancelarem?", "não atrasou": a frase fala do que não aconteceu. */
function naoAconteceu(frase: string, verbo: "cancel" | "atras"): boolean {
  const t = simples(frase);
  return (
    new RegExp(`\\bse\\b[^.,?!]{0,40}\\b${verbo}`).test(t) ||
    new RegExp(`\\bnao (?:(?:foi|esta|ta|me|nos|vai) ){0,2}${verbo}(?!ei\\b)`).test(t)
  );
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
  if (naoAconteceu(frase, atraso ? "atras" : "cancel"))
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
  const minutos = atrasoDito(frase, saida) ?? atrasoDito(antes, saida);
  if (minutos === null)
    return pergunta(
      "Quanto atrasou? Diga o tempo, como “5 horas”, ou a nova hora, como “sai às 23h30”.",
    );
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
