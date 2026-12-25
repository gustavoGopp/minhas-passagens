/**
 * Um item do plano diante do que o app sabe agora (exemplos 11, 12 e 14 da tabela aprovada em
 * 25/12/2026). A mesma pergunta serve antes de gravar ("ainda é o caso?") e depois ("ficou
 * gravado?"): por isso nada é feito em dobro nem dado como feito sem ler de volta. Lógica pura.
 */
import { reaisCurtos } from "@/lib/prices/lista";
import { cidadeDe } from "@/lib/prices/resolvidas";
import type { SemViagem, TrechoDaSemana } from "@/lib/semanas/sem-viagem";
import { isBus } from "@/lib/trips/airlines";
import { checkinState } from "@/lib/trips/checkin";
import { purchaseAfterFlight, rowsFromDraft } from "@/lib/trips/draft";
import { partidaLocal, sentidoDe, type Contexto } from "./contexto";
import type { Acao, Volta } from "./plano-tipos";
import { jaVigiado, modeloDe } from "./vigiar";

export interface Lido {
  c: Contexto;
  marcas: SemViagem[];
}

export type Situacao =
  /** `volta`: como desfazer, com o que valia antes. */
  | { como: "fazer"; volta?: Volta; trechos?: TrechoDaSemana[]; soltar?: string[] }
  | { como: "ja" }
  | { como: "pular"; por: string };

const pular = (por: string): Situacao => ({ como: "pular", por });
const JA: Situacao = { como: "ja" };
type De<T extends Acao["tipo"]> = Extract<Acao, { tipo: T }>;
const mesmoTrecho = (a: TrechoDaSemana, b: TrechoDaSemana) =>
  a.de === b.de && a.para === b.para && a.dia === b.dia;

function naoViajo({ semana, quais }: De<"nao_viajo">, { c }: Lido): Situacao {
  const s = c.semanas?.find((x) => x.inicio === semana);
  if (!s) return pular("Essa semana não está mais entre as próximas.");
  const pernas = quais.map((q) => ({ q, p: s[q] }));
  const comprada = pernas.find(({ p }) => p?.tipo === "comprada");
  if (comprada) return pular(`A ${comprada.q} foi comprada nesse meio-tempo.`);
  const faltam = pernas.flatMap(({ p }) => (p?.tipo === "falta" ? [p] : []));
  if (!faltam.length)
    return pernas.some(({ p }) => p?.tipo === "sem-viagem") ? JA : pular("Não há o que marcar.");
  const trechos = faltam.map((p) => p.trecho);
  return {
    como: "fazer",
    trechos,
    soltar: [...new Set(faltam.flatMap((p) => p.soltar))],
    volta: { tipo: "marcas", trechos },
  };
}

function volto({ semana, quais }: De<"volto">, { c, marcas }: Lido): Situacao {
  const s = c.semanas?.find((x) => x.inicio === semana);
  if (!s) return pular("Essa semana não está mais entre as próximas.");
  const ids = quais.flatMap((q) => {
    const p = s[q];
    return p?.tipo === "sem-viagem" ? p.marcas : [];
  });
  if (!ids.length) return JA;
  const trechos = marcas
    .filter((m) => ids.includes(m.id))
    .map(({ de, para, dia }) => ({ de, para, dia }));
  return { como: "fazer", soltar: ids, volta: { tipo: "desmarcadas", trechos } };
}

const futura = (id: string, c: Contexto) =>
  c.viagens.find((f) => f.id === id && Date.parse(f.departs_at) > Date.parse(c.now));

function uso({ flightId, valor }: De<"uso">, { c }: Lido): Situacao {
  const f = futura(flightId, c);
  if (!f) return pular("Essa passagem não está mais entre as próximas.");
  const antes = f.sem_uso ?? null;
  if (antes === valor) return JA;
  return { como: "fazer", volta: { tipo: "uso", flightId, antes, pus: valor } };
}

function alvo({ id, cents }: De<"alvo">, { c }: Lido): Situacao {
  const m = c.monitores.find((x) => x.id === id);
  if (!m) return pular("Não achei esse monitor ligado.");
  if (m.target_cents === cents) return JA;
  return { como: "fazer", volta: { tipo: "alvo", id, antes: m.target_cents, pus: cents } };
}

/** Os dias que ainda pedem monitor, sem os que outro já olha. */
export const diasLivres = (faz: De<"monitorar">, c: Contexto) =>
  faz.dias.filter((d) => !jaVigiado(faz.qual, d.dia, c));

