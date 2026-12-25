/**
 * A janela do avião: o céu da tela do dia do voo em miniatura, para cada viagem de uma
 * lista. Mesma cidade e mesma luz do céu grande (`ceu.ts`), com um desenho mais simples,
 * que se lê em 40 px. As cores são as mesmas variáveis de CSS.
 */
import { cidadeDe } from "@/lib/prices/resolvidas";
import { ceuDe, type Ceu } from "./ceu";

const quadro = (dentro: string) =>
  `<svg viewBox="0 0 40 52" width="100%" height="100%" aria-hidden="true" focusable="false"><path d="M8 9h.01M31 7h.01M20 13h.01M34 18h.01M6 21h.01" stroke="#fff" stroke-width="1.4" stroke-linecap="round" style="opacity:var(--estrelas)"/><circle r="4.2" style="fill:var(--astro);transform:translate(var(--sol-x),var(--sol-y))"/>${dentro}</svg>`;

/** O Pão de Açúcar, o Morro da Urca e o fio do bondinho. */
const RIO = quadro(
  '<path d="M0 36C5 31 10 33 16 34 24 35 32 31 40 33V52H0Z" style="fill:var(--longe)"/><path d="M1 46C5 37 12 35 17 40L20 46Z" style="fill:var(--meio)"/><path d="M16 46C19 36 20 25 25.5 22 30 20 33 25 34.5 32 35.5 38 37 42 40 46Z" style="fill:var(--escuro)"/><path d="M10 37 25 22.5" stroke-width=".8" style="stroke:var(--cabo)"/><path d="M0 45h40v7H0z" style="fill:var(--agua)"/><path d="M5 48.5h9M20 49.5h13" stroke-width=".9" style="stroke:var(--brilho)"/>',
);

/** A Ponte Estaiada na frente dos prédios. */
const SAO_PAULO = quadro(
  '<path d="M0 45V31h5v-5h5v7h4v-10h5v13h4V28h6v6h4V25h5v20z" style="fill:var(--longe)"/><path d="M2 34h.01M7.5 30h.01M16.5 27h.01M16.5 31h.01M26 32h.01M37 30h.01M37 35h.01" stroke-width="1.6" stroke-linecap="round" style="stroke:var(--janela);opacity:var(--acesas)"/><path d="M20 20 5 42M20 24 10 42M20 28 15 42M20 20 35 42M20 24 30 42M20 28 25 42" stroke-width=".7" style="stroke:var(--fio-da-ponte)"/><path d="M15.5 46 18.8 31 16 17h2l2 11 2-11h2l-2.8 14 3.3 15h-2.2L20 34l-2.3 12zM0 41.5h40v2.2H0z" style="fill:var(--escuro)"/><path d="M0 45h40v7H0z" style="fill:var(--agua)"/><path d="M4 48.5h12M23 49.5h11" stroke-width=".9" style="stroke:var(--brilho)"/>',
);

/** As outras cidades: morros, a torre de controle e a pista. */
const OUTRA = quadro(
  '<path d="M0 34C7 28 14 33 21 30 28 27 34 32 40 29V52H0Z" style="fill:var(--longe)"/><path d="M0 41C9 35 18 40 26 38 32 36 36 38 40 37V52H0Z" style="fill:var(--meio)"/><path d="M25.5 46V28h4v18zM22.5 22h10l-1.5 6h-7zM27 22v-5h1v5z" style="fill:var(--escuro)"/><path d="M24.2 24h6.6l-.6 2h-5.4z" style="fill:var(--janela)"/><path d="M0 45h40v7H0z" style="fill:var(--agua)"/><path d="M0 48.5h40" stroke-width="1" stroke-dasharray="6 4" style="stroke:var(--brilho)"/>',
);

export const JANELAS: Record<string, string> = { rio: RIO, "sao-paulo": SAO_PAULO, outra: OUTRA };

/** A cena, a luz e o lugar do sol dentro da janela (40 por 52). */
export function janelaDe(origem: string, hora: string): Ceu {
  const ceu = ceuDe(origem, hora);
  if (ceu.luz === "noite") return { ...ceu, x: 9, y: 13 };
  // O mesmo caminho do sol do céu grande: de 292 a 368 na horizontal, de 40 a 128 na vertical.
  return {
    ...ceu,
    x: Math.round(8 + ((ceu.x - 292) / 76) * 22),
    y: Math.round(10 + ((ceu.y - 40) / 88) * 18),
  };
}

const CURTO: Record<string, string> = { "Rio de Janeiro": "Rio" };

/** "Rio", "São Paulo", "Salvador"; o aeroporto desconhecido fica com o código. */
export function cidadeCurta(iata: string): string {
  const cidade = cidadeDe(iata);
  return CURTO[cidade] ?? cidade;
}
