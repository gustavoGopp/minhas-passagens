import { Suspense } from "react";
import { avisoDeSalvo } from "@/lib/aviso-salvo";
import { AvisoSalvo } from "./aviso-salvo";

type Busca = Promise<Record<string, string | string[] | undefined>>;

async function Aviso({
  busca,
  tipo,
  parametro,
}: {
  busca: Busca;
  tipo: Parameters<typeof avisoDeSalvo>[0];
  parametro: string;
}) {
  const texto = avisoDeSalvo(tipo, (await busca)[parametro]);
  return texto ? <AvisoSalvo texto={texto} parametro={parametro} /> : null;
}

/** O aviso de "salvo" que veio no endereço (`?salvo=1`), validado; nada se não veio. */
export function AvisoDoEndereco(props: {
  busca: Busca;
  tipo: Parameters<typeof avisoDeSalvo>[0];
  parametro: string;
}) {
  return (
    <Suspense fallback={null}>
      <Aviso {...props} />
    </Suspense>
  );
}
