import { LinkButton, button } from "@/components/ui";
import { PendingButton } from "@/components/pending-button";
import { deleteMonitorAction, toggleMonitorAction } from "../../actions";
import { CheckNowButton } from "../check-now-button";

/** Ações do monitor, todas de contorno: verificar agora, editar, pausar ou retomar. */
export function Acoes({ id, ativo }: { id: string; ativo: boolean }) {
  return (
    <div className="flex flex-wrap items-start gap-2">
      <CheckNowButton id={id} />
      <LinkButton href={`/app/monitor/${id}/editar`} variant="secondary">
        Editar
      </LinkButton>
      <form action={toggleMonitorAction}>
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="active" value={String(!ativo)} />
        <button className={button.secondary}>{ativo ? "Pausar" : "Retomar"}</button>
      </form>
    </div>
  );
}

/** "Apagar", discreto no fim. Pergunta antes, porque o histórico de preços vai junto (C13). */
export function Apagar({ id }: { id: string }) {
  return (
    <section
      aria-label="Apagar o monitor"
      className="border-linha flex flex-col gap-1 border-t pt-2"
    >
      <form action={deleteMonitorAction}>
        <input type="hidden" name="id" value={id} />
        <PendingButton
          className="text-erro min-h-11 min-w-11 text-sm underline underline-offset-4"
          pendingLabel="Apagando…"
          confirm="Apagar este monitor e o histórico de preços dele? Não dá para desfazer."
        >
          Apagar
        </PendingButton>
      </form>
      <p className="text-apagado text-sm">Para parar sem perder o histórico, use “Pausar”.</p>
    </section>
  );
}
