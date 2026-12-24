export const AIRLINES = [
  { code: "AD", name: "Azul" },
  { code: "G3", name: "Gol" },
  { code: "LA", name: "LATAM" },
  { code: "OTHER", name: "Outra" },
] as const;

export type AirlineCode = (typeof AIRLINES)[number]["code"];

/**
 * Passagem de ônibus: o trecho leva este código no lugar da companhia aérea.
 * Um código só, para o tipo nunca discordar da companhia.
 */
export const BUS = "BUS";

/** Ônibus sem chegada informada: 6h30 (Rio–São Paulo), nos alertas e no calendário do celular. */
export const DURACAO_DO_ONIBUS_MIN = 390;

export function isBus(code: string): boolean {
  return code === BUS;
}

export function airlineName(code: string): string {
  if (isBus(code)) return "Ônibus";
  return AIRLINES.find((a) => a.code === code)?.name ?? code;
}

export const CHANNELS = [
  { code: "airline", name: "Site/app da companhia" },
  { code: "agency", name: "Agência online" },
  { code: "miles", name: "Milhas" },
  { code: "corporate", name: "Corporativo" },
] as const;

export type Channel = (typeof CHANNELS)[number]["code"];
