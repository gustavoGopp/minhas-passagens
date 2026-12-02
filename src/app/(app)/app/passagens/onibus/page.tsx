import { Voltar } from "@/components/ui";
import { EXEMPLO_DE_LINHA, MAX_LINHAS } from "@/lib/trips/colar";
import { ListaDeOnibusForm } from "./lista-form";

export const metadata = { title: "Lista de ônibus" };

/** Lista de ônibus (visual A3, docs/DESIGN.md): o exemplo, o campo e um botão cheio. */
export default function ListaDeOnibusPage() {
  return (
    <main className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <Voltar href="/app/passagens/nova">Nova passagem</Voltar>
        <h1 className="text-2xl font-semibold tracking-tight">Lista de ônibus</h1>
      </div>
      <div className="text-texto-medio flex flex-col gap-2">
        <p>
          Cole várias passagens de ônibus de uma vez, uma por linha (até {MAX_LINHAS}). Cada linha
          tem data e hora, aeroportos de referência, pontos de embarque e desembarque e, se quiser,
          o código da reserva e a empresa:
        </p>
        <p className="bg-fundo-sutil text-texto-forte rounded-lg p-3 text-sm break-words">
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
