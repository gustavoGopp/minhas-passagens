import { SectionTitle } from "@/components/ui";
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
    <section aria-labelledby="gasto-da-ia" className="flex flex-col gap-1">
      <SectionTitle id="gasto-da-ia">Leitura com IA: gasto real</SectionTitle>
      {g.leituras === 0 ? (
        <p className="text-texto-medio">Nenhuma leitura nos últimos 30 dias.</p>
      ) : (
        <p className="text-texto-medio">
          Últimos 30 dias: {g.leituras} {g.leituras === 1 ? "leitura" : "leituras"}
          {g.comReforco ? `, ${g.comReforco} com o modelo de reforço` : ""}. Gasto real{" "}
          <strong>{formatUsd(g.realUsd)}</strong>; a estimativa para o mesmo número seria{" "}
          {formatUsd(g.estimadoUsd)}.
        </p>
      )}
      <p className="text-apagado text-sm">
        Hoje: {g.hoje} de {TETO_DIARIO_EXTRACOES} leituras automáticas, envios de print, PDF ou
        texto e frases ditas ao app. A busca completa que você confirma não entra nessa conta.
      </p>
    </section>
  );
}