function monitorar(faz: De<"monitorar">, { c }: Lido): Situacao {
  if (!modeloDe(faz.qual, c)) return pular("Não achei o monitor de toda semana para copiar.");
  if (faz.dias.every((d) => d.dia <= c.hoje)) return pular("A data já passou.");
  if (!diasLivres(faz, c).length) return JA;
  const comVoo = c.viagens.some(
    (f) =>
      !isBus(f.airline) &&
      !f.sem_uso &&
      sentidoDe(f, c) === faz.qual &&
      faz.dias.some((d) => d.dia === partidaLocal(f).slice(0, 10)),
  );
  return comVoo ? pular("Esse dia já tem voo comprado.") : { como: "fazer" };
}

function checkin({ flightId }: De<"checkin">, { c }: Lido): Situacao {
  const f = c.viagens.find((x) => x.id === flightId);
  if (!f) return pular("Esse voo não está mais entre os próximos.");
  if (f.checkin_done) return JA;
  return ["open", "closed"].includes(checkinState(f, c.now).state)
    ? { como: "fazer", volta: { tipo: "checkin", flightId } }
    : pular("O check-in desse voo ainda não abriu.");
}

/** A passagem que já tem os mesmos trechos da compra. */
export function passagemIgual({ rascunho }: De<"compra">, c: Contexto): string | undefined {
  const { flights } = rowsFromDraft(rascunho);
  return [...c.viagens, ...c.historico].find(
    (v) =>
      c.passagens.get(v.booking_id)?.status === "active" &&
      flights.some(
        (f) =>
          cidadeDe(f.origin) === cidadeDe(v.origin) &&
          cidadeDe(f.destination) === cidadeDe(v.destination) &&
          Date.parse(f.departs_at) === Date.parse(v.departs_at),
      ),
  )?.booking_id;
}

function compra(faz: De<"compra">, { c }: Lido): Situacao {
  if (passagemIgual(faz, c)) return JA;
  if (purchaseAfterFlight(faz.rascunho)) return pular("A compra não pode ser depois do voo.");
  const { flights } = rowsFromDraft(faz.rascunho);
  return flights.some((f) => Date.parse(f.departs_at) <= Date.parse(c.now))
    ? pular("Essa hora já passou.")
    : { como: "fazer" };
}

function cancelamento({ bookingId }: De<"cancelamento">, { c }: Lido): Situacao {
  const b = c.passagens.get(bookingId);
  if (!b) return pular("Não achei essa passagem.");
  if (b.status === "cancelled") return JA;
  if (c.comTrechoUsado.has(bookingId)) return pular("Um trecho dela já foi feito.");
  return { como: "fazer", volta: { tipo: "cancelamento", bookingId } };
}

export function conferirItem(faz: Acao, lido: Lido): Situacao {
  switch (faz.tipo) {
    case "nao_viajo":
      return naoViajo(faz, lido);
    case "volto":
      return volto(faz, lido);
    case "uso":
      return uso(faz, lido);
    case "alvo":
      return alvo(faz, lido);
    case "monitorar":
      return monitorar(faz, lido);
    case "checkin":
      return checkin(faz, lido);
    case "compra":
      return compra(faz, lido);
    case "cancelamento":
      return cancelamento(faz, lido);
  }
}

/** O mesmo para desfazer: "pular" é o que a pessoa mudou depois, e fica como está. */
export function conferirVolta(v: Volta, { c, marcas }: Lido): Situacao {
  const fazer: Situacao = { como: "fazer" };
  switch (v.tipo) {
    case "marcas": {
      const ids = marcas.filter((m) => v.trechos.some((t) => mesmoTrecho(t, m))).map((m) => m.id);
      return ids.length ? { como: "fazer", soltar: ids } : JA;
    }
    case "desmarcadas": {
      const trechos = v.trechos.filter((t) => !marcas.some((m) => mesmoTrecho(t, m)));
      return trechos.length ? { como: "fazer", trechos } : JA;
    }
    case "uso": {
      const f = futura(v.flightId, c);
      if (!f) return pular("Esse voo não está mais entre os próximos.");
      const agora = f.sem_uso ?? null;
      if (agora === v.antes) return JA;
      return agora === v.pus ? fazer : pular("Você mudou depois: ficou como está.");
    }
    case "alvo": {
      const m = c.monitores.find((x) => x.id === v.id);
      if (!m) return pular("Não achei esse monitor ligado.");
      if (m.target_cents === v.antes) return JA;
      return m.target_cents === v.pus
        ? fazer
        : pular(`Você mudou depois: ficou em ${reaisCurtos(m.target_cents)}.`);
    }
    case "desligar":
      return c.monitores.some((m) => m.id === v.id && m.rule.kind === "dates") ? fazer : JA;
    case "checkin": {
      const f = c.viagens.find((x) => x.id === v.flightId);
      if (!f) return pular("Esse voo não está mais entre os próximos.");
      return f.checkin_done ? fazer : JA;
    }
    case "cancelamento": {
      const b = c.passagens.get(v.bookingId);
      if (!b) return pular("Não achei essa passagem.");
      return b.status === "cancelled" ? fazer : JA;
    }
  }
}
