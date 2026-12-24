import { diaEHora, ultimaChecagemEmPalavras } from "@/lib/prices/detalhe";
import { utcToLocal } from "@/lib/trips/time";

interface ChecagemComPreco {
  checked_at: string;
  dates_matched: number;
  target_dates: number;
}

function quando(iso: string, timeZone: string): string {
  const local = utcToLocal(iso, timeZone);
  return diaEHora(local.slice(0, 10), local.slice(11, 16));
}

/**
 * A frase de "Preços agora" na tela do monitor (M5 da auditoria de telas). Quando a última
 * checagem falhou, diz quando e que não há preço novo; se há preços de antes, diz de quando são.
 */
export function precosAgoraEmPalavras(
  e: {
    falhou: boolean;
    checadoEm: string | null;
    ultimaComPreco: ChecagemComPreco | null;
    /** Os preços da última checagem são só de voos que já saíram: não há o que listar. */
    jaPartiram?: boolean;
  },
  timeZone: string,
): string {
  if (!e.falhou) {
    if (!e.ultimaComPreco) return "Ainda não houve checagem.";
    const ultima = ultimaChecagemEmPalavras(e.ultimaComPreco, timeZone);
    return e.jaPartiram ? `${ultima} Esses voos já partiram.` : ultima;
  }
  const falha = e.checadoEm
    ? `A última checagem, em ${quando(e.checadoEm, timeZone)}, falhou. Nenhum preço novo.`
    : "A última checagem falhou. Nenhum preço novo.";
  if (!e.ultimaComPreco || e.jaPartiram) return falha;
  return `${falha} Os preços abaixo são da checagem de ${quando(e.ultimaComPreco.checked_at, timeZone)}.`;
}
