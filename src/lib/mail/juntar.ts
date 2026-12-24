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
  /**
   * Não é um e-mail: é uma passagem JÁ cadastrada (issue 115), que entra na conta como o
   * item mais antigo. Vale o id dela. Duas cadastradas nunca se juntam entre si.
   */
  cadastrada?: string;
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
  /** Um e-mail sem código troca o dia de um trecho: o dono confirma se substitui. */
  pergunta: string | null;
  /** Um trecho que tinha sido cancelado foi citado de novo por um e-mail mais novo. */
  reativada: boolean;
}

export interface Grupo {
  /** Do mais velho ao mais novo. O último representa o grupo na tela. */
  membros: Email[];
  junta: Junta | null;
  /** A linha não foi juntada a outra, mas parece a mesma passagem: o dono decide. */
  aviso?: string;
  desmarcada?: true;
}

export const AVISO_VOO_IGUAL = "Juntado por voo igual, códigos diferentes.";
export const AVISO_ROTA_E_DIA = "Juntado por rota e dia; horário diferente: confira.";
export const AVISO_CANCELA_PARTE = "O e-mail mais novo cancela só um trecho: confira.";
export const AVISO_PARECE_A_DA_AGENCIA =
  "Parece a mesma passagem da agência: confira antes de importar.";
export const AVISO_COMPANHIA_MUDOU =
  "A companhia mandou cancelamento ou remarcação desta viagem com outro código: confira antes de importar.";
export const AVISO_PARECE_MAIS_DE_UMA =
  "Parece a mesma passagem de mais de uma linha: confira antes de importar.";
export const avisoCancelamentoAnterior = (codigo: string) =>
  codigo
    ? `Há um cancelamento anterior do código ${codigo}: confira antes de importar.`
    : "Há um cancelamento anterior desta passagem: confira antes de importar.";
export const ehAvisoDeCancelamento = (aviso: string | undefined) =>
  /^Há um cancelamento /.test(aviso ?? "") || aviso === AVISO_COMPANHIA_MUDOU;
export const avisoHaCancelamento = (codigo: string) =>
  codigo
    ? `Há um cancelamento (código ${codigo}) que parece desta passagem: confira antes de importar.`
    : "Há um cancelamento sem código que parece desta passagem: confira antes de importar.";
export const avisoPareceADoCodigo = (codigo: string) =>
  codigo
    ? `Parece a mesma passagem do código ${codigo}: confira antes de importar.`
    : "Parece a mesma passagem de outra linha: confira antes de importar.";

const maiusculas = (s: string) => s.trim().toUpperCase();
const rota = (l: LegDraft) => `${maiusculas(l.origin)}-${maiusculas(l.destination)}`;
const rotaEDia = (l: LegDraft) => `${rota(l)}-${l.departure_local.slice(0, 10)}`;
const voo = (l: LegDraft) => `${rotaEDia(l)}T${l.departure_local.slice(11, 16)}`;
const conjunto = (d: BookingDraft, chave: (l: LegDraft) => string) => new Set(d.legs.map(chave));
const temValor = (d: BookingDraft) => Boolean(d.amount.trim() || d.miles.trim());
const emComum = (a: Set<string>, b: Set<string>) => [...a].some((x) => b.has(x));
const iguais = (a: Set<string>, b: Set<string>) =>
  a.size === b.size && [...a].every((x) => b.has(x));
const dentro = (a: Set<string>, b: Set<string>) => a.size > 0 && [...a].every((x) => b.has(x));

/** Os dois trazem nome de passageiro e nenhum nome se repete: são pessoas diferentes. */
function passageirosDiferentes(a: BookingDraft, b: BookingDraft) {
  const nomes = (d: BookingDraft) =>
    new Set(d.legs.map((l) => maiusculas(l.passenger)).filter(Boolean));
  const [na, nb] = [nomes(a), nomes(b)];
  return na.size > 0 && nb.size > 0 && !emComum(na, nb);
}

