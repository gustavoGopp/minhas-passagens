import { MAX_ATTEMPTS } from "./delivery";

/**
 * Situação de cada aviso já enviado, na tela Notificações (visual A3): por onde
 * chegou, ou o que houve. Sempre com palavra; o ícone e a cor vêm do tom.
 */

export interface SituacaoDoAviso {
  palavra: string;
  tom: "ok" | "pendente" | "problema";
}

const POR_ONDE: Record<string, string> = {
  telegram: "pelo Telegram",
  push: "no celular",
  email: "por e-mail",
};

/** ["a", "b", "c"] → "a, b e c". */
function emLista(itens: string[]) {
  return itens.length < 2 ? itens.join("") : `${itens.slice(0, -1).join(", ")} e ${itens.at(-1)}`;
}

export function situacaoDoAviso(l: {
  status: "sent" | "failed" | "sending";
  attempts: number;
  channels: string[];
}): SituacaoDoAviso {
  // Anotado antes de sair e sem resultado: pode ter chegado ou não.
  if (l.status === "sending") return { palavra: "Envio não confirmado", tom: "pendente" };
  if (l.status === "sent") {
    const onde = emLista(l.channels.map((c) => POR_ONDE[c] ?? c));
    return { palavra: onde ? `Entregue ${onde}` : "Entregue", tom: "ok" };
  }
  if (l.attempts >= MAX_ATTEMPTS)
    return { palavra: `Não entregue depois de ${l.attempts} tentativas`, tom: "problema" };
  return {
    palavra: `Falhou, o app tenta de novo (${l.attempts}ª tentativa)`,
    tom: "pendente",
  };
}

const FORMATO = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "America/Sao_Paulo",
});

/** "02/12/2026 às 07:30", no horário de Brasília. */
export function quandoFoiAvisado(iso: string): string {
  const p = Object.fromEntries(FORMATO.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.day}/${p.month}/${p.year} às ${p.hour}:${p.minute}`;
}
