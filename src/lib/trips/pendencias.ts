import { airportTimeZone, findAirport, listAirports } from "@/lib/airports";
import { DEFAULT_TZ, type FlightRow } from "./draft";
import type { CreditRow, TripAlert } from "./rules";
import { formatBRL, formatMoney } from "./summary";
import { utcToLocal } from "./time";

/**
 * Apresentação do Início (visual A3): transforma os avisos de `computeAlerts` nas
 * linhas curtas de "Precisa de você" e diz quando sai o próximo voo. Não muda nenhuma
 * regra: os avisos por e-mail e celular continuam lendo `computeAlerts` direto.
 */
export interface LinhaPendencia {
  key: string;
  /**
   * problema: algo errado; prazo: algo que vence; boa: notícia boa (preço no alvo);
   * completar: dado que falta, sempre por último para não esconder problema de viagem.
   */
  tipo: "problema" | "prazo" | "boa" | "completar";
  texto: string;
  /** Palavra da ação, à direita (no preço no alvo, o próprio preço). */
  acao: string;
  href: string;
  /** O pedido pronto do voo que mudou, embaixo da linha. */
  ajuda?: string;
  /** Segundo caminho, discreto: "Cheguei por outro meio" ou "Volto por outro meio". */
  outroMeio?: { qual: "trecho" | "volta"; flightId: string; rotulo: string };
}

/** Quantos avisos o Início mostra; o resto fica em /app/avisos (decisão do dono em 02/12). */
export const AVISOS_NO_INICIO = 3;

/** Os primeiros à vista e os outros atrás de "Ver os outros", na mesma tela. */
export const noInicio = (linhas: LinhaPendencia[]) => ({
  aVista: linhas.slice(0, AVISOS_NO_INICIO),
  outras: linhas.slice(AVISOS_NO_INICIO),
});

/** Nova passagem já com a rota ("Adicionar trecho"); sem destino seguro, só a origem. */
export const novaComRota = (de: string, para: string | null) =>
  `/app/nova?de=${encodeURIComponent(de)}${para ? `&para=${encodeURIComponent(para)}` : ""}`;

/**
 * Rota da volta não comprada: do último destino para casa. O aeroporto de casa é o de
 * onde a ida saiu, se ele é da cidade de casa; senão, o único aeroporto da cidade. Com
 * mais de um e nenhuma pista, o destino fica em branco: a pessoa escolhe.
 */
export function rotaDaVolta(
  ultimo: { origin: string; destination: string },
  cidadeDeCasa: string,
): { de: string; para: string | null } {
  if (findAirport(ultimo.origin)?.city === cidadeDeCasa)
    return { de: ultimo.destination, para: ultimo.origin };
  const daCidade = listAirports().filter((a) => a.city === cidadeDeCasa);
  return { de: ultimo.destination, para: daCidade.length === 1 ? daCidade[0].iata : null };
}

type Voo = Pick<FlightRow, "id" | "booking_id" | "origin" | "destination" | "departs_at">;

const SEMANA_CURTA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const SEMANA = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const ORDEM = { problema: 0, prazo: 1, boa: 2, completar: 3 };

const diaLocal = (f: Pick<Voo, "origin" | "departs_at">) =>
  utcToLocal(f.departs_at, airportTimeZone(f.origin) ?? DEFAULT_TZ).slice(0, 10);
const diaDaSemana = (dia: string) => new Date(`${dia}T12:00:00Z`).getUTCDay();
const ddmm = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
/** "2026-12-21" → "seg 21/12". */
const diaCurto = (dia: string) => `${SEMANA_CURTA[diaDaSemana(dia)]} ${ddmm(dia)}`;
const rota = (f: Voo) => `${f.origin} → ${f.destination}`;

