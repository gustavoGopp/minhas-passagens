/**
 * "Próximas semanas" (tabela 1 da segunda entrega): em cada semana, a ida e a volta da
 * rotina da pessoa, comprada ou faltando. A rotina sai dos monitores semanais ligados e
 * da cidade onde a pessoa mora. O painel do Início e o resumo de domingo leem daqui.
 * Lógica pura.
 */
import { nomeDoFeriado, type HolidayEvent } from "@/lib/holidays";
import { addDays, weekday } from "@/lib/holidays/dates";
import {
  cidadeDe,
  cidadeDoTrecho,
  datasDaPerna,
  diaDaPartida,
  mesmasCidades,
  primeiroDiaDaPerna,
} from "@/lib/prices/resolvidas";
import type { MonitorRule, WeeklySlot } from "@/lib/prices/types";
import type { BookingRow, FlightRow } from "@/lib/trips/draft";
import { activeFlights, semRepetirPassageiro } from "@/lib/trips/rules";
import { utcToLocal } from "@/lib/trips/time";
import { leitorDasMarcas, trechoDe, type SemViagem, type TrechoDaSemana } from "./sem-viagem";
import { voosDoSentido } from "./voos-do-sentido";
import { diasDoTrecho, trabalhoDaRotina, type Dias } from "./trabalho";

export interface MonitorDaRotina {
  id: string;
  active: boolean;
  origin: string;
  destination: string;
  rule: MonitorRule;
}

/** Um dos dois sentidos da rotina: a rota e os dias da semana em que a pessoa costuma ir. */
export interface Sentido {
  origin: string;
  destination: string;
  dias: number[];
  slots: WeeklySlot[];
  monitores: { id: string; origin: string; destination: string; slots: WeeklySlot[] }[];
}

export interface Rotina {
  /** Sai da cidade de casa. */
  ida: Sentido | null;
  /** Chega na cidade de casa. */
  volta: Sentido | null;
}

/** O menor preço de uma data na última vez em que ela foi vista. */
export interface PrecoVisto {
  monitorId: string;
  date: string;
  time: string;
  cents: number;
  vistoEm: string;
  /** Como veio da fonte ("G3"). */
  airline?: string;
  /** O caminho que abre a compra deste voo; null ou ausente se a fonte não disse o número. */
  comprar?: string | null;
  /** O preço veio do Google, e não da fonte grátis. */
  confirmado?: boolean;
  /** Visto há mais de 3 dias: serve de referência, não de "Compre". */
  antigo?: true;
}

export type Perna =
  /** `passou`: o voo já saiu. */
  | { tipo: "comprada"; voo: FlightRow; passou: boolean }
  | { tipo: "outro-meio" }
  /** `datas`: os dias do trecho em que ainda dá para ir. `monitorId`: quem mostra o preço. */
  | {
      tipo: "falta";
      datas: string[];
      preco: PrecoVisto | null;
      monitorId: string;
      /** O que gravar, e que marcas soltar, se a pessoa disser "Não viajo". */
      trecho: TrechoDaSemana;
      soltar: string[];
    }
  /** A pessoa disse "Não viajo"; `marcas` é o que apagar para desfazer. */
  | { tipo: "sem-viagem"; marcas: string[] }
  /** Comprada, mas a pessoa não vai fazer a viagem (src/lib/trips/sem-uso.ts). */
  | { tipo: "sem-uso"; voo: FlightRow }
  /** Semana quase toda de feriado (src/lib/semanas/trabalho.ts): não precisa comprar. */
  | { tipo: "feriado" }
  /** Os dias do trecho passaram sem compra. */
  | { tipo: "passou" };

export interface Semana {
  inicio: string;
  fim: string;
  /** null: a rotina não tem este sentido. */
  ida: Perna | null;
  volta: Perna | null;
  /** Viagens da semana que não são a ida nem a volta. */
  outras: FlightRow[];
  feriados: string[];
}

/** Até onde a frase do Início procura o que falta (dono, 27/12/2026: eram 4). */
export const SEMANAS_DO_INICIO = 12;
/** Até onde o resumo cobra compra e um problema de viagem vira a frase do Início. */
export const SEMANAS_A_FRENTE = 4;
const DIA_MS = 86_400_000;
/** Preço visto há mais do que isto não vira "Compre"; o da fonte grátis nem aparece. */
export const PRECO_VALE_MS = 3 * DIA_MS;
/** O preço que o Google viu continua à vista, com a idade ao lado (dono, 28/12/2026). */
export const PRECO_DO_GOOGLE_VALE_MS = 14 * DIA_MS;
/** O preço antigo só toma o lugar de um recente se for mais barato do que isto. */
const ANTIGO_VENCE_COM = 0.9;

