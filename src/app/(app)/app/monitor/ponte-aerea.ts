import { PONTE_AEREA } from "@/lib/prices/rule";
import type { MonitorRule } from "@/lib/prices/types";

type Monitor = { origin: string; destination: string; rule: MonitorRule };

const janelas = (rule: MonitorRule) =>
  rule.kind === "weekly"
    ? rule.slots
        .map((s) => `${s.weekday} ${s.from} ${s.to}`)
        .sort()
        .join("|")
    : null;

function existe(monitores: readonly Monitor[], sentido: Monitor) {
  const alvo = janelas(sentido.rule);
  return monitores.some(
    (m) =>
      m.origin === sentido.origin &&
      m.destination === sentido.destination &&
      janelas(m.rule) === alvo,
  );
}

/**
 * Já existem os dois monitores que o atalho "Ponte aérea semanal" cria (M4 da auditoria de
 * telas)? Mesma rota e mesmas janelas, em qualquer ordem; pausado também conta, porque o
 * atalho criaria um igual.
 */
export function temPonteAerea(monitores: readonly Monitor[]): boolean {
  return existe(monitores, PONTE_AEREA.rioSp) && existe(monitores, PONTE_AEREA.spRio);
}
