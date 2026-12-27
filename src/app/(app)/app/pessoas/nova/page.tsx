import { Suspense } from "react";
import { Esperando, Voltar } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { sugestoesDeAeroporto } from "@/lib/pessoas/busca";
import { listarBuscas } from "@/lib/pessoas/repo";
import { FormularioDeBusca } from "../_partes/formulario";

export const metadata = { title: "Nova busca" };

export default function NovaBuscaPage() {
  return (
    <main className="flex flex-col gap-6">
      <Voltar solto href="/app/pessoas">
        Pessoas
      </Voltar>
      <h1 className="font-placa text-3xl font-bold">Nova busca</h1>
      <Suspense fallback={<Esperando />}>
        <Formulario />
      </Suspense>
    </main>
  );
}

async function Formulario() {
  const user = await getCurrentUser();
  const buscas = await listarBuscas(user.id);
  return (
    <FormularioDeBusca
      nomes={[...new Set(buscas.map((b) => b.para))]}
      aeroportos={sugestoesDeAeroporto()}
    />
  );
}
