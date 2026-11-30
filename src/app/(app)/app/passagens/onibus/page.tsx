import Link from "next/link";
import { EXEMPLO_DE_LINHA, MAX_LINHAS } from "@/lib/trips/colar";
import { ListaDeOnibusForm } from "./lista-form";

export const metadata = { title: "Lista de ônibus" };

export default function ListaDeOnibusPage() {
  return (
    <main className="flex flex-col gap-4">
      <Link
        href="/app/passagens/nova"
        className="text-sm text-zinc-600 underline underline-offset-4 dark:text-zinc-400"
      >
        ← Nova passagem
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight">Lista de ônibus</h1>
      <div className="flex flex-col gap-2 text-sm text-zinc-700 dark:text-zinc-300">
        <p>
          Cole várias passagens de ônibus de uma vez, uma por linha (até {MAX_LINHAS}). Cada linha
          tem data e hora, aeroportos de referência, pontos de embarque e desembarque e, se quiser,
          o código da reserva e a empresa:
        </p>
        <p className="rounded-lg bg-zinc-100 p-3 font-mono text-xs break-words dark:bg-zinc-900">
          {EXEMPLO_DE_LINHA}
        </p>
        <p>
          O aeroporto é o que você usaria nessa viagem (ex.: SDU para o Rio, CGH para São Paulo): é
          por ele que o monitor de preços compara o ônibus com os voos. A leitura não usa IA e não
          custa nada.
        </p>
      </div>
      <ListaDeOnibusForm />
    </main>
  );
}
