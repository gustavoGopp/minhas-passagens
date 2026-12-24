import {
  draftFromRows,
  type BookingDraft,
  type BookingRow,
  type FlightRow,
  type LegDraft,
} from "@/lib/trips/draft";
import { agrupar, juntarMudanca, type Email, type Grupo, type Junta } from "./juntar";
import { saoOutrasPessoas } from "./pessoas";

/**
 * Deduplicação da importação (pura): diz, para cada e-mail lido, se é passagem nova, já
 * cadastrada, remarcação ou cancelamento.
 *
 * Os e-mails da mesma passagem são juntados antes (juntar.ts). A passagem JÁ cadastrada
 * entra nessa conta como o item mais antigo (issue 115; tabela aprovada pelo dono em
 * 03/12, em dedupe-cadastrada.test.ts): um e-mail só mexe nos trechos que cita; nunca
 * apaga nem cancela trecho que não cita; o que remove ou cancela vem desmarcado.
 */

export type CandidateKind = "new" | "update" | "duplicate" | "cancel";

export interface Candidate {
  id: string;
  receivedAt: string;
  draft: BookingDraft;
  /** O que o assunto diz que o e-mail é (mail_messages.class). */
  classe?: string | null;
}

export interface CandidateDecision {
  id: string;
  kind: CandidateKind;
  /** Passagem existente a atualizar ou cancelar. */
  bookingId: string | null;
  /** Para duplicadas: o que já cobre esta (passagem existente ou outro candidato). */
  coveredBy: string | null;
  /** Vários e-mails da mesma passagem: a passagem juntada, que é a que se importa. */
  junta?: Junta;
  /** Vem desmarcada na tela, para o dono decidir. */
  desmarcada?: true;
  /** Por que conferir a linha (parece outra passagem, cancelamento de um trecho…). */
  aviso?: string;
  /** Remarcação sem código para outro dia: o dono confirma se substitui. */
  pergunta?: string;
  /** O que muda na passagem cadastrada: o "antes e depois" que a tela mostra. */
  mudanca?: Mudanca;
}

/** Horários locais do aeroporto, como "2026-12-14T07:00". */
export interface Mudanca {
  muda: { id: string; rota: string; antes: string; depois: string }[];
  entra: { rota: string; depois: string }[];
  sai: { id: string; rota: string; antes: string }[];
}

/**
 * Ano suspeito: voo antes do e-mail (mais de 1 dia) ou mais de 330 dias depois.
 * A extração pode errar o ano quando o e-mail não o traz; a tela pede para conferir.
 */
export function yearWarning(d: BookingDraft, receivedAt: string): string | null {
  const received = receivedAt.slice(0, 10);
  if (!received) return null;
  for (const l of d.legs) {
    const day = l.departure_local.slice(0, 10);
    const diff = (Date.parse(day) - Date.parse(received)) / 86_400_000;
    if (diff < -1)
      return `O voo (${day.split("-").reverse().join("/")}) é anterior ao e-mail: confira o ano.`;
    if (diff > 330)
      return `O voo (${day.split("-").reverse().join("/")}) está a quase um ano do e-mail: confira o ano.`;
  }
  return null;
}

const rotaDe = (l: LegDraft) =>
  `${l.origin.trim().toUpperCase()} → ${l.destination.trim().toUpperCase()}`;
const hora = (l: LegDraft) => l.departure_local.slice(0, 16);

/** O que a passagem juntada muda na cadastrada. Os trechos cadastrados guardam o id. */
function mudancaDe(cadastrada: BookingDraft, juntada: BookingDraft): Mudanca {
  const ficam = new Map(juntada.legs.flatMap((l) => (l.id ? [[l.id, l] as const] : [])));
  return {
    muda: cadastrada.legs.flatMap((l) => {
      const depois = l.id ? ficam.get(l.id) : undefined;
      return l.id && depois && hora(depois) !== hora(l)
        ? [{ id: l.id, rota: rotaDe(depois), antes: hora(l), depois: hora(depois) }]
        : [];
    }),
    entra: juntada.legs.filter((l) => !l.id).map((l) => ({ rota: rotaDe(l), depois: hora(l) })),
    sai: cadastrada.legs.flatMap((l) =>
      l.id && !ficam.has(l.id) ? [{ id: l.id, rota: rotaDe(l), antes: hora(l) }] : [],
    ),
  };
}

type Decisao = Omit<CandidateDecision, "id">;

export const AVISO_CANCELA_OUTRO_TRECHO =
  "O cancelamento tem o código desta passagem, mas cita outro trecho: confira antes de cancelar.";
export const AVISO_MUDANCA_DE_QUAL =
  "Parece a mudança de um voo que está sem código no app, mas não dá para saber de qual passagem: confira antes de importar.";
