import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AvisoDoEndereco } from "@/components/aviso-do-endereco";
import { Esperando, Voltar } from "@/components/ui";
import { lerTrecho } from "@/lib/semanas/trecho";
import { DetalheDoMonitor } from "../../monitor/_detalhe/detalhe";
import { EditarMonitor } from "../../monitor/_detalhe/editar";
import { TrechoDaRotina } from "./trecho-da-rotina";

export const metadata = { title: "Trecho" };

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/**
 * Um trecho que falta comprar: o da rotina, pelo sentido e pelo dia (`ida-2027-01-10`), ou
 * uma busca de preço fora dela, pelo id.
 */
export default function TrechoPage(props: Props) {
  return (
    <main className="flex flex-col gap-6">
      <Suspense fallback={<Esperando />}>
        <Trecho {...props} />
      </Suspense>
    </main>
  );
}

async function Trecho({ params, searchParams }: Props) {
  const [{ id }, { editar }] = await Promise.all([params, searchParams]);
  const trecho = lerTrecho(id);
  if (!trecho && !/^[0-9a-f-]{36}$/i.test(id)) notFound();
  if (!trecho && editar) return <EditarMonitor id={id} />;
  return (
    <>
      <Voltar solto href="/app/viagens">
        Viagens
      </Voltar>
      <AvisoDoEndereco busca={searchParams} tipo="monitor" parametro="salvo" />
      {trecho ? <TrechoDaRotina {...trecho} /> : <DetalheDoMonitor id={id} />}
    </>
  );
}
