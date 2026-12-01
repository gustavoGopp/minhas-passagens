import { desfazerFeriadoesAction } from "../actions";
import { Icone } from "./icone";

/** Confirmação depois de "Monitorar todos", com "Desfazer" (aceito pelo dono). */
export function FeriadoesCriados({ ids, nota }: { ids: string[]; nota: string | null }) {
  return (
    <div
      role="status"
      className="border-linha bg-superficie flex items-center gap-3 rounded-lg border px-3 py-2"
    >
      <Icone desenho="ok" className="text-sucesso" />
      <p className="text-texto-forte flex-1 text-sm">
        <span className="font-semibold">
          {ids.length} {ids.length === 1 ? "monitor criado" : "monitores criados"}
        </span>{" "}
        para os feriadões dos próximos 12 meses.{nota ? ` ${nota}` : ""}
      </p>
      <form action={desfazerFeriadoesAction}>
        <input type="hidden" name="ids" value={ids.join(",")} />
        <button
          type="submit"
          className="text-texto-forte inline-flex min-h-11 items-center px-2 text-sm underline underline-offset-4"
        >
          Desfazer
        </button>
      </form>
    </div>
  );
}
