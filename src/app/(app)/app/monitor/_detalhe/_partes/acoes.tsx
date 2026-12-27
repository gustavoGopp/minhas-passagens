import { LinkButton, button, acaoDePerigo } from "@/components/ui";
import { PendingButton } from "@/components/pending-button";
import { deleteMonitorAction, toggleMonitorAction } from "../../actions";
import { CheckNowButton } from "../check-now-button";

/**
 * Ações do monitor, todas de contorno: verificar agora, editar, pausar ou retomar. Com as
 * datas no passado (`vencido`) só dá para editar: trocar as datas já o religa.
 */
export function Acoes({
  id,
  ativo,
  vencido,
  daRotina,
}: {
  id: string;
  ativo: boolean;
  vencido: boolean;
  /** O monitor é um dos dois da rotina: quem manda nele é "Sua rotina". */
  daRotina: boolean;
}) {
  if (daRotina)
    return (
      <div className="flex flex-wrap items-start gap-2">
        <CheckNowButton id={id} />
        <LinkButton href="/app/ajustes/rotina" variant="secondary">
          Mudar a rotina
        </LinkButton>
      </div>
    );
  return (
    <div className="flex flex-wrap items-start gap-2">
      {vencido ? null : <CheckNowButton id={id} />}
      <LinkButton href={`/app/trecho/${id}?editar=1`} variant="secondary">
        Editar
      </LinkButton>
      {vencido ? null : (
        <form action={toggleMonitorAction}>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="active" value={String(!ativo)} />
          <button className={button.secondary}>{ativo ? "Pausar" : "Retomar"}</button>
        </form>
      )}
    </div>
  );
}

/** "Apagar", discreto no fim. Pergunta antes, porque o histórico de preços vai junto (C13). */
export function Apagar({ id, vencido }: { id: string; vencido: boolean }) {
  return (
    <section
      aria-label="Apagar o monitor"
      className="border-linha flex flex-col gap-1 border-t pt-2"
    >
      <form action={deleteMonitorAction}>
        <input type="hidden" name="id" value={id} />
        <PendingButton
          className={acaoDePerigo}
          pendingLabel="Apagando…"
          confirm="Apagar este monitor e o histórico de preços dele? Não dá para desfazer."
        >
          Apagar
        </PendingButton>
      </form>
      {vencido ? null : (
        <p className="text-apagado text-sm">Para parar sem perder o histórico, use “Pausar”.</p>
      )}
    </section>
  );
}