const idadeMs = (p: PrecoVisto, now: string) => Date.parse(now) - Date.parse(p.vistoEm);
const recente = (p: PrecoVisto, now: string) => idadeMs(p, now) <= PRECO_VALE_MS;
const aindaVale = (p: PrecoVisto, now: string) =>
  recente(p, now) || (p.confirmado === true && idadeMs(p, now) <= PRECO_DO_GOOGLE_VALE_MS);

/** O mais barato do trecho; um preço antigo quase igual não esconde o recente. */
function melhorPreco(precos: PrecoVisto[], now: string): PrecoVisto | null {
  const peso = (p: PrecoVisto) => (recente(p, now) ? p.cents * ANTIGO_VENCE_COM : p.cents);
  const [melhor = null] = [...precos].sort(
    (a, b) => peso(a) - peso(b) || a.date.localeCompare(b.date),
  );
  return melhor && !recente(melhor, now) ? { ...melhor, antigo: true } : melhor;
}

function sentido(
  monitores: MonitorDaRotina[],
  rota: { origin: string; destination: string } | undefined,
): Sentido | null {
  if (!rota) return null;
  const doTrecho = monitores.filter((m) => mesmasCidades(m, rota));
  const slots = doTrecho.flatMap((m) => (m.rule.kind === "weekly" ? m.rule.slots : []));
  if (!slots.length) return null;
  return {
    origin: rota.origin,
    destination: rota.destination,
    dias: [...new Set(slots.map((s) => s.weekday))],
    slots,
    monitores: doTrecho.map(({ id, origin, destination, rule }) => ({
      id,
      origin,
      destination,
      slots: rule.kind === "weekly" ? rule.slots : [],
    })),
  };
}

/**
 * A rotina da pessoa: os monitores semanais ligados entre a cidade de casa e a outra ponta
 * (a do primeiro monitor que passa por casa). Sem monitor assim, ou sem cidade de casa, null.
 */
export function rotinaDe(monitores: MonitorDaRotina[], homeCity: string | null): Rotina | null {
  if (!homeCity) return null;
  const casa = cidadeDoTrecho(homeCity);
  const semanais = monitores.filter(
    (m) =>
      m.active &&
      m.rule.kind === "weekly" &&
      (cidadeDe(m.origin) === casa) !== (cidadeDe(m.destination) === casa),
  );
  const ponta = (m: MonitorDaRotina) =>
    cidadeDe(m.origin) === casa ? cidadeDe(m.destination) : cidadeDe(m.origin);
  const daRotina = semanais.filter((m) => ponta(m) === ponta(semanais[0]));
  const ida = sentido(
    daRotina,
    daRotina.find((m) => cidadeDe(m.origin) === casa),
  );
  const volta = sentido(
    daRotina,
    daRotina.find((m) => cidadeDe(m.destination) === casa),
  );
  return ida || volta ? { ida, volta } : null;
}

/** A semana começa no primeiro dia da ida; só com volta, no domingo. */
const comecoDaSemana = (r: Rotina) => (r.ida ? (primeiroDiaDaPerna(r.ida.dias) ?? 0) : 0);

/** Os dias de um sentido na semana que começa em `inicio`. */
function datasNaSemana(s: Sentido, inicio: string): string[] {
  const primeiro = primeiroDiaDaPerna(s.dias) ?? 0;
  return datasDaPerna(s.dias, addDays(inicio, (primeiro - weekday(inicio) + 7) % 7));
}

interface Agora {
  iso: string;
  dia: string;
  hora: string;
}

function pernaFaltando(
  s: Sentido,
  { datas, ate }: Dias,
  marcar: { trecho: TrechoDaSemana; soltar: string[] },
  precos: PrecoVisto[],
  agora: Agora,
): Perna {
  const restam = datas.filter((d) => {
    if (d !== agora.dia) return d > agora.dia;
    const limite = ate.get(d);
    if (limite) return limite > agora.hora;
    return s.slots.some((x) => x.weekday === weekday(d) && x.to > agora.hora);
  });
  if (!restam.length) return { tipo: "passou" };
  const ids = new Set(s.monitores.map((m) => m.id));
  const preco = melhorPreco(
    precos.filter(
      (p) =>
        ids.has(p.monitorId) &&
        restam.includes(p.date) &&
        (p.date > agora.dia || p.time > agora.hora) &&
        aindaVale(p, agora.iso),
    ),
    agora.iso,
  );
  const monitorId = preco?.monitorId ?? s.monitores[0].id;
  return { tipo: "falta", datas: restam, preco, monitorId, ...marcar };
}

