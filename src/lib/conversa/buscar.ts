/** As viagens que não cabem no contexto: já feitas, remarcadas e canceladas. Lógica pura. */
import type { FlightRow } from "@/lib/trips/draft";
import { partidaLocal, viagemParaAIA, type Contexto } from "./contexto";
import type { PedidoDeBusca } from "./schema";

const MAX_ACHADAS = 30;
const DIA = /^\d{4}-\d{2}-\d{2}$/;

const SITUACOES = { active: "valendo", cancelled: "cancelada", rebooked: "remarcada" } as const;

export function buscarViagens(p: PedidoDeBusca, c: Contexto): object {
  if (!DIA.test(p.de) || !DIA.test(p.ate) || p.de > p.ate)
    return { erro: "de e ate são dias YYYY-MM-DD, o primeiro antes do último." };
  const serve = (f: FlightRow) => {
    const dia = partidaLocal(f).slice(0, 10);
    // A remarcada também não vale mais: o voo novo é outra viagem.
    const valendo = (c.passagens.get(f.booking_id)?.status ?? "active") === "active";
    return (
      dia >= p.de &&
      dia <= p.ate &&
      (p.situacao === "todas" || valendo === (p.situacao === "valendo"))
    );
  };
  const achadas = [
    ...c.viagens.map((f, i) => ({ f, codigo: `v${i + 1}` })),
    ...c.historico.map((f, i) => ({ f, codigo: `h${i + 1}` })),
  ]
    .filter(({ f }) => serve(f))
    .sort((a, b) => a.f.departs_at.localeCompare(b.f.departs_at));
  return {
    total: achadas.length,
    // Demais para a resposta: ficam as mais recentes.
    viagens: achadas.slice(-MAX_ACHADAS).map(({ f, codigo }) => ({
      codigo,
      ...viagemParaAIA(f),
      ja_saiu: Date.parse(f.departs_at) <= Date.parse(c.now),
      situacao: SITUACOES[c.passagens.get(f.booking_id)?.status ?? "active"],
    })),
  };
}
