import {
  draftFromRows,
  type BookingDraft,
  type BookingRow,
  type FlightRow,
  type LegDraft,
} from "@/lib/trips/draft";
import {
  agrupar,
  ehAvisoDeCancelamento,
  juntarMudanca,
  type Email,
  type Grupo,
  type Junta,
} from "./juntar";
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
const rotaEDia = (l: LegDraft) => `${rotaDe(l)} ${l.departure_local.slice(0, 10)}`;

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
 * Os e-mails podem ser de outra compra: a confirmação dela, com outro valor ou outro horário,
 * ou uma mudança cujo horário original nunca foi o da passagem. `proprios` são os e-mails que
 * já estavam ligados à passagem: os horários deles também valem.
 */
function podeSerDeOutraCompra(
  app: BookingDraft,
  proprios: Email[],
  reais: Email[],
  ehMudanca: (id: string) => boolean,
): boolean {
  const conhecidos = new Map(app.legs.map((l) => [rotaEDia(l), new Set([hora(l)])]));
  const valor = (d: BookingDraft) => `${d.amount.trim()}|${d.miles.trim()}`;
  const outroValor = (d: BookingDraft) =>
    valor(d) !== "|" && valor(app) !== "|" && valor(d) !== valor(app);
  return [...proprios, ...reais].sort(maisVelhoAntes).some((e) => {
    const horas = e.draft.legs.map((l) => ({ dia: conhecidos.get(rotaEDia(l)), l }));
    const estranha =
      reais.includes(e) &&
      horas.some(({ dia, l }) => {
        if (!dia) return false;
        const citados = e.draft.legs.filter((x) => rotaEDia(x) === rotaEDia(l)).map(hora);
        // Mudança que só traz o horário novo não diz qual era o velho.
        if (ehMudanca(e.id) && citados.length < 2) return false;
        return !citados.some((h) => dia.has(h));
      });
    if (estranha || (reais.includes(e) && !ehMudanca(e.id) && outroValor(e.draft))) return true;
    for (const { dia, l } of horas) dia?.add(hora(l));
    return false;
  });
}

const maisVelhoAntes = (a: Email, b: Email) =>
  a.receivedAt.localeCompare(b.receivedAt) || a.id.localeCompare(b.id);

/** Passagem ativa e sem código no app, da mesma companhia e pessoa, comprada antes dos e-mails. */
function podeSerDela({ draft }: Email, reais: Email[]): boolean {
  const novo = reais[reais.length - 1];
  const igual = (a: string, b: string) => a.trim().toUpperCase() === b.trim().toUpperCase();
  if (draft.status !== "active" || draft.locator.trim()) return false;
  if (!igual(draft.airline, novo.draft.airline)) return false;
  if (reais.some((e) => saoOutrasPessoas(e.draft, draft))) return false;
  // Mudança de antes da compra é de outra passagem.
  return !reais.some((e) => e.receivedAt.slice(0, 10) < draft.purchased_on);
}

/** Tem um trecho da mesma rota, até 3 dias perto, em outro horário: pode ser a mesma viagem. */
function temVooPerto(app: BookingDraft, reais: Email[]): boolean {
  const novo = reais[reais.length - 1].draft;
  const dia = (l: LegDraft) => Date.parse(l.departure_local.slice(0, 10));
  return (
    novo.status !== "cancelled" &&
    novo.legs.some((n) =>
      app.legs.some(
        (l) =>
          rotaDe(l) === rotaDe(n) &&
          hora(l) !== hora(n) &&
          Math.abs(dia(l) - dia(n)) <= 3 * 86_400_000,
      ),
    )
  );
}

/** A passagem do app, sem código, que estes e-mails de mudança dizem que mudou de horário. */
function mudancaDaSemCodigo(cadastrada: Email, proprios: Email[], reais: Email[]): Junta | null {
  const { draft } = cadastrada;
  if (!podeSerDela(cadastrada, reais)) return null;
  const junta = juntarMudanca(cadastrada, [...proprios, ...reais].sort(maisVelhoAntes));
  if (junta.draft.status !== "active" || junta.parcial || junta.reativada) return null;
  // Mesma rota e mesmo dia, em outro horário. Trecho a mais ou a menos já é outra viagem.
  const m = mudancaDe(draft, junta.draft);
  return m.muda.length && !m.entra.length && !m.sai.length ? junta : null;
}

interface Ligada {
  cadastrada: Email;
  junta: Junta;
  /** Todos os e-mails da linha, do mais velho ao mais novo. */
  reais: Email[];
}

/**
 * Regra 1 da quinta entrega: a companhia manda a mudança com o código, e a passagem está sem
 * código no app (compra em agência). Liga as duas quando só há uma candidata de cada lado;
 * na dúvida, o app não escolhe: a linha vem desmarcada, com aviso. A ligada também vem
 * desmarcada: é uma pergunta.
 */