/** Ainda há algo pela frente nesta perna? */
const viva = (p: Perna | null, datas: string[], hoje: string) =>
  p?.tipo === "falta" ||
  (p?.tipo === "comprada" && !p.passou) ||
  ((p?.tipo === "outro-meio" ||
    p?.tipo === "feriado" ||
    p?.tipo === "sem-viagem" ||
    p?.tipo === "sem-uso") &&
    datas.some((d) => d >= hoje));

export function proximasSemanas(input: {
  rotina: Rotina;
  bookings: Pick<BookingRow, "id" | "status">[];
  flights: FlightRow[];
  precos: PrecoVisto[];
  holidays: HolidayEvent[];
  marcas?: SemViagem[];
  now: string;
  timeZone: string;
  quantas: number;
}): Semana[] {
  const { rotina, precos, holidays, quantas } = input;
  const local = utcToLocal(input.now, input.timeZone);
  const agora: Agora = { iso: input.now, dia: local.slice(0, 10), hora: local.slice(11, 16) };
  const voos = semRepetirPassageiro(
    activeFlights(input.flights, new Map(input.bookings.map((b) => [b.id, b]))),
  );
  const ativas = new Set(input.bookings.flatMap((b) => (b.status === "active" ? [b.id] : [])));
  const parados = semRepetirPassageiro(
    input.flights.filter((f) => f.sem_uso === "nao_viajo" && ativas.has(f.booking_id)),
  );
  const passou = (f: FlightRow) => Date.parse(f.departs_at) <= Date.parse(agora.iso);
  const seguinte = (f: FlightRow | undefined) => f && voos[voos.indexOf(f) + 1];

  const idas = voosDoSentido(rotina.ida, voos);
  const voltas = voosDoSentido(rotina.volta, voos);
  const semUso = {
    ida: voosDoSentido(rotina.ida, parados),
    volta: voosDoSentido(rotina.volta, parados),
  };
  // Na semana com duas idas, a ida é a primeira; com duas voltas, a volta é a última.
  const usados = new Set([
    ...[...idas.values()].map((l) => l[0].id),
    ...[...voltas.values()].map((l) => l[l.length - 1].id),
  ]);

  const trabalho = trabalhoDaRotina(rotina);
  const marcado = leitorDasMarcas(rotina, input.marcas ?? [], voos);

  const semana = (inicio: string) => {
    const fim = addDays(inicio, 6);
    const datasIda = rotina.ida ? datasNaSemana(rotina.ida, inicio) : [];
    const datasVolta = rotina.volta ? datasNaSemana(rotina.volta, inicio) : [];
    const ida = idas.get(datasIda[0])?.[0];
    const volta = voltas.get(datasVolta[0])?.at(-1);
    const perna = (
      s: Sentido | null,
      f: FlightRow | undefined,
      datas: string[],
      outroMeio: boolean | undefined,
      qual: "ida" | "volta",
    ): Perna | null => {
      if (!s) return null;
      if (f) return { tipo: "comprada", voo: f, passou: passou(f) };
      const parado = semUso[qual].get(datas[0])?.[0];
      if (parado) return { tipo: "sem-uso", voo: parado };
      if (outroMeio) return { tipo: "outro-meio" };
      const { marcas, soltar } = marcado(qual, datas[0]);
      if (marcas.length) return { tipo: "sem-viagem", marcas };
      const dias = diasDoTrecho({
        trabalho,
        qual,
        datas,
        voos: { ida: idas, volta: voltas },
        holidays,
      });
      if (!dias) return { tipo: "feriado" };
      return pernaFaltando(s, dias, { trecho: trechoDe(s, datas[0]), soltar }, precos, agora);
    };
    const s: Semana = {
      inicio,
      fim,
      ida: perna(rotina.ida, ida, datasIda, volta?.ignore_missing_leg, "ida"),
      volta: perna(
        rotina.volta,
        volta,
        datasVolta,
        ida?.ignore_missing_return || seguinte(ida)?.ignore_missing_leg,
        "volta",
      ),
      outras: voos.filter((f) => {
        const dia = diaDaPartida(f);
        return !usados.has(f.id) && !passou(f) && dia >= inicio && dia <= fim;
      }),
      feriados: [
        ...new Set(
          holidays
            .filter((h) => h.kind !== "observance" && h.date <= fim && h.endDate >= inicio)
            .map(nomeDoFeriado),
        ),
      ],
    };
    const segue =
      viva(s.ida, datasIda, agora.dia) || viva(s.volta, datasVolta, agora.dia) || s.outras.length;
    return segue ? [s] : [];
  };

  const atual = addDays(agora.dia, -((weekday(agora.dia) - comecoDaSemana(rotina) + 7) % 7));
  // A semana anterior entra na conta: a volta dela pode ter sido comprada para hoje.
  return Array.from({ length: quantas + 2 }, (_, i) => addDays(atual, (i - 1) * 7))
    .flatMap(semana)
    .slice(0, quantas);
}