export function pendencias(input: {
  alerts: TripAlert[];
  flights: Voo[];
  credits: CreditRow[];
  /** O próximo voo já mostra o check-in no alto: o aviso dele não repete. */
  proximoId: string | null;
  /** Monitores cujo último preço está no alvo ou abaixo. */
  alvos: { id: string; nome: string; cents: number }[];
  /** Quantas passagens estão sem valor, pela mesma conta de Gastos (issue 120). */
  semValor?: number;
  /** Voos que um e-mail ainda não conferido diz que mudaram ou foram cancelados. */
  mudancas?: {
    key: string;
    titulo: string;
    texto: string;
    direito?: string;
    /** Só a compra no prazo de desistir mostra o fecho na tela: é a hora limite. */
    fecho?: string;
    expira?: string;
    path?: string;
    ajuda?: string;
    cobre?: string[];
  }[];
  /** Vouchers lidos do Gmail à espera de confirmação em Créditos. */
  vouchers?: {
    id: string;
    voucher: { companhia: string; valorCents: number; validade: string | null };
  }[];
}): LinhaPendencia[] {
  const cobertos = new Set(input.mudancas?.flatMap((m) => m.cobre ?? []));
  input = { ...input, alerts: input.alerts.filter((a) => !cobertos.has(a.key)) };
  const voo = new Map(input.flights.map((f) => [f.id, f]));
  const out: LinhaPendencia[] = [];

  // Compra repetida, conflito e data a conferir do mesmo dia viram uma linha só.
  const dias = new Map<string, TripAlert[]>();
  const datas: TripAlert[] = [];
  for (const a of input.alerts) {
    if (a.type !== "duplicate" && a.type !== "conflict" && a.type !== "check_date") continue;
    const f = voo.get(a.flightIds[0]);
    const dia = a.type === "duplicate" ? a.key.split("|")[1] : f ? diaLocal(f) : null;
    if (!dia) continue;
    dias.set(dia, [...(dias.get(dia) ?? []), a]);
  }
  for (const [dia, lista] of [...dias].sort(([x], [y]) => x.localeCompare(y))) {
    const repetida = lista.some((a) => a.type === "duplicate");
    const conflito = lista.find((a) => a.type === "conflict");
    if (!repetida && !conflito) {
      datas.push(...lista);
      continue;
    }
    const reservas = new Set(lista.flatMap((a) => a.bookingIds)).size;
    out.push({
      key: `dia:${dia}`,
      tipo: "problema",
      texto: repetida
        ? `${reservas} reservas em ${diaCurto(dia)}`
        : `Horários se cruzam em ${diaCurto(dia)}`,
      acao: repetida ? "Conferir" : "Ver",
      href: repetida ? "/app/conferir" : `/app/passagens/${conflito!.bookingIds[0]}`,
    });
  }
  if (datas.length) {
    const f = voo.get(datas[0].flightIds[0]);
    const passagens = new Set(datas.flatMap((a) => a.bookingIds)).size;
    out.push({
      key: "data",
      tipo: "problema",
      texto:
        passagens === 1 && f
          ? `Confira a data de ${rota(f)}`
          : `Confira a data de ${passagens} passagens`,
      acao: "Conferir",
      href: "/app/conferir",
    });
  }

  const comLinha = new Set(out.map((l) => l.key));
  const doTipo = (tipo: TripAlert["type"]) => input.alerts.filter((a) => a.type === tipo);
  const onibusEVoo = doTipo("bus_and_flight").flatMap((a) => voo.get(a.flightIds[0]) ?? []);
  const variasVoltas = doTipo("missing_return").length > 1;
  for (const a of input.alerts) {
    const f = voo.get(a.flightIds[0]);
    if (a.type === "bus_and_flight" && f) {
      const dia = diaLocal(f);
      // "dia:" marca o dia no Calendário; se ele já tem uma linha, esta usa outra chave.
      const key = comLinha.has(`dia:${dia}`) ? a.key : `dia:${dia}`;
      comLinha.add(key);
      // Ida e volta no mesmo dia: a rota diz qual é qual.
      const qual = onibusEVoo.filter((o) => diaLocal(o) === dia).length > 1 ? ` (${rota(f)})` : "";
      out.push({
        key,
        tipo: "problema",
        texto: `Você tem ônibus e voo em ${diaCurto(dia)}${qual}. Cancele o que não for usar.`,
        acao: "Ver",
        href: `/app/passagens/${a.bookingIds[0]}`,
      });
      continue;
    }
    const linha = linhaDoAviso(a, voo, input);
    if (!linha) continue;
    if (a.type === "missing_return" && f)
      linha.texto += variasVoltas
        ? `, da ida de ${diaCurto(diaLocal(f))}`
        : `, depois de ${ddmm(diaLocal(f))}`;
    out.push(linha);
  }
  for (const m of input.alvos)
    out.push({
      key: `alvo:${m.id}`,
      tipo: "boa",
      texto: `Preço no alvo: ${m.nome}`,
      acao: formatBRL(m.cents),
      href: `/app/trecho/${m.id}`,
    });

  // Vêm antes dos outros problemas: o horário que o app mostra pode estar errado.
  out.unshift(
    ...(input.mudancas ?? []).map((m): LinhaPendencia => ({
      key: m.key,
      tipo: "problema",
      texto: [`${m.titulo}.`, m.texto, m.direito, m.expira && m.fecho].filter(Boolean).join(" "),
      acao: m.direito && m.path ? "Ver ajuda" : "Conferir",
      href: m.path ?? "/app/nova?jeito=gmail",
      ...(m.ajuda ? { ajuda: m.ajuda } : {}),
    })),
  );

  for (const { id, voucher: v } of input.vouchers ?? [])
    out.push({
      key: `voucher:${id}`,
      tipo: "completar",
      texto: `Voucher ${v.companhia} de ${formatBRL(v.valorCents)}${v.validade ? `, vale até ${ddmm(v.validade)}` : ""}: guarde em Créditos`,
      acao: "Conferir",
      href: "/app/dinheiro?ver=creditos",
    });

  const n = input.semValor ?? 0;
  if (n)
    out.push({
      key: "sem-valor",
      tipo: "completar",
      texto: n === 1 ? "1 passagem sem valor" : `${n} passagens sem valor`,
      acao: "Preencher",
      href: "/app/dinheiro?ver=gastos#sem-valor",
    });

  return out.sort((x, y) => ORDEM[x.tipo] - ORDEM[y.tipo]);
}