export const AVISO_EMAIL_ANTIGO =
  "E-mail mais antigo que a última mudança desta passagem: confira antes de aplicar.";
const avisoMaisDeUmaComOCodigo = (codigo: string) =>
  `Há mais de uma passagem cadastrada com o código ${codigo}: confira antes de importar.`;
const avisoPareceACadastrada = (codigo: string) =>
  codigo
    ? `Parece a passagem já cadastrada com o código ${codigo}: confira antes de importar.`
    : "Parece uma passagem já cadastrada sem código: confira antes de importar.";

/**
 * Linha nova que parece uma passagem JÁ cadastrada e não foi juntada a ela: tem o código
 * de mais de uma cadastrada, ou tem exatamente os mesmos voos de uma cadastrada ativa da
 * mesma companhia. Não entra marcada: o dono decide.
 */
function pareceCadastrada(draft: BookingDraft, cadastradas: Email[]): string | null {
  const maiusculas = (t: string) => t.trim().toUpperCase();
  const codigo = maiusculas(draft.locator);
  if (codigo && cadastradas.some((c) => maiusculas(c.draft.locator) === codigo))
    return avisoMaisDeUmaComOCodigo(codigo);
  if (draft.status === "cancelled" || !draft.legs.length) return null;
  const voos = (d: BookingDraft) => new Set(d.legs.map((l) => `${rotaDe(l)} ${hora(l)}`));
  const meus = voos(draft);
  const igual = cadastradas.find((c) => {
    const dela = voos(c.draft);
    return (
      c.draft.status !== "cancelled" &&
      maiusculas(c.draft.airline) === maiusculas(draft.airline) &&
      dela.size === meus.size &&
      [...meus].every((v) => dela.has(v))
    );
  });
  return igual ? avisoPareceACadastrada(maiusculas(igual.draft.locator)) : null;
}
const semMudanca = (m: Mudanca) => !m.muda.length && !m.entra.length && !m.sai.length;

/** A linha do grupo que tem uma passagem cadastrada dentro. */
function contraACadastrada(cadastrada: Email, junta: Junta, reais: Email[]): Decisao {
  const id = cadastrada.cadastrada ?? "";
  const base = { bookingId: id, coveredBy: null, junta };
  const jaCadastrada: Decisao = { kind: "duplicate", bookingId: null, coveredBy: id };
  const codigo = cadastrada.draft.locator.trim().toUpperCase();
  if (junta.draft.status === "cancelled") {
    if (cadastrada.draft.status === "cancelled") return jaCadastrada;
    // Decisão do dono de 04/12: com o MESMO código, citando todos os trechos, o
    // cancelamento vem marcado, como sempre foi. Sem código ou por outro caminho, não.
    const peloCodigo = reais
      .filter((e) => e.draft.status === "cancelled")
      .every((e) => codigo && e.draft.locator.trim().toUpperCase() === codigo);
    return { ...base, kind: "cancel", coveredBy: id, ...(peloCodigo ? {} : { desmarcada: true }) };
  }
  const mudanca = mudancaDe(cadastrada.draft, junta.draft);
  // Cancelamento que entrou no grupo mas não bate com nenhum trecho cadastrado (aeroporto
  // lido diferente, trecho que a passagem não tem): não some como "Já cadastrada".
  if (cadastrada.draft.status !== "cancelled" && junta.parcial && semMudanca(mudanca))
    return {
      ...base,
      kind: "cancel",
      coveredBy: id,
      desmarcada: true,
      aviso: AVISO_CANCELA_OUTRO_TRECHO,
    };
  // A passagem cadastrada está cancelada e um e-mail mais novo a cita de novo: não é
  // reativada sozinha (linha aprovada pelo dono em 04/12).
  if (cadastrada.draft.status === "cancelled")
    return { ...base, kind: "update", mudanca, desmarcada: true, aviso: junta.aviso ?? undefined };
  // Nada muda; mas se houve um cancelamento antes do e-mail mais novo, o dono fica sabendo.
  if (semMudanca(mudanca))
    return junta.reativada && junta.aviso
      ? { ...jaCadastrada, desmarcada: true, aviso: junta.aviso }
      : jaCadastrada;
  // Marcada só a mudança que vem com o MESMO código da passagem (linhas 3 e 4 da tabela).
  const peloCodigo = reais.every((e) => codigo && e.draft.locator.trim().toUpperCase() === codigo);
  const duvida =
    !peloCodigo || mudanca.sai.length > 0 || junta.parcial || junta.pergunta || junta.reativada;
  return {
    ...base,
    kind: "update",
    mudanca,
    ...(duvida ? { desmarcada: true } : {}),
    ...(junta.aviso ? { aviso: junta.aviso } : {}),
    ...(junta.pergunta ? { pergunta: junta.pergunta } : {}),
  };
}

