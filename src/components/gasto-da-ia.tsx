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
    <div
      aria-label="Gasto com a leitura por IA"
      className="text-apagado flex flex-col gap-0.5 text-sm"
    >
      <p>
        {g.leituras === 0 ? (
          "Nenhuma leitura com IA nos últimos 30 dias."
        ) : (
          <>
            Últimos 30 dias: {g.leituras} {g.leituras === 1 ? "leitura" : "leituras"}
            {g.comReforco ? `, ${g.comReforco} com o modelo de reforço` : ""}, gasto real de{" "}
            <span className="text-texto-forte">{formatUsd(g.realUsd)}</span> (a estimativa seria{" "}
            {formatUsd(g.estimadoUsd)}).
          </>
        )}
      </p>
      <p>
        Hoje: {g.hoje} de {TETO_DIARIO_EXTRACOES} leituras automáticas e envios de print, PDF ou
        texto. A busca completa que você confirma não entra nessa conta.
      </p>
    </div>
  );
}