function mudancasSemCodigo(
  grupos: Grupo[],
  cadastradas: Email[],
  classe: Map<string, unknown>,
  alteradaEm: Map<string, string> | undefined,
) {
  const ligadas = new Map<Grupo, Ligada>();
  const semSaber = new Set<Grupo>();
  /** Grupos cujos e-mails entraram na linha de outro. */
  const absorvidos = new Set<Grupo>();
  const donas = new Set<Email>();
  const ehMudanca = (id: string) => classe.get(id) === "change";
  // A passagem que já tem outra mudança por conferir recebe as duas numa linha só: gravadas
  // uma depois da outra, a segunda desfaria a primeira.
  const comMudanca = new Map(
    grupos.flatMap((g) => {
      const c = g.membros.find((m) => m.cadastrada);
      const reais = g.membros.filter((m) => !m.cadastrada);
      const mexe = c && g.junta && contraACadastrada(c, g.junta, reais).kind !== "duplicate";
      return mexe ? [[c, { grupo: g, reais }] as const] : [];
    }),
  );
  const doMaisNovo = [...grupos].sort((a, b) =>
    (b.membros.at(-1)?.receivedAt ?? "").localeCompare(a.membros.at(-1)?.receivedAt ?? ""),
  );
  for (const g of doMaisNovo) {
    if (g.membros.some((m) => m.cadastrada)) continue;
    if (!g.membros.some((m) => m.draft.locator.trim() && ehMudanca(m.id))) continue;
    const opcoes = cadastradas.flatMap((cadastrada) => {
      if (!mudancaDaSemCodigo(cadastrada, [], g.membros)) return [];
      const dela = comMudanca.get(cadastrada);
      const mexidaEm = Date.parse(alteradaEm?.get(cadastrada.cadastrada ?? "") ?? "");
      // Confirmação de antes de a pessoa corrigir o horário no app não muda mais nada. Mas o
      // cancelamento e o trecho que o app não tem não podem sumir dentro desta linha.
      const velha = (e: Email) => !ehMudanca(e.id) && Date.parse(e.receivedAt) < mexidaEm;
      const valem = (dela?.reais ?? []).filter((e) => !velha(e));
      const sumiria = (dela?.reais ?? []).some(
        (e) =>
          velha(e) &&
          (e.draft.status === "cancelled" ||
            classe.get(e.id) === "cancellation" ||
            e.draft.legs.some(
              (l) => !cadastrada.draft.legs.some((c) => rotaEDia(c) === rotaEDia(l)),
            )),
      );
      const junta = mudancaDaSemCodigo(cadastrada, valem, g.membros);
      const certa =
        junta && !sumiria && !podeSerDeOutraCompra(cadastrada.draft, valem, g.membros, ehMudanca)
          ? junta
          : null;
      return [{ cadastrada, dela, certa }];
    });
    if (!opcoes.length) {
      // Outro dia, ou trechos a mais: não liga, mas também não entra marcada como nova.
      if (cadastradas.some((c) => podeSerDela(c, g.membros) && temVooPerto(c.draft, g.membros)))
        semSaber.add(g);
      continue;
    }
    const [{ cadastrada, dela, certa }] = opcoes;
    // Dois códigos para uma passagem só: vale o e-mail mais novo.
    if (opcoes.length > 1 || !certa || donas.has(cadastrada)) {
      semSaber.add(g);
      continue;
    }
    donas.add(cadastrada);
    if (dela) absorvidos.add(dela.grupo);
    const reais = [...(dela?.reais ?? []), ...g.membros].sort(maisVelhoAntes);
    ligadas.set(g, { cadastrada, junta: certa, reais });
  }
  return { ligadas, semSaber, absorvidos };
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
  const { ligadas, semSaber, absorvidos } = mudancasSemCodigo(
    grupos,
    cadastradas,
    classe,
    input.alteradaEm,
  );
  for (const g of grupos) {
    if (absorvidos.has(g)) continue;
    const ligada = ligadas.get(g);
    const reais = ligada?.reais ?? g.membros.filter((m) => !m.cadastrada);
    const c = reais[reais.length - 1];
    if (!c) continue;
    // O e-mail mais novo representa o grupo; os outros entram junto com ele.
    for (const m of reais.slice(0, -1))
      out.set(m.id, { id: m.id, kind: "duplicate", bookingId: null, coveredBy: c.id });
    const cadastrada = ligada?.cadastrada ?? g.membros.find((m) => m.cadastrada);
    const juntada = ligada?.junta ?? g.junta;
    // Na lista de e-mails da passagem juntada só entram e-mails de verdade.
    const junta = juntada && { ...juntada, de: reais.map((m) => m.id) };
    let decisao =
      cadastrada && junta
        ? contraACadastrada(cadastrada, junta, reais)
        : passagemNova({ ...g, junta: junta ?? null }, junta?.draft ?? c.draft);
    if (semSaber.has(g)) {
      // Soma ao que a linha já dizia: um cancelamento de trecho não pode ficar calado.
      const jaDizia = decisao.aviso ?? junta?.aviso ?? undefined;
      const cancela = junta?.parcial || junta?.reativada || ehAvisoDeCancelamento(jaDizia);
      const avisos = [cancela ? jaDizia : null, AVISO_MUDANCA_DE_QUAL];
      decisao = { ...decisao, desmarcada: true, aviso: avisos.filter(Boolean).join(" ") };
    }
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
