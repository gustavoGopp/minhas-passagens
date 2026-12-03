import type { BookingDraft, LegDraft } from "@/lib/trips/draft";

/**
 * Vários e-mails da mesma passagem viram uma passagem só (issue 114; tabela aprovada pelo
 * dono em 03/12, em dedupe.test.ts). Puro.
 *
 * Regra: o e-mail mais novo decide HORÁRIO e SITUAÇÃO só dos trechos que cita; VALOR e
 * DATA DA COMPRA vêm do e-mail de compra; trecho que só o e-mail antigo cita continua.
 * O rascunho não diz o tipo do e-mail: "e-mail de compra" é o mais antigo que traz valor
 * (sem nenhum com valor, o mais antigo).
 */

export interface Email {
  id: string;
  receivedAt: string;
  draft: BookingDraft;
}

export interface Junta {
  /** A passagem já juntada. */
  draft: BookingDraft;
  /** Os e-mails que entraram nela. */
  de: string[];
  /** Por que conferir (juntado sem código igual, cancelamento de um trecho só). */
  aviso: string | null;
  /** O e-mail mais novo cancela só parte dos trechos. */
  parcial: boolean;
}

export interface Grupo {
  /** Do mais velho ao mais novo. O último representa o grupo na tela. */
  membros: Email[];
  junta: Junta | null;
}

export const AVISO_VOO_IGUAL = "Juntado por voo igual, códigos diferentes.";
export const AVISO_ROTA_E_DIA = "Juntado por rota e dia; horário diferente: confira.";
export const AVISO_CANCELA_PARTE = "O e-mail mais novo cancela só um trecho: confira.";

const maiusculas = (s: string) => s.trim().toUpperCase();
const rota = (l: LegDraft) => `${maiusculas(l.origin)}-${maiusculas(l.destination)}`;
const rotaEDia = (l: LegDraft) => `${rota(l)}-${l.departure_local.slice(0, 10)}`;
const voo = (l: LegDraft) => `${rotaEDia(l)}T${l.departure_local.slice(11, 16)}`;
const conjunto = (d: BookingDraft, chave: (l: LegDraft) => string) => new Set(d.legs.map(chave));
const temValor = (d: BookingDraft) => Boolean(d.amount.trim() || d.miles.trim());
const emComum = (a: Set<string>, b: Set<string>) => [...a].some((x) => b.has(x));
const iguais = (a: Set<string>, b: Set<string>) =>
  a.size === b.size && [...a].every((x) => b.has(x));

/** Os dois trazem nome de passageiro e nenhum nome se repete: são pessoas diferentes. */
function passageirosDiferentes(a: BookingDraft, b: BookingDraft) {
  const nomes = (d: BookingDraft) =>
    new Set(d.legs.map((l) => maiusculas(l.passenger)).filter(Boolean));
  const [na, nb] = [nomes(a), nomes(b)];
  return na.size > 0 && nb.size > 0 && !emComum(na, nb);
}

type Elo = "codigo" | "sem-codigo" | "voo" | "rota-e-dia";

/** O que liga dois e-mails à mesma passagem (null: são passagens diferentes). */
function elo(a: BookingDraft, b: BookingDraft): Elo | null {
  const [ca, cb] = [maiusculas(a.locator), maiusculas(b.locator)];
  if (ca && ca === cb) return "codigo";
  if (passageirosDiferentes(a, b)) return null;
  // Um deles sem código, com os mesmos trechos (rota e dia).
  if ((!ca || !cb) && iguais(conjunto(a, rotaEDia), conjunto(b, rotaEDia))) return "sem-codigo";
  if (a.status === "cancelled" || b.status === "cancelled") return null;
  if (maiusculas(a.airline) !== maiusculas(b.airline)) return null;
  // Duas compras de verdade têm valor cada uma: ficam separadas.
  if (temValor(a) && temValor(b)) return null;
  // Decisão 7: mesma companhia e pelo menos um trecho igual em rota, dia e hora.
  if (emComum(conjunto(a, voo), conjunto(b, voo))) return "voo";
  // Decisão 2, só agência × companhia: o pedido da agência e um e-mail sem valor da
  // companhia, com um trecho na mesma rota e dia (horário diferente).
  const agenciaEOutro =
    (a.channel === "agency" && !temValor(b)) || (b.channel === "agency" && !temValor(a));
  if (agenciaEOutro && emComum(conjunto(a, rotaEDia), conjunto(b, rotaEDia))) return "rota-e-dia";
  return null;
}

const ddmmaaaa = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

interface TrechoJuntado {
  trecho: LegDraft;
  /** O e-mail mais novo que cita este trecho é um cancelamento. */
  cancelado: string | null;
}