/**
 * Os e-mails mostram que o código é de outra compra: a confirmação dela, com valor ou com
 * outro horário, ou uma mudança que cita um horário original diferente do que está no app.
 */
function ehDeOutraCompra(app: BookingDraft, reais: Email[], ehMudanca: (id: string) => boolean) {
  const doDia = (l: LegDraft) => `${rotaDe(l)} ${l.departure_local.slice(0, 10)}`;
  const noApp = new Map(app.legs.map((l) => [doDia(l), hora(l)]));
  const horarios = (e: Email, l: LegDraft) =>
    e.draft.legs.filter((x) => doDia(x) === doDia(l)).map(hora);
  const primeiraMudanca = reais.findIndex((e) => ehMudanca(e.id));
  return reais.some((e, i) => {
    const mudanca = ehMudanca(e.id);
    if (!mudanca && (e.draft.amount.trim() || e.draft.miles.trim())) return true;
    return e.draft.legs.some((l) => {
      const original = noApp.get(doDia(l));
      if (!original) return false;
      const citados = horarios(e, l);
      const trazOriginal = mudanca ? citados.length > 1 : i < primeiraMudanca;
      return trazOriginal && !citados.includes(original);
    });
  });
}

/** A passagem do app, sem código, que estes e-mails de mudança dizem que mudou de horário. */
function mudancaDaSemCodigo(
  cadastrada: Email,
  reais: Email[],
  ehMudanca: (id: string) => boolean,
): Junta | null {
  const { draft } = cadastrada;
  const novo = reais[reais.length - 1];
  const igual = (a: string, b: string) => a.trim().toUpperCase() === b.trim().toUpperCase();
  if (draft.status !== "active" || draft.locator.trim()) return null;
  if (!igual(draft.airline, novo.draft.airline)) return null;
  if (reais.some((e) => saoOutrasPessoas(e.draft, draft))) return null;
  // Mudança de antes da compra é de outra passagem.
  if (reais.some((e) => e.receivedAt.slice(0, 10) < draft.purchased_on)) return null;
  if (ehDeOutraCompra(draft, reais, ehMudanca)) return null;
  const junta = juntarMudanca(cadastrada, reais);
  if (junta.draft.status !== "active" || junta.parcial || junta.reativada) return null;
  // Mesma rota e mesmo dia, em outro horário. Trecho a mais ou a menos já é outra viagem.
  const m = mudancaDe(draft, junta.draft);
  return m.muda.length && !m.entra.length && !m.sai.length ? junta : null;
}

/**
 * Regra 1 da quinta entrega: a companhia manda a mudança com o código, e a passagem está sem
 * código no app (compra em agência). Liga as duas quando só há uma candidata de cada lado;
 * se há mais de uma, o app não escolhe. Vem sempre desmarcada: é uma pergunta.
 */
function mudancasSemCodigo(grupos: Grupo[], cadastradas: Email[], classe: Map<string, unknown>) {
  const ligadas = new Map<Grupo, { cadastrada: Email; junta: Junta }>();
  const semSaber = new Set<Grupo>();
  const ehMudanca = (id: string) => classe.get(id) === "change";
  // Uma passagem recebe uma mudança por vez: gravar duas de uma vez desfaria a primeira.
  const donas = new Set(
    grupos.flatMap((g) => {
      const c = g.membros.find((m) => m.cadastrada);
      const reais = g.membros.filter((m) => !m.cadastrada);
      return c && g.junta && contraACadastrada(c, g.junta, reais).kind !== "duplicate" ? [c] : [];
    }),
  );
  const doMaisNovo = [...grupos].sort((a, b) =>
    (b.membros.at(-1)?.receivedAt ?? "").localeCompare(a.membros.at(-1)?.receivedAt ?? ""),
  );
  for (const g of doMaisNovo) {
    if (g.membros.some((m) => m.cadastrada)) continue;
    if (!g.membros.some((m) => m.draft.locator.trim() && ehMudanca(m.id))) continue;
    const opcoes = cadastradas.flatMap((cadastrada) => {
      const junta = mudancaDaSemCodigo(cadastrada, g.membros, ehMudanca);
      return junta ? [{ cadastrada, junta }] : [];
    });
    if (!opcoes.length) continue;
    // Dois códigos para uma passagem só: vale o e-mail mais novo.
    if (opcoes.length > 1 || donas.has(opcoes[0].cadastrada)) {
      semSaber.add(g);
      continue;
    }
    donas.add(opcoes[0].cadastrada);
    ligadas.set(g, opcoes[0]);
  }
  return { ligadas, semSaber };
}

