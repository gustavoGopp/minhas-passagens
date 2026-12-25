import { bloco, SectionTitle } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { resumoDoGasto } from "@/lib/extract/consumo";
import { TETO_DIARIO_EXTRACOES } from "@/lib/extract/limites";
import { formatUsd } from "@/lib/mail/cost";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Gasto real da leitura com IA nos últimos 30 dias, ao lado do que a estimativa
 * diria para o mesmo número de leituras (P25). Lido pelo cliente da própria
 * pessoa: a tabela `extracoes` só mostra as linhas dela.
 */
export async function GastoDaIA() {
  const user = await getCurrentUser();
  const supabase = await createSupabaseServerClient();
  const g = await resumoDoGasto(supabase, user.id);
  return (
    <section aria-labelledby="gasto-da-ia" className="flex flex-col gap-2">
      <SectionTitle id="gasto-da-ia">Leitura com IA: gasto real</SectionTitle>
      <div className={`${bloco} flex flex-col gap-2`}>
        <p className="flex items-baseline gap-2">
          <span className="font-placa text-texto-forte text-4xl leading-none font-bold tabular-nums">
            {g.hoje}
          </span>{" "}
          <span className="text-texto-medio">de {TETO_DIARIO_EXTRACOES} leituras hoje</span>
        </p>
        <span aria-hidden className="bg-fundo-sutil block h-2 overflow-hidden rounded-full">
          <span
            className="bg-ceu-medio block h-full rounded-full"
            style={{ width: `${Math.min(100, (g.hoje / TETO_DIARIO_EXTRACOES) * 100)}%` }}
          />
        </span>
        {g.leituras === 0 ? (
          <p className="text-texto-medio">Nenhuma leitura nos últimos 30 dias.</p>
        ) : (
          <p className="text-texto-medio">
            Últimos 30 dias: {g.leituras} {g.leituras === 1 ? "leitura" : "leituras"}
            {g.comReforco
              ? `, mais ${g.comReforco} ${g.comReforco === 1 ? "chamada extra" : "chamadas extras"} para conferir ou consultar`
              : ""}
            . Gasto real <strong>{formatUsd(g.realUsd)}</strong>; a estimativa para o mesmo número
            seria {formatUsd(g.estimadoUsd)}.
          </p>
        )}
        <p className="text-apagado text-sm">
          Contam a leitura automática, os envios de print, PDF ou texto e as frases ditas ao app. A
          busca completa que você confirma não entra nessa conta.
        </p>
      </div>
    </section>
  );
}
