/**
 * A volta que passou sem compra: a pessoa foi, os dias da volta acabaram e o app não viu a
 * passagem. Pedido do dono em 25/12: o alerta fica até ela comprar ou já ter voltado.
 * Lógica pura; os exemplos estão em `volta-atrasada.test.ts`.
 */
import { addDays, diffDays, weekday } from "@/lib/holidays/dates";
import { cidadeDe, diaDaPartida, primeiroDiaDaPerna } from "@/lib/prices/resolvidas";
import { novaComRota } from "@/lib/trips/pendencias";
import { activeFlights, semRepetirPassageiro } from "@/lib/trips/rules";
import { utcToLocal } from "@/lib/trips/time";
import type { TrechoDaSemana } from "./sem-viagem";
import { proximasSemanas } from "./semanas";

export type VoltaAtrasada =
  | {
      tipo: "falta";
      /** Os dias em que ela costumava voltar, todos já passados. */
      datas: string[];
      /** O voo da ida. */
      depoisDe: string;
      /** O dia da ida: compra para antes dele não é esta volta. */
      desde: string;
      /** O que gravar, e que marcas soltar, se a pessoa disser "Já voltei". */
      trecho: TrechoDaSemana;
      soltar: string[];
      monitorId: string;
      /** A passagem nova, com a rota preenchida. */
      comprei: string;
    }
  /** A pessoa disse que voltou: os avisos não cobram o trecho. */
  | { tipo: "resolvida"; depoisDe: string; para: string };

type Entrada = Omit<Parameters<typeof proximasSemanas>[0], "precos" | "quantas">;

export function voltaAtrasada(input: Entrada): VoltaAtrasada | null {
  const { volta } = input.rotina;
  if (!volta) return null;
  const [fora, casa] = [cidadeDe(volta.origin), cidadeDe(volta.destination)];
  const voos = semRepetirPassageiro(
    activeFlights(input.flights, new Map(input.bookings.map((b) => [b.id, b]))),
  );
  // Se a última viagem feita não terminou na outra cidade, ela já saiu de lá.
  const ultima = voos.findLastIndex((f) => Date.parse(f.departs_at) <= Date.parse(input.now));
  const ida = voos[ultima];
  if (!ida || cidadeDe(ida.destination) !== fora) return null;
  const depois = voos.slice(ultima + 1);
  const saiDeCasa = depois.findIndex((f) => cidadeDe(f.origin) === casa);
  const antesDaProxima = saiDeCasa < 0 ? depois : depois.slice(0, saiDeCasa);
  if (antesDaProxima.some((f) => cidadeDe(f.destination) === casa)) return null;

  const resolvida = { tipo: "resolvida", depoisDe: ida.id, para: casa } as const;
  const naMesmaIda = voos.filter((f) => f.departs_at === ida.departs_at);
  if (naMesmaIda.some((f) => f.ignore_missing_return) || depois[0]?.ignore_missing_leg)
    return resolvida;

  // A primeira volta da rotina depois da ida, como estava na hora em que ela saiu de casa,
  // mas com as compras e as marcas de agora.
  const dia = diaDaPartida(ida);
  const primeiroDia = primeiroDiaDaPerna(volta.dias) ?? 0;
  const daVolta = addDays(dia, (primeiroDia - weekday(dia) + 7) % 7);
  const semBuscaDePreco = { ...input, precos: [], quantas: 3 };
  const entao = proximasSemanas({ ...semBuscaDePreco, now: ida.departs_at });
  const perna = entao.find((s) => s.inicio <= daVolta && daVolta <= s.fim)?.volta;
  if (perna?.tipo === "sem-viagem" || perna?.tipo === "sem-uso") return resolvida;
  if (perna?.tipo !== "falta") return null;

  const hoje = utcToLocal(input.now, input.timeZone).slice(0, 10);
  if (diffDays(perna.trecho.dia, hoje) >= 7) return null;
  const aindaDa = proximasSemanas(semBuscaDePreco).some(
    ({ volta: v }) => v?.tipo === "falta" && v.trecho.dia === perna.trecho.dia,
  );
  if (aindaDa) return null;
  const { datas, trecho, soltar, monitorId } = perna;
  const comprei = novaComRota(volta.origin, volta.destination);
  return { tipo: "falta", datas, depoisDe: ida.id, desde: dia, trecho, soltar, monitorId, comprei };
}