/** ", entre 05/02 e 14/02": os dias em que o trecho que falta cabe. */
function entreOsDias(a: TripAlert, voo: Map<string, Voo>): string {
  const [antes, depois] = a.flightIds.map((id) => voo.get(id));
  if (!antes || !depois) return "";
  const [de, ate] = [antes, depois].map((f) => ddmm(diaLocal(f)));
  return de === ate ? `, em ${de}` : `, entre ${de} e ${ate}`;
}

function hrefDoTrecho(a: TripAlert, voo: Map<string, Voo>) {
  const [chega, sai] = a.flightIds.map((id) => voo.get(id));
  return chega && sai ? novaComRota(chega.destination, sai.origin) : "/app/nova";
}

function hrefDaVolta(a: TripAlert, voo: Map<string, Voo>) {
  const ultimo = voo.get(a.flightIds[0]);
  if (!ultimo) return "/app/nova";
  const r = rotaDaVolta(ultimo, a.title.replace(/^.* → /, ""));
  return novaComRota(r.de, r.para);
}

function linhaDoAviso(
  a: TripAlert,
  voo: Map<string, Voo>,
  input: { credits: CreditRow[]; proximoId: string | null },
): LinhaPendencia | null {
  switch (a.type) {
    case "tight_connection":
      return {
        key: a.key,
        tipo: "problema",
        texto: `${a.title}: ${a.detail.replace(/^Só /, "").replace(/ entre.*$/, "")}`,
        acao: "Ver",
        href: `/app/passagens/${a.bookingIds[0]}`,
      };
    case "repeated_leg":
      return {
        key: a.key,
        tipo: "problema",
        texto: `${a.title}. Cancele a que não for usar.`,
        acao: "Ver",
        href: `/app/passagens/${a.bookingIds[0]}`,
        outroMeio: {
          qual: "trecho",
          flightId: a.flightIds[a.flightIds.length - 1],
          rotulo: / idas /.test(a.title) ? "Voltei por outro meio" : "Fui por outro meio",
        },
      };
    case "missing_leg":
      return {
        key: a.key,
        tipo: "problema",
        texto: `Falta trecho ${a.title.replace(/^.*: /, "")}${entreOsDias(a, voo)}`,
        acao: "Adicionar trecho",
        href: hrefDoTrecho(a, voo),
        outroMeio: { qual: "trecho", flightId: a.flightIds[1], rotulo: "Cheguei por outro meio" },
      };
    case "missing_return":
      return {
        key: a.key,
        tipo: "problema",
        texto: `Falta a volta para ${a.title.replace(/^.* → /, "")}`,
        acao: "Adicionar trecho",
        href: hrefDaVolta(a, voo),
        outroMeio: { qual: "volta", flightId: a.flightIds[0], rotulo: "Volto por outro meio" },
      };
    case "credit_expiring": {
      const c = input.credits.find((x) => `credit:${x.id}` === a.key);
      if (!c?.expires_on) return null;
      const valor = formatMoney(c.remaining_cents ?? c.amount_cents, c.currency);
      return {
        key: a.key,
        tipo: "prazo",
        texto: `Crédito ${c.provider ? `${c.provider} ` : ""}de ${valor} vence ${ddmm(c.expires_on)}`,
        acao: "Ver",
        href: "/app/dinheiro?ver=creditos",
      };
    }
    case "checkin": {
      const f = voo.get(a.flightIds[0]);
      if (!f || f.id === input.proximoId) return null;
      return {
        key: a.key,
        tipo: "prazo",
        texto: `Check-in aberto: ${rota(f)}, ${diaCurto(diaLocal(f))}`,
        acao: "Ver",
        href: `/app/passagens/${f.booking_id}`,
      };
    }
    default:
      return null;
  }
}

/**
 * Quando sai o próximo voo, no horário local do aeroporto: "Hoje, terça 01/12",
 * "Amanhã, quarta 02/12" ou, mais longe, "segunda 07/12" com "Daqui a 6 dias".
 */
export function quandoSai(
  f: Pick<Voo, "origin" | "departs_at">,
  nowIso: string,
): { quando: string; falta: string | null } {
  const tz = airportTimeZone(f.origin) ?? DEFAULT_TZ;
  const dia = diaLocal(f);
  const hoje = utcToLocal(nowIso, tz).slice(0, 10);
  const dias = Math.round((Date.parse(dia) - Date.parse(hoje)) / 86_400_000);
  const nome = `${SEMANA[diaDaSemana(dia)]} ${ddmm(dia)}`;
  if (dias <= 0) return { quando: `Hoje, ${nome}`, falta: null };
  if (dias === 1) return { quando: `Amanhã, ${nome}`, falta: null };
  return { quando: nome, falta: `Daqui a ${dias} dias` };
}
