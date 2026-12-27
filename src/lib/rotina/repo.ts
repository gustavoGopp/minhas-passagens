import "server-only";
import { listMonitors, saveMonitor, setMonitorActive } from "@/lib/prices/repo";
import { monitorInputSchema } from "@/lib/prices/schema";
import { planoDaRotina, type DaRotina } from "./rotina";

/**
 * Grava a rotina. Primeiro os dois monitores dela; só depois sai o que ficou repetido: se
 * uma gravação falhar no meio, sobra busca repetida, nunca semana sem ninguém olhando.
 */
export async function salvarRotina(
  userId: string,
  p: { rotina: DaRotina; homeCity: string; timeZone: string; today: string },
): Promise<void> {
  const monitores = await listMonitors(userId);
  const plano = planoDaRotina({ ...p, monitores });
  const encurtados = plano.encurtar.flatMap(({ id, rule }) => {
    const m = monitores.find((x) => x.id === id);
    return m ? [{ id, input: { ...m, name: m.name ?? "", rule } }] : [];
  });
  // Tudo conferido antes da primeira gravação.
  const gravar = [plano.ida, plano.volta, ...encurtados].map(({ id, input }) => ({
    id,
    input: monitorInputSchema.parse(input),
  }));
  for (const { id, input } of gravar) await saveMonitor(userId, input, p.timeZone, id);
  for (const id of plano.desligar) await setMonitorActive(userId, id, false);
}
