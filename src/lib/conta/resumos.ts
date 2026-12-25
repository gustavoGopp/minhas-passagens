/** As situações que a tela Mais mostra ao lado de cada ajuste, e a barra do silêncio. Lógica pura. */
import type { Situacao } from "@/lib/integrations/situacao";
import { PRICE_PROVIDERS } from "@/lib/prices/types";

interface Canais {
  telegram: boolean;
  push: boolean;
  email: boolean;
}

const lista = new Intl.ListFormat("pt-BR");

/** Por onde os avisos chegam: só o canal ligado pela pessoa e que pode entregar. */
export function resumoDosAvisos(ligados: Canais, podem: Canais): Situacao {
  const nomes = [
    ligados.telegram && podem.telegram && "Telegram",
    ligados.push && podem.push && "celular",
    ligados.email && podem.email && "e-mail",
  ].filter((n) => typeof n === "string");
  return nomes.length
    ? { tom: "ok", palavra: `Chegam por ${lista.format(nomes)}` }
    : { tom: "problema", palavra: "Nenhum aviso chega agora" };
}

/** O problema primeiro; sem nenhum, o que ainda falta conectar. */
export function resumoDasIntegracoes(
  gmail: { status: "active" | "expired" } | null,
  chaves: { provider: string; status: "active" | "invalid" }[],
): Situacao {
  if (gmail?.status === "expired") return { tom: "problema", palavra: "O acesso ao Gmail expirou" };
  const ruins = chaves.filter((c) => c.status === "invalid").length;
  if (ruins)
    return {
      tom: "problema",
      palavra: ruins === 1 ? "Uma chave não funciona" : `${ruins} chaves não funcionam`,
    };
  const tem = (...nomes: readonly string[]) => chaves.some((c) => nomes.includes(c.provider));
  if (!gmail) return { tom: "neutro", palavra: "Gmail não conectado" };
  if (!tem("anthropic")) return { tom: "neutro", palavra: "Falta a chave da Anthropic" };
  if (!tem(...PRICE_PROVIDERS))
    return { tom: "neutro", palavra: "Falta a chave da fonte de preços" };
  return { tom: "ok", palavra: "Tudo conectado" };
}

/** "23h", "7h30". */
export function horaCurta(hora: string): string {
  const [h, m] = hora.split(":");
  return `${Number(h)}h${m === "00" ? "" : m}`;
}

/** Os pedaços do dia (de 0 a 1) em que os avisos esperam; vazio sem as duas horas ou se iguais. */
export function faixasDoSilencio(inicio: string, fim: string): { inicio: number; fim: number }[] {
  const parte = (t: string) => {
    const m = /^(\d{2}):(\d{2})/.exec(t);
    return m ? (Number(m[1]) + Number(m[2]) / 60) / 24 : null;
  };
  const [a, b] = [parte(inicio), parte(fim)];
  if (a == null || b == null || a === b) return [];
  if (a < b) return [{ inicio: a, fim: b }];
  return [
    { inicio: 0, fim: b },
    { inicio: a, fim: 1 },
  ].filter((f) => f.fim > f.inicio);
}