type Elo = "codigo" | "sem-codigo" | "voo" | "rota-e-dia" | "substitui";

/**
 * Código de companhia (localizador): 6 letras ou números, num e-mail que não é de
 * agência. Qualquer outro código é tratado como número de pedido (agência).
 */
export const ehCodigoDeCompanhia = (d: BookingDraft) =>
  d.channel !== "agency" && /^[A-Z0-9]{6}$/.test(maiusculas(d.locator));

const ddmmaaaa = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

interface TrechoJuntado {
  trecho: LegDraft;
  /** O e-mail mais novo que cita este trecho é um cancelamento. */
  cancelado: string | null;
  /** Já foi cancelado e um e-mail mais novo, que não é cancelamento, o citou de novo. */
  reativado?: boolean;
  /** Cancelado só porque a passagem cadastrada está cancelada: nenhum e-mail o tirou. */
  herdado?: boolean;
  /** Dia que o trecho tinha antes de um e-mail sem código trocá-lo pela rota. */
  diaTrocado?: string;
}

/**
 * Junta os trechos, do e-mail mais velho ao mais novo. `porRota`: e-mails sem código que
 * entraram como remarcação para outro dia (tabela 115, linha 9).
 */
function juntarTrechos(membros: Email[], porRota: Set<string> = new Set()): TrechoJuntado[] {
  const out: TrechoJuntado[] = [];
  const codigosVistos = new Set<string>();
  for (const m of membros) {
    const codigo = maiusculas(m.draft.locator);
    for (const l of m.draft.legs) {
      let i = out.findIndex((t) => rotaEDia(t.trecho) === rotaEDia(l));
      // Remarcação para outro dia: com o mesmo código, ou sem código quando a passagem
      // foi reconhecida por outro trecho igual; e só quando a rota é única dos dois
      // lados (não dá para confundir com outro trecho).
      const pelaRota = (codigo && codigosVistos.has(codigo)) || porRota.has(m.id);
      const trocaDeDia = i < 0 && pelaRota;
      if (trocaDeDia) {
        const mesmos = out.filter((t) => rota(t.trecho) === rota(l));
        if (mesmos.length === 1 && m.draft.legs.filter((x) => rota(x) === rota(l)).length === 1)
          i = out.indexOf(mesmos[0]);
      }
      const cancelado = m.draft.status === "cancelled" ? m.receivedAt : null;
      if (i < 0) {
        out.push({ trecho: l, cancelado, ...(m.cadastrada && cancelado ? { herdado: true } : {}) });
        continue;
      }
      const antes = out[i].trecho;
      const mudou = antes.departure_local !== l.departure_local;
      out[i] = {
        cancelado,
        reativado: out[i].reativado || (Boolean(out[i].cancelado) && !cancelado),
        diaTrocado:
          trocaDeDia && porRota.has(m.id) ? antes.departure_local.slice(0, 10) : out[i].diaTrocado,
        trecho: {
          ...antes,
          ...l,
          // O trecho cadastrado guarda o id, para a troca não recriar o voo.
          ...(antes.id ? { id: antes.id } : {}),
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

function juntar(membros: Email[], elos: Set<Elo>, porRota: Set<string> = new Set()): Junta {
  // A passagem cadastrada é a base (valor, data da compra, etiqueta, notas dela).
  const compra =
    membros.find((m) => m.cadastrada) ?? membros.find((m) => temValor(m.draft)) ?? membros[0];
  const doMaisNovo = [...membros].reverse();
  const trechos = juntarTrechos(membros, porRota);
  const ativos = trechos.filter((t) => !t.cancelado);
  const tudoCancelado = ativos.length === 0;
  // Trecho de passagem cadastrada cancelada que nenhum e-mail citou fica onde está: um
  // e-mail nunca apaga trecho cadastrado que não cita.
  const ficam = tudoCancelado ? trechos : trechos.filter((t) => !t.cancelado || t.herdado);
  const parcial = !tudoCancelado && ficam.length < trechos.length;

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
  const reativada = !tudoCancelado && trechos.some((t) => t.reativado && !t.cancelado);
  const diaTrocado = trechos.find((t) => t.diaTrocado)?.diaTrocado;
  const aviso = parcial
    ? AVISO_CANCELA_PARTE
    : reativada
      ? avisoCancelamentoAnterior(codigo ?? "")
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
      legs: ficam.map((t) => t.trecho),
    },
    de: membros.map((m) => m.id),
    aviso,
    parcial,
    pergunta: diaTrocado ? `Isto substitui a passagem de ${ddmmaaaa(diaTrocado)}?` : null,
    reativada,
  };
}

/**
 * A passagem cadastrada SEM código com os e-mails de uma mudança que a companhia mandou com
 * código (regra 1 da quinta entrega). Quem chama já conferiu que é a mesma passagem.
 */
export const juntarMudanca = (cadastrada: Email, emails: Email[]): Junta =>
  juntar([cadastrada, ...emails], new Set<Elo>(["rota-e-dia"]));

interface Monte {
  /** Do mais velho ao mais novo. */
  membros: Email[];
  elos: Set<Elo>;
  /** E-mails sem código que entraram como remarcação para outro dia. */
  porRota?: Set<string>;
}

const antes = (a: Email, b: Email) =>
  a.receivedAt.localeCompare(b.receivedAt) || a.id.localeCompare(b.id);
const rascunhos = (m: Monte) => m.membros.map((x) => x.draft);
const resumo = (m: Monte) =>
  m.membros.length > 1 ? juntar(m.membros, m.elos, m.porRota).draft : m.membros[0].draft;
const temCadastrada = (m: Monte) => m.membros.some((x) => x.cadastrada);
const comValor = (m: Monte) => rascunhos(m).some(temValor);
const cias = (m: Monte) => new Set(rascunhos(m).map((d) => maiusculas(d.airline)));
const codigoDe = (m: Monte) => resumo(m).locator.trim();
/** Tipos de código que a passagem já tem: da companhia, de pedido (agência), ou nenhum. */
const tipos = (m: Monte) =>
  new Set(
    rascunhos(m)
      .filter((d) => d.locator.trim())
      .map((d) => (ehCodigoDeCompanhia(d) ? "companhia" : "pedido")),
  );

/**
 * A passagem do monte como estava quando o e-mail `e` chegou (só com os e-mails
 * anteriores). Se `e` é mais velho que todos, vale o primeiro e-mail do monte.
 */
function comoEstava(m: Monte, e: Email): BookingDraft {
  const ate = m.membros.filter((x) => antes(x, e) < 0);
  if (ate.length < 2) return (ate[0] ?? m.membros[0]).draft;
  return juntar(ate, m.elos, m.porRota).draft;
}

/**
 * Para AVISAR (não para juntar) vale a lista inteira de passageiros de cada lado: uma
 * reserva pode ter um e-mail por pessoa. Só não parece a mesma se os dois lados trazem
 * nomes e nenhum se repete.
 */
function nomesNaoBatem(u: Monte, v: Monte) {
  const nomes = (m: Monte) =>
    new Set(
      rascunhos(m).flatMap((d) => d.legs.map((l) => maiusculas(l.passenger)).filter(Boolean)),
    );
  const [nu, nv] = [nomes(u), nomes(v)];
  return nu.size > 0 && nv.size > 0 && !emComum(nu, nv);
}

/** Travas que valem para a passagem inteira, com qualquer tipo de elo. */
function podemSerAMesma(u: Monte, v: Monte) {
  // Duas passagens já cadastradas nunca viram uma por causa de um e-mail.
  if (temCadastrada(u) && temCadastrada(v)) return false;
  // Duas compras de verdade têm valor cada uma: ficam separadas.
  if (comValor(u) && comValor(v)) return false;
  if (rascunhos(u).some((a) => rascunhos(v).some((b) => passageirosDiferentes(a, b)))) return false;
  return emComum(cias(u), cias(v));
}

/**
 * A passagem juntada tem dois trechos da mesma rota sem que algum dos e-mails traga, ele
 * mesmo, dois trechos nessa rota (ida e volta pela mesma rota não existe; duas idas, sim,
 * quando o próprio e-mail as lista).
 */
function temTrechoRepetido(juntada: BookingDraft, membros: Email[]) {
  const rotas = juntada.legs.map(rota);
  const repetidas = rotas.filter((r, i) => rotas.indexOf(r) !== i);
  return repetidas.some(
    (r) => !membros.some((m) => m.draft.legs.filter((l) => rota(l) === r).length > 1),
  );
}

/**
 * Plano B (dono, 04/12): com códigos diferentes, só se junta sozinho o pedido da agência
 * com o código da companhia, quando algum e-mail de um lado tem todos os trechos iguais
 * (rota, dia e hora) aos de um e-mail do outro. Quem chama exige candidata única.
 */
function agenciaComCompanhia(u: Monte, v: Monte) {
  return trechosDaAgenciaBatem(u, v) && !ficariaComTrechoRepetido(u, v);
}

/**
 * Olhando a passagem inteira: se, juntas, ficariam com dois trechos da mesma rota (a ida
 * da agência num dia e a da companhia em outro), não são a mesma passagem como está.
 */
function ficariaComTrechoRepetido(u: Monte, v: Monte) {
  const todos = [...u.membros, ...v.membros].sort(antes);
  return temTrechoRepetido(juntar(todos, new Set()).draft, todos);
}

/** Pedido de agência de um lado, código de companhia do outro, e os trechos de um e-mail batem. */
function trechosDaAgenciaBatem(u: Monte, v: Monte) {
  const [tu, tv] = [tipos(u), tipos(v)];
  const umDeCada = tu.size === 1 && tv.size === 1 && !emComum(tu, tv) && podemSerAMesma(u, v);
  if (!umDeCada) return false;
  return u.membros.some((a) =>
    v.membros.some((b) => {
      if (a.draft.status === "cancelled" || b.draft.status === "cancelled") return false;
      const [velho, novo, monteDoVelho] = antes(a, b) < 0 ? [a, b, u] : [b, a, v];
      // Nada entra numa passagem que já estava cancelada quando o e-mail chegou.
      if (velho !== novo && comoEstava(monteDoVelho, novo).status === "cancelled") return false;
      const [va, vb] = [conjunto(a.draft, voo), conjunto(b.draft, voo)];
      return dentro(va, vb) || dentro(vb, va);
    }),
  );
}

/**
 * Um e-mail SEM código pode entrar no monte? Compara com a passagem como ela estava
 * quando o e-mail chegou: assim ele não devolve um trecho que já foi remarcado ou
 * cancelado. Devolve o elo, ou null.
 */
function semCodigoEntra(e: Email, v: Monte): Elo | null {
  const sozinho: Monte = { membros: [e], elos: new Set() };
  if (!podemSerAMesma(sozinho, v)) return null;
  const era = comoEstava(v, e);
  if (era.status === "cancelled") return null;
  const [re, rv] = [conjunto(e.draft, rotaEDia), conjunto(era, rotaEDia)];
  // Cancelamento sem código: acha a passagem pelos trechos que cita (rota e dia).
  if (e.draft.status === "cancelled") return dentro(re, rv) ? "sem-codigo" : null;
  const [ve, vv] = [conjunto(e.draft, voo), conjunto(era, voo)];
  // O e-mail pode citar mais trechos que a passagem (itinerário completo depois de um
  // lembrete), mas não quando ela já teve trecho cancelado: o trecho não volta.
  const jaCancelou = v.membros.some((x) => x.draft.status === "cancelled");
  if (dentro(ve, vv) || (!jaCancelou && dentro(vv, ve))) return "sem-codigo";
  // Mesmos trechos em outro horário: junta, com aviso.
  return iguais(re, rv) ? "rota-e-dia" : null;
}

/**
 * Tabela 115, linha 9: remarcação SEM código para outro dia. O e-mail tem pelo menos um
 * trecho igual ao da passagem (rota, dia e hora) e cada um dos outros trechos dele tem
 * uma rota que aparece uma vez só nos dois lados. Quem chama exige candidata única; a
 * linha vem desmarcada, com a pergunta "Isto substitui a passagem de …?".
 */
function substituiPorRota(e: Email, v: Monte) {
  const sozinho: Monte = { membros: [e], elos: new Set() };
  if (e.draft.status === "cancelled" || !podemSerAMesma(sozinho, v)) return false;
  // Uma remarcação vem DEPOIS da passagem que ela muda.
  if (!v.membros.some((x) => antes(x, e) < 0)) return false;
  const era = comoEstava(v, e);
  if (era.status === "cancelled" || !emComum(conjunto(e.draft, voo), conjunto(era, voo)))
    return false;
  const outros = e.draft.legs.filter((l) => !conjunto(era, voo).has(voo(l)));
  const umaVez = (legs: LegDraft[], r: string) => legs.filter((l) => rota(l) === r).length === 1;
  return (
    outros.length > 0 &&
    outros.every((l) => umaVez(e.draft.legs, rota(l)) && umaVez(era.legs, rota(l)))
  );
}

function unir(montes: Monte[], a: Monte, b: Monte, elo: Elo) {
  if (elo === "substitui")
    a.porRota = new Set([...(a.porRota ?? []), ...b.membros.map((x) => x.id)]);
  a.membros = [...a.membros, ...b.membros].sort(antes);
  a.elos = new Set([...a.elos, ...b.elos, elo]);
  montes.splice(montes.indexOf(b), 1);
}

/** Dois e-mails, um de cada monte, têm um trecho igual em rota, dia e hora. */
const mesmoVooEmAlgumEmail = (u: Monte, v: Monte) =>
  u.membros.some((a) =>
    v.membros.some((b) => emComum(conjunto(a.draft, voo), conjunto(b.draft, voo))),
  );
const todosOsTrechosIguais = (u: Monte, v: Monte) =>
  u.membros.some((a) =>
    v.membros.some(
      (b) =>
        a.draft.status !== "cancelled" &&
        b.draft.status !== "cancelled" &&
        iguais(conjunto(a.draft, voo), conjunto(b.draft, voo)),
    ),
  );

/**
 * Linhas que não foram juntadas, mas parecem a mesma passagem de outra: vêm desmarcadas,
 * com aviso, para o dono decidir. Nada se junta nem se duplica sem ele escolher.
 */
function avisosDosSeparados(montes: Monte[]): Map<Monte, string> {
  const avisos = new Map<Monte, string>();
  const ativo = (m: Monte) => resumo(m).status !== "cancelled";
  for (const u of montes) {
    // Decisão do dono de 04/12: agência COM valor + companhia COM valor, mesmos voos.
    // A da companhia vem desmarcada; se ela depois foi cancelada ou remarcada, a da
    // agência também.
    const ehAgenciaSemCompanhia = (m: Monte) =>
      tipos(m).has("pedido") && !tipos(m).has("companhia");
    if (comValor(u) && ehAgenciaSemCompanhia(u))
      for (const v of montes) {
        const repetida =
          v !== u &&
          comValor(v) &&
          tipos(v).has("companhia") &&
          !tipos(v).has("pedido") &&
          emComum(cias(u), cias(v)) &&
          !nomesNaoBatem(u, v) &&
          todosOsTrechosIguais(u, v);
        if (!repetida) continue;
        avisos.set(v, AVISO_PARECE_A_DA_AGENCIA);
        const mudou = !ativo(v) || !iguais(conjunto(resumo(u), voo), conjunto(resumo(v), voo));
        if (mudou) avisos.set(u, AVISO_COMPANHIA_MUDOU);
      }
    // Linha SEM valor (lembrete, confirmação) que tem o mesmo voo de outra linha ativa,
    // ou a mesma rota e dia de um pedido de agência.
    if (comValor(u) || !ativo(u)) continue;
    const parecidas = montes.filter((v) => {
      if (v === u || !ativo(v) || nomesNaoBatem(u, v) || !emComum(cias(u), cias(v))) return false;
      const agenciaECompanhia =
        tipos(u).size === 1 && tipos(v).size === 1 && !emComum(tipos(u), tipos(v));
      const mesmaRotaEDia = rascunhos(u).some((a) =>
        rascunhos(v).some((b) => emComum(conjunto(a, rotaEDia), conjunto(b, rotaEDia))),
      );
      return mesmoVooEmAlgumEmail(u, v) || (agenciaECompanhia && mesmaRotaEDia);
    });
    if (parecidas.length === 1) avisos.set(u, avisoPareceADoCodigo(codigoDe(parecidas[0])));
    if (parecidas.length > 1) avisos.set(u, AVISO_PARECE_MAIS_DE_UMA);
  }
  // A agência e a companhia batem num e-mail, mas a passagem juntada ficaria com dois
  // trechos da mesma rota: a companhia mudou a viagem (ou são viagens diferentes). A
  // linha da agência não entra marcada com a data velha: vem desmarcada, com aviso.
  for (const u of montes)
    for (const v of montes) {
      const agencia = tipos(u).has("pedido") && ativo(u);
      if (u !== v && agencia && trechosDaAgenciaBatem(u, v) && ficariaComTrechoRepetido(u, v))
        avisos.set(u, AVISO_COMPANHIA_MUDOU);
    }
  // O avesso do plano B: um cancelamento que não foi juntado (códigos diferentes, empate)
  // não pode deixar a passagem parecida entrar ativa, marcada e sem aviso. Vale para
  // cancelamento total ou de um trecho, e também para linha com valor.
  for (const c of montes) {
    const cancelamentos = c.membros.filter((x) => x.draft.status === "cancelled");
    const ultimo = cancelamentos[cancelamentos.length - 1];
    if (!ultimo) continue;
    const citados = (chave: (l: LegDraft) => string) =>
      new Set(cancelamentos.flatMap((x) => x.draft.legs.map(chave)));
    for (const u of montes) {
      if (u === c || !ativo(u) || avisos.get(u) === AVISO_COMPANHIA_MUDOU) continue;
      // O cancelamento de um código de companhia nunca é de outra reserva com outro
      // código de companhia (cancelei e comprei de novo; duas pessoas no mesmo voo).
      if (tipos(u).has("companhia") && tipos(c).has("companhia")) continue;
      // Compra feita depois do cancelamento fica de fora. Só vale para linha com valor
      // ou com código: e-mail sem código e sem valor não é uma compra nova.
      const ehCompraOuTemCodigo = comValor(u) || tipos(u).size > 0;
      if (ehCompraOuTemCodigo && !u.membros.some((x) => antes(x, ultimo) < 0)) continue;
      if (!emComum(cias(u), cias(c)) || nomesNaoBatem(u, c)) continue;
      const tem = (chave: (l: LegDraft) => string) =>
        rascunhos(u).some((d) => emComum(conjunto(d, chave), citados(chave)));
      const pedidoECompanhia =
        tipos(u).size === 1 && tipos(c).size === 1 && !emComum(tipos(u), tipos(c));
      if (tem(voo) || ((pedidoECompanhia || !tipos(c).size) && tem(rotaEDia)))
        avisos.set(u, avisoHaCancelamento(codigoDe(c)));
    }
  }
  return avisos;
}

/**
 * Separa os e-mails em grupos, um por passagem, e junta os que têm mais de um e-mail.
 *
 * 1. E-mails com o mesmo código formam um monte.
 * 2. Códigos diferentes (plano B do dono, 04/12): só o pedido da agência e o código da
 *    companhia se juntam sozinhos, e só quando cada um tem UMA única candidata com todos
 *    os trechos batendo. Em empate, nenhum se junta.
 * 3. E-mail sem código entra numa passagem só se houver candidata única, comparando com
 *    a passagem como ela estava quando ele chegou.
 * 4. O que sobrou separado mas parece a mesma passagem vem desmarcado, com aviso.
 * O resultado não depende da ordem em que os e-mails chegam à função.
 */
export function agrupar(emails: Email[]): Grupo[] {
  const ordem = [...emails].sort(antes);
  const montes: Monte[] = [];
  const porCodigo = new Map<string, Monte[]>();
  for (const e of ordem) {
    const codigo = maiusculas(e.draft.locator);
    const doCodigo = (codigo && porCodigo.get(codigo)) || [];
    // Duas passagens cadastradas com o mesmo código continuam duas (elas vêm primeiro).
    // O e-mail vai para a única que tem um trecho dele (rota e dia); se nenhuma ou mais
    // de uma tem, o app não escolhe: o e-mail fica à parte.
    const batem =
      doCodigo.length > 1
        ? doCodigo.filter((m) =>
            emComum(conjunto(e.draft, rotaEDia), conjunto(resumo(m), rotaEDia)),
          )
        : doCodigo;
    const monte = !e.cadastrada && batem.length === 1 ? batem[0] : undefined;
    if (monte) {
      monte.membros.push(e);
      monte.elos.add("codigo");
      continue;
    }
    const novo = { membros: [e], elos: new Set<Elo>() };
    montes.push(novo);
    if (codigo) porCodigo.set(codigo, [...doCodigo, novo]);
  }

  // Agência × companhia: só pares em que cada lado tem uma única candidata.
  const candidatas = (m: Monte) => montes.filter((v) => v !== m && agenciaComCompanhia(m, v));
  const pares = montes.flatMap((u) => {
    const [unica, ...outras] = candidatas(u);
    const mutua = unica && !outras.length && candidatas(unica).length === 1;
    return mutua && montes.indexOf(u) < montes.indexOf(unica) ? [[u, unica] as const] : [];
  });
  for (const [u, v] of pares) unir(montes, u, v, "voo");

  // E-mails sem código, do mais velho ao mais novo.
  for (const e of ordem.filter((x) => !x.draft.locator.trim() && !x.cadastrada)) {
    const proprio = montes.find((m) => m.membros.includes(e));
    if (!proprio || proprio.membros.length > 1) continue;
    // Um e-mail nunca puxa outro e-mail sem código MAIS NOVO: o mais novo, na vez dele,
    // enxerga o mais velho e é comparado com a passagem como ela estava. Um e-mail sem
    // código mais velho e sem valor é candidata fraca: só vale se não houver outra
    // (assim dois lembretes sem código viram uma linha, sem atrapalhar a compra).
    const solto = (v: Monte) => v.membros.length === 1 && !v.membros[0].draft.locator.trim();
    const todas = montes.flatMap((v) => {
      if (v === proprio || (solto(v) && antes(e, v.membros[0]) < 0)) return [];
      // A remarcação para outro dia (linha 9) só vale contra passagem JÁ cadastrada.
      const substitui = temCadastrada(v) && substituiPorRota(e, v);
      const elo: Elo | null = semCodigoEntra(e, v) ?? (substitui ? "substitui" : null);
      const fraca = solto(v) && !temValor(v.membros[0].draft);
      // Sem código e sem valor dos dois lados só se juntam pelo MESMO voo: em horários
      // diferentes podem ser dois voos de verdade.
      return elo && !(fraca && elo === "rota-e-dia") ? [{ v, elo, fraca }] : [];
    });
    const fortes = todas.filter((d) => !d.fraca);
    const destinos = fortes.length ? fortes : todas;
    if (destinos.length === 1) unir(montes, destinos[0].v, proprio, destinos[0].elo);
  }

  const avisos = avisosDosSeparados(montes);
  return montes.map((m) => ({
    membros: m.membros,
    junta: m.membros.length > 1 ? juntar(m.membros, m.elos, m.porRota) : null,
    ...(avisos.has(m) ? { aviso: avisos.get(m), desmarcada: true as const } : {}),
  }));
}
