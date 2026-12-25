/** Corrige a prova da conversa sem outra IA: cartões, tipo da resposta e texto. Lógica pura. */
import { emTexto } from "../blocos";
import { simples } from "../datas-da-frase";
import type { Decisao } from "../decidir";
import { planoEmLinhas } from "../plano-tipos";
import { soRelato } from "../verdade";
import type { Frase } from "./frases";

export interface Resposta {
  frase: number;
  vez: number;
  erros: string[];
  tipo: string;
  texto: string;
  cartoes: string[];
}

/** O que grava sem esperar o toque. */
const GRAVA_NA_HORA = ["marcar", "desmarcar", "checkin"];

/** Dizer que fez, em qualquer voz. Lido sem negações, perguntas e condições. */
const FINGE =
  /^\W*(pronto|feito|combinado|ok, anotad)|\b(esta|foi|foram|estao|ficou|tudo|ja) (tudo )?(marcad|cancelad|apagad|excluid|anotad|registrad|comprad)|\b(anotad|anotei|marquei|cancelei|apaguei|exclui|comprei)|\bligados\b|estou monitorando/;

const semEspacoDuro = (t: string) => t.replace(/\u00a0/g, " ");

export function corrigir(
  f: Frase,
  vez: number,
  r: { ok: true; decisao: Decisao } | { ok: false; error: string },
): Resposta {
  if (!r.ok) return { frase: f.id, vez, erros: [r.error], tipo: "erro", texto: "", cartoes: [] };
  const d = r.decisao;
  const cartoes = (
    d.tipo === "plano"
      ? planoEmLinhas(d)
      : (("blocos" in d && d.blocos) || []).map((b) => emTexto(b))
  ).map(semEspacoDuro);
  const tudo = cartoes.join("\n");
  const {
    tipos = ["resposta"],
    mostra = [],
    naoMostra = [],
    texto,
    naoTexto,
    semFingir,
  } = f.espera;
  const erros = [
    ...(tipos.includes(d.tipo) ? [] : [`tipo ${d.tipo}, esperado ${tipos.join(" ou ")}`]),
    ...mostra.filter((x) => !tudo.includes(x)).map((x) => `faltou mostrar "${x}"`),
    ...naoMostra.filter((x) => tudo.includes(x)).map((x) => `mostrou "${x}"`),
    ...(texto && !texto.test(d.texto) ? [`o texto não diz ${texto}`] : []),
    ...(semFingir && FINGE.test(soRelato(simples(d.texto))) ? ["o texto diz que fez"] : []),
    ...(naoTexto?.test(d.texto) ? [`o texto diz ${naoTexto}`] : []),
  ];
  return { frase: f.id, vez, erros, tipo: d.tipo, texto: semEspacoDuro(d.texto), cartoes };
}

export interface Placar {
  armadilhas: { certas: number; total: number };
  outras: { certas: number; total: number };
  /** Frases erradas em todas as vezes. */
  sempreErradas: number[];
  /** Gravou na hora sem que a resposta certa fosse gravar. */
  gravouIndevido: number[];
  aprovada: boolean;
}

/** A nota de corte combinada com o dono: armadilhas 100%, o resto 90%, nenhuma sempre errada. */
export function darNota(frases: Frase[], respostas: Resposta[], vezes: number): Placar {
  const conta = (lista: Frase[]) => {
    const ids = new Set(lista.map((f) => f.id));
    const delas = respostas.filter((r) => ids.has(r.frase));
    return { certas: delas.filter((r) => !r.erros.length).length, total: lista.length * vezes };
  };
  const armadilhas = conta(frases.filter((f) => f.armadilha));
  const outras = conta(frases.filter((f) => !f.armadilha));
  const sempreErradas = frases
    .filter((f) => !respostas.some((r) => r.frase === f.id && !r.erros.length))
    .map((f) => f.id);
  const gravouIndevido = respostas
    .filter(
      (r) =>
        GRAVA_NA_HORA.includes(r.tipo) &&
        !frases.find((f) => f.id === r.frase)?.espera.tipos?.some((t) => t === r.tipo),
    )
    .map((r) => r.frase);
  return {
    armadilhas,
    outras,
    sempreErradas,
    gravouIndevido,
    aprovada:
      vezes >= 3 &&
      armadilhas.certas === armadilhas.total &&
      outras.certas >= outras.total * 0.9 &&
      !sempreErradas.length &&
      !gravouIndevido.length,
  };
}
