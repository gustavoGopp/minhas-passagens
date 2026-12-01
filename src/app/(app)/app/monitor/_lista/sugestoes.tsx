import Link from "next/link";
import type { ReactNode } from "react";
import { SectionTitle } from "@/components/ui";
import { monitorarTodosAction } from "../actions";
import { Icone, type DESENHO } from "./icone";

const linha =
  "hover:bg-fundo-sutil grid min-h-12 w-full grid-cols-[1.25rem_minmax(0,1fr)_auto] items-start gap-x-3 py-3 text-left";

/** Conteúdo comum das linhas de sugestão: ícone, texto, apoio e a ação à direita. */
function Conteudo({
  desenho,
  texto,
  apoio,
  acao,
}: {
  desenho: keyof typeof DESENHO;
  texto: string;
  apoio: ReactNode;
  acao: string;
}) {
  return (
    <>
      <Icone desenho={desenho} className="text-apagado mt-0.5" />
      <span className="flex flex-col gap-0.5">
        <span className="text-texto-forte">{texto}</span>
        <span className="text-apagado text-sm">{apoio}</span>
      </span>
      <span className="text-apagado text-sm whitespace-nowrap">
        {acao} <span aria-hidden>›</span>
      </span>
    </>
  );
}

/**
 * "Sugestão": a fonte de preços sem chave e "Feriadões sem monitor" (pedido do dono:
 * monitorar todos de cara, sem esperar o feriadão chegar perto). A linha inteira é o toque.
 */
export function Sugestoes({
  semChave,
  feriadoes,
}: {
  semChave: boolean;
  /** Próximos feriadões em texto, quando a sugestão aparece. */
  feriadoes: string | null;
}) {
  if (!semChave && feriadoes == null) return null;
  return (
    <section aria-labelledby="sugestao" className="flex flex-col gap-2">
      <SectionTitle id="sugestao">Sugestão</SectionTitle>
      <ul className="divide-linha border-linha flex flex-col divide-y border-y">
        {semChave ? (
          <li>
            <Link href="/app/integracoes" className={linha}>
              <Conteudo
                desenho="problema"
                texto="Falta a chave da fonte de preços"
                apoio="O monitor usa o Travelpayouts, gratuito. Crie a conta e cole a chave em Integrações."
                acao="Configurar"
              />
            </Link>
          </li>
        ) : null}
        {feriadoes != null ? (
          <li>
            <form action={monitorarTodosAction}>
              <button type="submit" className={linha}>
                <Conteudo
                  desenho="calendario"
                  texto="Feriadões sem monitor"
                  apoio={`Cria um monitor de ida e um de volta para os feriadões dos próximos 12 meses. ${feriadoes}`}
                  acao="Monitorar todos"
                />
              </button>
            </form>
          </li>
        ) : null}
      </ul>
    </section>
  );
}
