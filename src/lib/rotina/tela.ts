/** "Sua rotina" na tela: em palavras, desenhada na semana e lida do formulário. Lógica pura. */
import { z } from "zod";
import { isKnownAirport } from "@/lib/airports";
import { cidadeDe, cidadeDoTrecho, primeiroDiaDaPerna } from "@/lib/prices/resolvidas";
import { WEEKDAYS_PT } from "@/lib/prices/rule";
import type { TimeWindow, WeeklySlot } from "@/lib/prices/types";
import { parseMoney } from "@/lib/trips/money";
import type { DaRotina, SentidoDaRotina } from "./rotina";

const COMECO = "00:00";
const FIM = "23:59";

const hora = (hm: string) => `${Number(hm.slice(0, 2))}h${hm.slice(3) === "00" ? "" : hm.slice(3)}`;
const das = (hm: string) => (Number(hm.slice(0, 2)) === 1 ? "da" : "das");

/** "depois das 12h", "até 8h", "das 18h às 21h". */
export function horarioEmPalavras({ from, to }: TimeWindow): string {
  if (from === COMECO && to === FIM) return "a qualquer hora";
  if (to === FIM) return `depois ${das(from)} ${hora(from)}`;
  if (from === COMECO) return `até ${hora(to)}`;
  return `${das(from)} ${hora(from)} às ${hora(to)}`;
}

/** Os dias na ordem em que a viagem pode acontecer: sábado antes de domingo, se for o caso. */
export function emOrdem(slots: WeeklySlot[]): WeeklySlot[] {
  const primeiro = primeiroDiaDaPerna([...new Set(slots.map((s) => s.weekday))]) ?? 0;
  const lugar = (s: WeeklySlot) => (s.weekday - primeiro + 7) % 7;
  return [...slots].sort((a, b) => lugar(a) - lugar(b) || a.from.localeCompare(b.from));
}

export const diasEmPalavras = (slots: WeeklySlot[]) =>
  emOrdem(slots)
    .map((s) => `${WEEKDAYS_PT[s.weekday]} ${horarioEmPalavras(s)}`)
    .join(" ou ");

/** Um pedaço da semana, de domingo 0h (0) a sábado 24h (1). */
export interface Faixa {
  inicio: number;
  fim: number;
}
const HORAS = 168;

export function faixasDe(slots: WeeklySlot[]): Faixa[] {
  const h = (dia: number, hm: string) =>
    dia * 24 + (hm === FIM ? 24 : Number(hm.slice(0, 2)) + Number(hm.slice(3)) / 60);
  const faixas: Faixa[] = [];
  for (const [a, b] of slots
    .map((s) => [h(s.weekday, s.from), h(s.weekday, s.to)])
    .sort((x, y) => x[0] - y[0])) {
    const ultima = faixas.at(-1);
    if (ultima && a / HORAS <= ultima.fim) ultima.fim = Math.max(ultima.fim, b / HORAS);
    else faixas.push({ inicio: a / HORAS, fim: b / HORAS });
  }
  return faixas;
}

/** O tempo fora de casa; null se a volta vem antes da ida na semana. */
export function estadia(ida: Faixa[], volta: Faixa[]): Faixa | null {
  const inicio = ida.at(-1)?.fim;
  const fim = volta[0]?.inicio;
  return inicio !== undefined && fim !== undefined && inicio < fim ? { inicio, fim } : null;
}

const hm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const aeroporto = z.string().trim().toUpperCase();
const sentido = z.object({
  origin: aeroporto,
  destination: aeroporto,
  slots: z.array(z.object({ weekday: z.number().int().min(0).max(6), from: hm, to: hm })).max(14),
});
const formulario = z.object({
  ida: sentido,
  volta: sentido,
  teto: z.string(),
  aceita: z.string(),
  airlines: z.array(z.string().regex(/^[A-Z0-9]{2}$/)).max(10),
  allow_connections: z.boolean(),
});

const EM_SEGUIDA = ["No", "Na", "Na", "Na", "Na", "Na", "No"] as const;

function erroDoSentido(nome: "ida" | "volta", s: SentidoDaRotina): string | null {
  if (!s.slots.length) return `Escolha pelo menos um dia para a ${nome}.`;
  const torto = s.slots.find((x) => x.from >= x.to);
  if (torto)
    return `${EM_SEGUIDA[torto.weekday]} ${WEEKDAYS_PT[torto.weekday]} da ${nome}, o horário termina antes de começar.`;
  if (![s.origin, s.destination].every(isKnownAirport))
    return `Confira o aeroporto da ${nome}: use o código de 3 letras, como SDU.`;
  return null;
}

/** O formulário, conferido; o que não dá para entender volta como mensagem. */
export function lerRotina(
  bruto: unknown,
  homeCity: string,
): { rotina: DaRotina } | { error: string } {
  const lido = formulario.safeParse(bruto);
  if (!lido.success) return { error: "Dados inválidos." };
  const { ida, volta, teto, aceita, ...resto } = lido.data;
  const error = erroDoSentido("ida", ida) ?? erroDoSentido("volta", volta);
  if (error) return { error };
  const casa = cidadeDoTrecho(homeCity);
  if (cidadeDe(ida.origin) !== casa)
    return { error: `A ida precisa sair de ${homeCity}, onde você mora.` };
  if (cidadeDe(volta.destination) !== casa)
    return { error: `A volta precisa chegar em ${homeCity}, onde você mora.` };
  if (cidadeDe(ida.destination) === casa)
    return { error: `A ida precisa chegar em outra cidade, fora de ${homeCity}.` };
  if (cidadeDe(volta.origin) !== cidadeDe(ida.destination))
    return { error: "A volta precisa sair da cidade aonde a ida chega." };
  const t = parseMoney(teto);
  if (!t.ok) return { error: `Teto: ${t.message}` };
  if (!t.cents) return { error: "Diga o teto por passagem." };
  const a = parseMoney(aceita);
  if (!a.ok) return { error: `Aceita até: ${a.message}` };
  const ate = a.cents ?? t.cents;
  if (ate < t.cents) return { error: "O “aceita até” não pode ser menor que o teto." };
  return { rotina: { ida, volta, teto_cents: t.cents, margem_cents: ate - t.cents, ...resto } };
}
