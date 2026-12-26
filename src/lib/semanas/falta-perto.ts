/**
 * "Falta a ida de 14 ou 15/02": 7 dias antes de um trecho da rotina sem passagem, um aviso com o
 * menor preço, mesmo acima do teto. Um por semana de viagem, juntando ida e volta (exemplo 4 dos
 * 16 aprovados pelo dono em 26/12/2026, em `falta-perto.test.ts`). Lógica pura.
 */
import { diffDays } from "@/lib/holidays/dates";
import type { NotifyEvent } from "@/lib/notify/events";
import { DIAS_DO_VOO_PERTO } from "@/lib/notify/quando";
import { utcToLocal } from "@/lib/trips/time";
import type { Perna, Semana } from "./semanas";
import { datasOu, precoEmPalavras } from "./textos";
import { achadoDoTrecho, type Achado } from "./tudo-certo";

/** As checagens de preço saem das 7h às 7h24: o aviso espera o preço do dia. */
const HORA_DO_AVISO = "08:00";
export const estaNaHora = (now: string, timeZone: string) =>
  utcToLocal(now, timeZone).slice(11, 16) >= HORA_DO_AVISO;

type Falta = Extract<Perna, { tipo: "falta" }> & { qual: "ida" | "volta" };

const quantoFalta = (dias: number) =>
  dias <= 0 ? "É hoje." : dias === 1 ? "Falta 1 dia." : `Faltam ${dias} dias.`;

export function avisosDeFaltaPerto(input: {
  semanas: Semana[];
  /** Trechos lidos do e-mail que esperam a confirmação da pessoa. */
  achados: Achado[];
  /** Até quanto o monitor avisa, em centavos. */
  tetoDe: (monitorId: string) => number | null;
  now: string;
  timeZone: string;
}): NotifyEvent[] {
  const { now, timeZone } = input;
  const hoje = utcToLocal(now, timeZone).slice(0, 10);
  return input.semanas.flatMap((s): NotifyEvent[] => {
    const faltas = (["ida", "volta"] as const).flatMap((qual): Falta[] => {
      const p = s[qual];
      return p?.tipo === "falta" && !achadoDoTrecho(input.achados, p.trecho)
        ? [{ ...p, qual }]
        : [];
    });
    const [primeira] = faltas;
    if (!primeira) return [];
    const dias = diffDays(hoje, primeira.datas[0]);
    if (dias > DIAS_DO_VOO_PERTO) return [];

    const doPreco = ({ preco, monitorId }: Falta) => {
      if (!preco) return null;
      const teto = input.tetoDe(monitorId);
      const noTeto = teto === null ? "" : `, ${preco.cents <= teto ? "dentro" : "acima"} do teto`;
      return `${precoEmPalavras(preco, now, timeZone)}${noTeto}.`;
    };
    const semPreco = faltas.every((f) => !f.preco);
    const texto = semPreco
      ? " Ainda não vi preço nos seus horários."
      : ` O mais barato nos seus horários:${
          faltas.length === 1
            ? ` ${doPreco(primeira)}`
            : faltas
                .map(
                  (f) =>
                    `\n${f.qual === "ida" ? "Ida" : "Volta"}: ${doPreco(f) ?? "sem preço ainda."}`,
                )
                .join("")
        }`;
    const semana = `/app/semanas?dia=${primeira.datas[0]}`;
    return [
      {
        key: `falta:${s.inicio}`,
        title: `${faltas.length === 1 ? "Falta" : "Faltam"} ${faltas
          .map((f) => `a ${f.qual} de ${datasOu(f.datas)}`)
          .join(" e ")}`,
        body: `${quantoFalta(dias)}${texto}`,
        path: semana,
        urgent: false,
        botoes: [
          {
            rotulo: "Ver o voo",
            href: primeira.preco?.comprar ?? `/app/monitor/${primeira.monitorId}`,
          },
          { rotulo: "Não viajo", href: semana },
        ],
      },
    ];
  });
}