/** A linha de um grupo sem passagem cadastrada: é passagem nova. */
function passagemNova(g: Grupo, draft: BookingDraft): Decisao {
  // Vem desmarcada: a que já chega cancelada, com trecho cancelado, com pergunta, com
  // cancelamento anterior, ou a que parece a mesma de outra linha. O dono decide.
  const duvida =
    draft.status === "cancelled" ||
    g.junta?.parcial ||
    g.junta?.pergunta ||
    g.junta?.reativada ||
    g.desmarcada;
  const aviso = g.aviso ?? (g.junta?.reativada ? g.junta.aviso : null);
  return {
    kind: "new",
    bookingId: null,
    coveredBy: null,
    ...(g.junta ? { junta: g.junta } : {}),
    ...(duvida ? { desmarcada: true } : {}),
    ...(aviso ? { aviso } : {}),
    ...(g.junta?.pergunta ? { pergunta: g.junta.pergunta } : {}),
  };
}

/** Só as cadastradas que podem ter a ver com algum e-mail: mesmo código ou mesma rota. */
function cadastradasQueImportam(
  candidates: Candidate[],
  bookings: BookingRow[],
  flightsBy: Map<string, FlightRow[]>,
): Email[] {
  const maiusculas = (t: string | null) => (t ?? "").trim().toUpperCase();
  const codigos = new Set(candidates.map((c) => maiusculas(c.draft.locator)).filter(Boolean));
  const rotas = new Set(candidates.flatMap((c) => c.draft.legs.map(rotaDe)));
  return bookings.flatMap((b) => {
    const draft = draftFromRows(b, flightsBy.get(b.id) ?? []);
    const importa =
      codigos.has(maiusculas(b.locator)) || draft.legs.some((l) => rotas.has(rotaDe(l)));
    // Data vazia não serve (o cancelamento guarda a data de quem cancelou): a cadastrada
    // é sempre o item mais antigo.
    return importa
      ? [{ id: `cadastrada:${b.id}`, receivedAt: "0000", cadastrada: b.id, draft }]
      : [];
  });
}

export function decideCandidates(input: {
  candidates: Candidate[];
  bookings: BookingRow[];
  flights: FlightRow[];
  /** Última mudança de cada passagem cadastrada (dela ou de um trecho dela), por id. */
  alteradaEm?: Map<string, string>;
}): CandidateDecision[] {
  const flightsBy = new Map<string, FlightRow[]>();
  for (const f of input.flights)
    flightsBy.set(f.booking_id, [...(flightsBy.get(f.booking_id) ?? []), f]);
  const cadastradas = cadastradasQueImportam(input.candidates, input.bookings, flightsBy);

  const out = new Map<string, CandidateDecision>();
  const grupos = agrupar([...cadastradas, ...input.candidates]);
  const classe = new Map(input.candidates.map((c) => [c.id, c.classe]));
  const { ligadas, semSaber } = mudancasSemCodigo(grupos, cadastradas, classe);
  for (const g of grupos) {
    const reais = g.membros.filter((m) => !m.cadastrada);
    const c = reais[reais.length - 1];
    if (!c) continue;
    // O e-mail mais novo representa o grupo; os outros entram junto com ele.
    for (const m of reais.slice(0, -1))
      out.set(m.id, { id: m.id, kind: "duplicate", bookingId: null, coveredBy: c.id });
    const ligada = ligadas.get(g);
    const cadastrada = ligada?.cadastrada ?? g.membros.find((m) => m.cadastrada);
    const juntada = ligada?.junta ?? g.junta;
    // Na lista de e-mails da passagem juntada só entram e-mails de verdade.
    const junta = juntada && { ...juntada, de: reais.map((m) => m.id) };
    let decisao =
      cadastrada && junta
        ? contraACadastrada(cadastrada, junta, reais)
        : passagemNova({ ...g, junta: junta ?? null }, junta?.draft ?? c.draft);
    if (semSaber.has(g)) decisao = { ...decisao, desmarcada: true, aviso: AVISO_MUDANCA_DE_QUAL };
    if (decisao.kind === "new" && !decisao.aviso) {
      const aviso = pareceCadastrada(junta?.draft ?? c.draft, cadastradas);
      if (aviso) decisao = { ...decisao, desmarcada: true, aviso };
    }
    // Linha aprovada pelo dono em 04/12: e-mail mais antigo que a última mudança da
    // passagem não a remarca nem a cancela sozinho, nem com o mesmo código.
    const mudadaEm = Date.parse(input.alteradaEm?.get(decisao.bookingId ?? "") ?? "");
    const mexe = decisao.kind === "update" || decisao.kind === "cancel";
    if (
      mexe &&
      !Number.isNaN(mudadaEm) &&
      reais.some((e) => !(Date.parse(e.receivedAt) >= mudadaEm))
    )
      decisao = {
        ...decisao,
        desmarcada: true,
        aviso: [decisao.aviso, AVISO_EMAIL_ANTIGO].filter(Boolean).join(" "),
      };
    out.set(c.id, { id: c.id, ...decisao });
  }
  return input.candidates.map((c) => out.get(c.id)!);
}