/** Junta os trechos, do e-mail mais velho ao mais novo. */
function juntarTrechos(membros: Email[]): TrechoJuntado[] {
  const out: TrechoJuntado[] = [];
  const codigosVistos = new Set<string>();
  for (const m of membros) {
    const codigo = maiusculas(m.draft.locator);
    for (const l of m.draft.legs) {
      let i = out.findIndex((t) => rotaEDia(t.trecho) === rotaEDia(l));
      // Remarcação para outro dia: só com o mesmo código, e quando a rota é única dos
      // dois lados (não dá para confundir com outro trecho).
      if (i < 0 && codigo && codigosVistos.has(codigo)) {
        const mesmos = out.filter((t) => rota(t.trecho) === rota(l));
        if (mesmos.length === 1 && m.draft.legs.filter((x) => rota(x) === rota(l)).length === 1)
          i = out.indexOf(mesmos[0]);
      }
      const cancelado = m.draft.status === "cancelled" ? m.receivedAt : null;
      if (i < 0) {
        out.push({ trecho: l, cancelado });
        continue;
      }
      const antes = out[i].trecho;
      const mudou = antes.departure_local !== l.departure_local;
      out[i] = {
        cancelado,
        trecho: {
          ...antes,
          ...l,
          flight_number: l.flight_number || (mudou ? "" : antes.flight_number),
          arrival_local: l.arrival_local || (mudou ? "" : antes.arrival_local),
          passenger: l.passenger || antes.passenger,
        },
      };
    }
    if (codigo) codigosVistos.add(codigo);
  }
  return out;
}

function juntar(membros: Email[], elos: Set<Elo>): Junta {
  const compra = membros.find((m) => temValor(m.draft)) ?? membros[0];
  const doMaisNovo = [...membros].reverse();
  const trechos = juntarTrechos(membros);
  const ativos = trechos.filter((t) => !t.cancelado);
  const tudoCancelado = ativos.length === 0;
  const parcial = !tudoCancelado && ativos.length < trechos.length;

  // Código da companhia vence; o pedido da agência vai para as notas (decisão 1).
  const comCodigo = doMaisNovo.filter((m) => m.draft.locator.trim());
  const codigo = (
    comCodigo.find((m) => m.draft.channel !== "agency") ?? comCodigo[0]
  )?.draft.locator.trim();
  const agencia = membros.find((m) => m.draft.channel === "agency");
  const pedidos = membros
    .filter((m) => m.draft.channel === "agency" && m.draft.locator.trim())
    .map((m) => m.draft.locator.trim())
    .filter((p) => maiusculas(p) !== maiusculas(codigo ?? ""));
  const notas = [
    ...membros.map((m) => m.draft.notes.trim()),
    ...pedidos.map((p) => `Pedido da agência: ${p}.`),
    ...trechos
      .filter((t) => parcial && t.cancelado)
      .map(
        (t) =>
          `Trecho ${maiusculas(t.trecho.origin)} → ${maiusculas(t.trecho.destination)} de ${ddmmaaaa(t.trecho.departure_local)} cancelado pelo e-mail de ${ddmmaaaa(t.cancelado ?? "")}.`,
      ),
  ].filter(Boolean);

  const situacao = tudoCancelado
    ? "cancelled"
    : (doMaisNovo.find((m) => m.draft.status !== "cancelled")?.draft.status ?? "active");
  const aviso = parcial
    ? AVISO_CANCELA_PARTE
    : elos.has("rota-e-dia")
      ? AVISO_ROTA_E_DIA
      : elos.has("voo")
        ? AVISO_VOO_IGUAL
        : null;
  return {
    draft: {
      ...compra.draft,
      locator: codigo ?? "",
      channel: agencia?.draft.channel ?? compra.draft.channel,
      seller: agencia?.draft.seller || compra.draft.seller,
      status: situacao,
      notes: [...new Set(notas)].join("\n"),
      legs: (tudoCancelado ? trechos : ativos).map((t) => t.trecho),
    },
    de: membros.map((m) => m.id),
    aviso,
    parcial,
  };
}

/**
 * Separa os e-mails em grupos, um por passagem, e junta os que têm mais de um e-mail.
 *
 * Em duas etapas, para um e-mail não servir de ponte entre passagens diferentes:
 * 1. e-mails com o mesmo código formam um grupo;
 * 2. dois grupos só se unem se as passagens JÁ JUNTADAS de cada um puderem ser a mesma
 *    (a regra de `elo`, aplicada ao grupo inteiro: valor, passageiros, situação). Depois
 *    de cada união a conta é refeita, então um grupo que ganhou valor não se une a outro
 *    que também tem.
 */
export function agrupar(emails: Email[]): Grupo[] {
  const ordem = [...emails].sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));
  interface Monte {
    membros: Email[];
    elos: Set<Elo>;
  }
  const montes: Monte[] = [];
  const porCodigo = new Map<string, Monte>();
  for (const e of ordem) {
    const codigo = maiusculas(e.draft.locator);
    const monte = codigo ? porCodigo.get(codigo) : undefined;
    if (monte) {
      monte.membros.push(e);
      monte.elos.add("codigo");
      continue;
    }
    const novo = { membros: [e], elos: new Set<Elo>() };
    montes.push(novo);
    if (codigo) porCodigo.set(codigo, novo);
  }

  const resumo = (m: Monte) =>
    m.membros.length > 1 ? juntar(m.membros, m.elos).draft : m.membros[0].draft;
  const unirUmPar = () => {
    for (let a = 0; a < montes.length; a++)
      for (let b = a + 1; b < montes.length; b++) {
        const e = elo(resumo(montes[a]), resumo(montes[b]));
        if (!e) continue;
        montes[a] = {
          membros: [...montes[a].membros, ...montes[b].membros].sort((x, y) =>
            x.receivedAt.localeCompare(y.receivedAt),
          ),
          elos: new Set([...montes[a].elos, ...montes[b].elos, e]),
        };
        montes.splice(b, 1);
        return true;
      }
    return false;
  };
  while (unirUmPar());

  return montes.map((m) => ({
    membros: m.membros,
    junta: m.membros.length > 1 ? juntar(m.membros, m.elos) : null,
  }));
}
