/** O que o app lembra da conversa: as últimas falas, guardadas na tela da pessoa. Lógica pura. */
import { z } from "zod";
import { emTexto, type Bloco } from "./blocos";
import { planoEmLinhas, type Linha, type Plano } from "./plano-tipos";
import { FALAS_LEMBRADAS, MAX_FALA } from "./limites";

export const falaSchema = z.object({
  pessoa: z.string().max(MAX_FALA),
  /** O que o app respondeu, com os cartões em palavras e sem localizador. */
  app: z.string().max(MAX_FALA),
});
export type Fala = z.infer<typeof falaSchema>;
export const conversaSchema = z.array(falaSchema).max(FALAS_LEMBRADAS);

/** O cartão de confirmar uma compra traz o localizador num campo. */
const ehCodigo = (b: Bloco) => b.tipo === "campo" && b.nome === "Código";

const ESTADO: Record<Linha["estado"], string> = {
  feito: "feito",
  falhou: "não gravou",
  fora: "ficou sem fazer",
  incerto: "sem confirmação",
};

export function lembrar(
  conversa: Fala[],
  pessoa: string,
  r: {
    texto?: string;
    erro?: string;
    blocos?: Bloco[];
    confirmar?: unknown;
    plano?: Pick<Plano, "itens" | "duvidas" | "fora">;
    feitos?: { linhas: Linha[] };
  },
): Fala[] {
  const app = [
    r.erro ?? r.texto ?? "",
    ...(r.plano ? planoEmLinhas({ ...r.plano, blocos: [] }) : []),
    ...(r.feitos?.linhas ?? []).map((l) => `${l.titulo}: ${ESTADO[l.estado]}`),
    ...(r.blocos ?? []).filter((b) => !ehCodigo(b)).map((b) => emTexto(b, false)),
    r.confirmar ? "(à espera do toque em Confirmar)" : "",
    r.plano ? "(à espera do toque em Fazer)" : "",
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, MAX_FALA);
  return [...conversa, { pessoa: pessoa.slice(0, MAX_FALA), app }].slice(-FALAS_LEMBRADAS);
}
