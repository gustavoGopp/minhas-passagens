import { BUS, isBus } from "./airlines";
import { draftSchema, rowsFromDraft, type BookingDraft, type FlightRow } from "./draft";

/**
 * Lista colada de passagens de ônibus: uma por linha, sem IA.
 *
 *   14/01/2027 22:50 | CGH > SDU | Barra Funda > Leblon | CODIGO | Empresa
 *
 * Data com ano, aeroporto de referência de cada cidade, ponto de embarque e de
 * desembarque; código da reserva e empresa são opcionais. Um erro em qualquer
 * linha recusa a lista inteira, com o número da linha: nada é gravado pela metade.
 */
export const MAX_LINHAS = 30;
export const EXEMPLO_DE_LINHA =
  "14/01/2027 22:50 | CGH > SDU | Barra Funda > Leblon | ABC123 | Buser";

export interface ErroDeLinha {
  /** Número da linha no texto colado (começa em 1); 0 quando o erro é da lista toda. */
  linha: number;
  mensagem: string;
}

const QUANDO = /^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})$/;

function par(texto: string): [string, string] | null {
  const partes = texto.split(">").map((s) => s.trim());
  return partes.length === 2 && partes[0] && partes[1] ? [partes[0], partes[1]] : null;
}

function lerLinha(texto: string, hoje: string): BookingDraft | string {
  const partes = texto.split("|").map((s) => s.trim());
  if (partes.length < 3 || partes.length > 5)
    return `Esperava de 3 partes a 5 partes separadas por "|", como em: ${EXEMPLO_DE_LINHA}`;
  const [quando, rota, pontos, codigo = "", empresa = ""] = partes;
  const m = QUANDO.exec(quando);
  if (!m) return "Use data com dia, mês e ano e a hora, como 14/01/2027 22:50";
  const partida = `${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}`;
  const aeroportos = par(rota);
  if (!aeroportos) return "Escreva a rota como CGH > SDU (código de 3 letras do aeroporto)";
  const lugares = par(pontos);
  if (!lugares) return "Escreva os pontos como embarque > desembarque (ex.: Barra Funda > Leblon)";
  if (!/^[A-Za-z0-9]{0,20}$/.test(codigo))
    return "O código da reserva tem só letras e números, até 20";
  if (partida.slice(0, 10) < hoje) return "Esta data já passou. Confira o ano.";

  const rascunho: BookingDraft = {
    locator: codigo.toUpperCase(),
    airline: BUS,
    seller: empresa,
    channel: "airline",
    amount: "",
    currency: "BRL",
    miles: "",
    taxes: "",
    purchased_on: "",
    tag: "personal",
    status: "active",
    source: "text",
    notes: "",
    legs: [
      {
        airline: BUS,
        flight_number: "",
        origin: aeroportos[0].toUpperCase(),
        destination: aeroportos[1].toUpperCase(),
        origin_place: lugares[0],
        destination_place: lugares[1],
        departure_local: partida,
        arrival_local: "",
        passenger: "",
      },
    ],
  };
  // As mesmas regras do formulário (data que existe, aeroporto conhecido, origem ≠ destino).
  const conferido = draftSchema.safeParse(rascunho);
  if (!conferido.success) return conferido.error.issues[0]?.message ?? "Linha inválida";
  return rascunho;
}

const chave = (d: BookingDraft) =>
  `${d.legs[0].origin}>${d.legs[0].destination}@${d.legs[0].departure_local}`;

export function lerListaDeOnibus(
  texto: string,
  /** Dia de hoje ("YYYY-MM-DD"): data no passado é recusada (quase sempre é o ano errado). */
  hoje: string,
): { rascunhos: BookingDraft[]; erros: ErroDeLinha[] } {
  const rascunhos: BookingDraft[] = [];
  const erros: ErroDeLinha[] = [];
  const vistas = new Set<string>();
  texto.split(/\r?\n/).forEach((bruta, i) => {
    const linha = bruta.trim();
    if (!linha || linha.startsWith("#")) return;
    const r = lerLinha(linha, hoje);
    if (typeof r === "string") return void erros.push({ linha: i + 1, mensagem: r });
    if (vistas.has(chave(r)))
      return void erros.push({ linha: i + 1, mensagem: "Viagem repetida na lista" });
    vistas.add(chave(r));
    rascunhos.push(r);
  });
  if (!erros.length && !rascunhos.length)
    erros.push({ linha: 0, mensagem: `Cole pelo menos uma linha, como: ${EXEMPLO_DE_LINHA}` });
  if (!erros.length && rascunhos.length > MAX_LINHAS)
    erros.push({ linha: 0, mensagem: `No máximo ${MAX_LINHAS} passagens de cada vez` });
  return erros.length ? { rascunhos: [], erros } : { rascunhos, erros: [] };
}

/** O ônibus do rascunho já está cadastrado: mesma rota e mesma partida. */
export function jaCadastrada(
  d: BookingDraft,
  trechos: Pick<FlightRow, "airline" | "origin" | "destination" | "departs_at">[],
): boolean {
  const [novo] = rowsFromDraft(draftSchema.parse(d)).flights;
  return trechos.some(
    (f) =>
      isBus(f.airline) &&
      f.origin === novo.origin &&
      f.destination === novo.destination &&
      Date.parse(f.departs_at) === Date.parse(novo.departs_at),
  );
}
