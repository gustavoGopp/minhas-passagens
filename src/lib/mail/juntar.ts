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

/**
 * Código de companhia (localizador): 6 letras ou números, num e-mail que não é de
 * agência. Qualquer outro código é tratado como número de pedido (agência).
 */
const ehCodigoDeCompanhia = (d: BookingDraft) =>
  d.channel !== "agency" && /^[A-Z0-9]{6}$/.test(maiusculas(d.locator));

/**
 * O que liga dois e-mails de códigos diferentes (ou sem código), olhando só os dois.
 * `forca` desempata quando um e-mail combina com mais de uma passagem. As travas que
 * valem para a passagem inteira (valor, passageiros, códigos) ficam em `ligacao`.
 */
function eloDoPar(a: BookingDraft, b: BookingDraft): { elo: Elo; forca: number } | null {
  const semCodigo = !a.locator.trim() || !b.locator.trim();
  const mesmaRotaEDia = iguais(conjunto(a, rotaEDia), conjunto(b, rotaEDia));
  if (a.status === "cancelled" || b.status === "cancelled") {
    // Só o cancelamento SEM código procura a passagem pelos trechos (rota e dia).
    const [cancelamento, outro] = a.status === "cancelled" ? [a, b] : [b, a];
    const serve = !cancelamento.locator.trim() && outro.status !== "cancelled" && mesmaRotaEDia;
    return serve ? { elo: "sem-codigo", forca: 2 } : null;
  }
  const [va, vb] = [conjunto(a, voo), conjunto(b, voo)];
  // Decisão 7: pelo menos um trecho igual em rota, dia e hora.
  if (emComum(va, vb))
    return { elo: semCodigo ? "sem-codigo" : "voo", forca: iguais(va, vb) ? 4 : 3 };
  // Um deles sem código, com os mesmos trechos em outro horário: junta, com aviso.
  if (semCodigo && mesmaRotaEDia) return { elo: "rota-e-dia", forca: 2 };
  // Decisão 2, só agência × companhia: o pedido da agência e um e-mail sem valor da
  // companhia, com um trecho na mesma rota e dia (horário diferente).
  const agenciaEOutro =
    (a.channel === "agency" && !temValor(b)) || (b.channel === "agency" && !temValor(a));
  if (agenciaEOutro && emComum(conjunto(a, rotaEDia), conjunto(b, rotaEDia)))
    return { elo: "rota-e-dia", forca: 1 };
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
    comCodigo.find((m) => ehCodigoDeCompanhia(m.draft)) ?? comCodigo[0]
  )?.draft.locator.trim();
  const agencia = membros.find((m) => m.draft.channel === "agency");
  const pedidos = comCodigo
    .filter((m) => !ehCodigoDeCompanhia(m.draft))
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

interface Monte {
  /** Do mais velho ao mais novo. */
  membros: Email[];
  elos: Set<Elo>;
}

const antes = (a: Email, b: Email) =>
  a.receivedAt.localeCompare(b.receivedAt) || a.id.localeCompare(b.id);

/** A passagem do monte já estava toda cancelada quando o e-mail `e` chegou. */
function canceladaAntesDe(m: Monte, e: Email) {
  if (!m.membros.some((x) => x.draft.status === "cancelled")) return false;
  const ate = m.membros.filter((x) => antes(x, e) < 0);
  if (!ate.length) return false;
  return (ate.length > 1 ? juntar(ate, m.elos).draft : ate[0].draft).status === "cancelled";
}

/**
 * Dois montes podem ser a mesma passagem? Travas da passagem inteira, e depois o melhor
 * elo entre um e-mail de cada lado.
 */
function ligacao(u: Monte, v: Monte): { elo: Elo; forca: number } | null {
  const de = (m: Monte) => m.membros.map((x) => x.draft);
  // No máximo um código de companhia e um número de pedido por passagem: e-mail com o
  // código de outra compra não entra, mesmo sem valor e no mesmo voo.
  const tipos = (m: Monte) =>
    new Set(
      de(m)
        .filter((d) => d.locator.trim())
        .map((d) => (ehCodigoDeCompanhia(d) ? "companhia" : "pedido")),
    );
  if (emComum(tipos(u), tipos(v))) return null;
  // Duas compras de verdade têm valor cada uma: ficam separadas.
  if (de(u).some(temValor) && de(v).some(temValor)) return null;
  if (de(u).some((a) => de(v).some((b) => passageirosDiferentes(a, b)))) return null;
  const cias = (m: Monte) => new Set(de(m).map((d) => maiusculas(d.airline)));
  if (!emComum(cias(u), cias(v))) return null;

  let melhor: { elo: Elo; forca: number } | null = null;
  for (const a of u.membros)
    for (const b of v.membros) {
      // Nada entra numa passagem que já estava cancelada quando o e-mail chegou.
      const [velho, novo, monteDoVelho] = antes(a, b) < 0 ? [a, b, u] : [b, a, v];
      if (velho.draft.status === "cancelled" || canceladaAntesDe(monteDoVelho, novo)) continue;
      const e = eloDoPar(a.draft, b.draft);
      if (e && (!melhor || e.forca > melhor.forca)) melhor = e;
    }
  return melhor;
}

/**
 * Separa os e-mails em grupos, um por passagem, e junta os que têm mais de um e-mail.
 *
 * 1. E-mails com o mesmo código formam um monte.
 * 2. Dois montes viram um só quando podem ser a mesma passagem (`ligacao`). A cada
 *    rodada une-se o par de elo mais forte, e a conta é refeita: um monte que ganhou
 *    valor ou código de companhia não se une a outro que também tem. Assim um e-mail
 *    não serve de ponte entre passagens diferentes.
 * 3. Um cancelamento sem código que serviria para mais de uma passagem não cancela
 *    nenhuma: fica à parte, para o dono decidir.
 * O resultado não depende da ordem em que os e-mails chegam à função.
 */
export function agrupar(emails: Email[]): Grupo[] {
  const ordem = [...emails].sort(antes);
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

  const cancelamentoSolto = (m: Monte) =>
    m.membros.length === 1 &&
    m.membros[0].draft.status === "cancelled" &&
    !m.membros[0].draft.locator.trim();
  const unirOMelhorPar = () => {
    const pares: { a: number; b: number; elo: Elo; forca: number }[] = [];
    for (let a = 0; a < montes.length; a++)
      for (let b = a + 1; b < montes.length; b++) {
        const l = ligacao(montes[a], montes[b]);
        if (l) pares.push({ a, b, ...l });
      }
    const escolhido = pares
      .filter((p) => {
        // Cancelamento sem código que serve para mais de uma passagem: não escolhe.
        const solto = [p.a, p.b].find((i) => cancelamentoSolto(montes[i]));
        return (
          solto === undefined || pares.filter((q) => q.a === solto || q.b === solto).length === 1
        );
      })
      .sort((p, q) => q.forca - p.forca || p.a - q.a || p.b - q.b)[0];
    if (!escolhido) return false;
    const { a, b, elo } = escolhido;
    montes[a] = {
      membros: [...montes[a].membros, ...montes[b].membros].sort(antes),
      elos: new Set([...montes[a].elos, ...montes[b].elos, elo]),
    };
    montes.splice(b, 1);
    return true;
  };
  while (unirOMelhorPar());

  return montes.map((m) => ({
    membros: m.membros,
    junta: m.membros.length > 1 ? juntar(m.membros, m.elos) : null,
  }));
}
