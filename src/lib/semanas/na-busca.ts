/**
 * A rotina dentro da busca de preços (exemplos aprovados em 26/12/2026): os dias que um
 * monitor não cobra, porque o trecho da semana já está comprado ou a pessoa não viaja, e os
 * dias a mais que um feriado colado abre. Lógica pura.
 */
import type { HolidayEvent } from "@/lib/holidays/types";
import { addDays, weekday } from "@/lib/holidays/dates";
import { resolveOTrecho, type TrechoDaPessoa } from "@/lib/prices/calendario";
import {
  datasDaPerna,
  mesmasCidades,
  pernaDaSemana,
  primeiroDiaDaPerna,
  voosNoTrecho,
} from "@/lib/prices/resolvidas";
import type { Target, TimeWindow } from "@/lib/prices/types";
import { emUso } from "@/lib/trips/sem-uso";
import { datasSemViagem } from "./sem-aviso";
import type { SemViagem } from "./sem-viagem";
import type { Rotina, Sentido } from "./semanas";
import { diasDoTrecho, trabalhoDaRotina } from "./trabalho";
import { voosDoSentido } from "./voos-do-sentido";

type Rota = { origin: string; destination: string };

function sentidoDaRota(rotina: Rotina | null, rota: Rota): ["ida" | "volta", Sentido] | null {
  for (const qual of ["ida", "volta"] as const) {
    const s = rotina?.[qual];
    if (s && mesmasCidades(s, rota)) return [qual, s];
  }
  return null;
}

/**
 * Os dias em que o preço deste monitor não vira aviso: a semana inteira da rotina já comprada
 * ou com "Não viajo". Quem comprou o domingo não precisa da segunda, nem do dia colado aos da
 * rotina (o que um feriado abre). A compra num trecho fora da rotina sai por `datasResolvidas`.
 */
export function diasSemCobranca(input: {
  rotina: Rotina | null;
  rota: Rota;
  trechos: TrechoDaPessoa[];
  marcas: SemViagem[];
}): Set<string> {
  const { rotina, rota, marcas } = input;
  const ativos = input.trechos.filter((t) => t.status === "active");
  const marcados = datasSemViagem({ rotina, voos: ativos.filter(emUso), marcas, rota });
  const achado = sentidoDaRota(rotina, rota);
  if (!achado) return marcados;
  const [, s] = achado;
  const comprados = voosNoTrecho(ativos, rota).flatMap((v) =>
    pernaDaSemana(s.dias, v.dia, v.logoAposAIda),
  );
  return new Set([...marcados, ...comprados].flatMap((d) => [-1, 0, 1].map((n) => addDays(d, n))));
}

const DIA_TODO: TimeWindow = { from: "00:00", to: "23:59" };

/**
 * Os dias a mais em que dá para fazer o trecho por causa de um feriado, com os horários: na
 * ida ao trabalho, o feriado inteiro e o primeiro dia útil até a hora de sempre; na saída, o
 * último dia útil a partir da hora de sempre e o feriado inteiro. Só no trecho sem compra nem
 * "Não viajo".
 */
export function diasDeFeriado(input: {
  rotina: Rotina | null;
  rota: Rota;
  trechos: TrechoDaPessoa[];
  marcas: SemViagem[];
  holidays: HolidayEvent[];
  today: string;
  semanas: number;
}): Target[] {
  const { rotina, today, holidays } = input;
  const achado = sentidoDaRota(rotina, input.rota);
  const trabalho = rotina && trabalhoDaRotina(rotina);
  if (!rotina || !achado || !trabalho) return [];
  const [qual, s] = achado;
  const ativos = input.trechos.filter((t) => t.status === "active" && emUso(t));
  const voos = {
    ida: voosDoSentido(rotina.ida, ativos),
    volta: voosDoSentido(rotina.volta, ativos),
  };
  // O ônibus não resolve o trecho (o preço do voo continua valendo a pena); a passagem que não
  // vai ser usada porque a pessoa não viaja, sim.
  const resolvidos = voosDoSentido(s, input.trechos.filter(resolveOTrecho));
  const fora = datasSemViagem({ rotina, voos: ativos, marcas: input.marcas, rota: input.rota });
  const ultimo = addDays(today, input.semanas * 7);
  const primeiro = primeiroDiaDaPerna(s.dias) ?? 0;
  const [inicio] = pernaDaSemana([primeiro], today);
  const achados: Target[] = [];
  for (let d = addDays(inicio, -7); d <= ultimo; d = addDays(d, 7)) {
    const datas = datasDaPerna(s.dias, d);
    if (resolvidos.has(datas[0]) || fora.has(datas[0])) continue;
    const dias = diasDoTrecho({ trabalho, qual, datas, voos, holidays });
    if (!dias) continue;
    for (const date of dias.datas) {
      const ate = dias.ate.get(date);
      if (!ate || date <= today || date > ultimo) continue;
      const chegando = qual === trabalho.chegada;
      // O domingo da ida já tem o horário dele na rotina.
      if (chegando && [0, 6].includes(weekday(date))) continue;
      const window = chegando
        ? { from: "00:00", to: ate }
        : date === dias.datas[0]
          ? { from: horaDaSaida(s, datas[0]), to: "23:59" }
          : DIA_TODO;
      achados.push({ date, windows: [window] });
    }
  }
  return achados;
}

/** A hora em que a pessoa costuma sair no primeiro dia do trecho (quinta depois das 18h). */
const horaDaSaida = (s: Sentido, dia: string): string =>
  s.slots
    .filter((x) => x.weekday === weekday(dia))
    .map((x) => x.from)
    .sort()[0];
