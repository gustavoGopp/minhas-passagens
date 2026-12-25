/**
 * O que fazer com o dinheiro e com o resto da compra quando a pessoa não vai usar um trecho
 * (exemplos 18 e 19 da tabela aprovada em 25/12/2026). Resolução 400 da ANAC, art. 19:
 * faltar à ida não cancela a volta doméstica se a pessoa avisar a companhia até a hora
 * original da ida. O app só lembra: quem fala com a companhia é a pessoa. Lógica pura.
 */
import { airportTimeZone } from "@/lib/airports";
import { ddmm } from "@/lib/semanas/textos";
import { airlineName, isBus } from "@/lib/trips/airlines";
import { DEFAULT_TZ, type FlightRow } from "@/lib/trips/draft";
import { emUso } from "@/lib/trips/sem-uso";
import { utcToLocal } from "@/lib/trips/time";
import { horaCurta } from "./desistencia";
import { ehInternacional } from "./direitos";

const local = (f: FlightRow) => utcToLocal(f.departs_at, airportTimeZone(f.origin) ?? DEFAULT_TZ);

export function conselhosDoNaoUso(input: {
  f: FlightRow;
  /** Todos os trechos da mesma passagem. */
  daPassagem: FlightRow[];
  now: string;
}): string[] {
  const { f, daPassagem, now } = input;
  if (Date.parse(f.departs_at) <= Date.parse(now)) return [];
  if (isBus(f.airline))
    return [
      "Cancele o ônibus com quem vendeu antes da saída: costuma dar reembolso. Depois me diga “cancelei”.",
    ];
  const [depois] = daPassagem
    .filter((x) => emUso(x) && Date.parse(x.departs_at) > Date.parse(f.departs_at))
    .sort((a, b) => a.departs_at.localeCompare(b.departs_at));
  if (!depois) return [];
  const volta = depois.origin === f.destination && depois.destination === f.origin;
  const [resto, este] = volta ? ["a volta", "à ida"] : ["o trecho", "a este"];
  const sai = local(f);
  const ate = `${ddmm(sai)}, ${horaCurta(sai.slice(11, 16))}`;
  const risco = `A ${airlineName(f.airline)} pode cancelar ${resto} de ${ddmm(local(depois))} se você faltar ${este}.`;
  return [
    daPassagem.some(ehInternacional)
      ? `${risco} Fale com a companhia antes de ${ate}: em viagem para fora do Brasil, avisar pode não bastar.`
      : `${risco} Avise a companhia até ${ate}, que você vai usar ${resto}.`,
  ];
}
