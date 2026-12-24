"use client";
import { useActionState } from "react";
import { semApagar } from "@/components/sem-apagar";
import { Abridor, acaoDeLinha, button, Estado } from "@/components/ui";
import { resultadoDaImportacao } from "@/lib/mail/revisao";
import { importCandidatesAction, type ImportState } from "./actions";

export interface CandidateView {
  id: string;
  /** "junto": e-mail que entrou na linha de outra passagem deste mesmo lote. */
  kind: "new" | "update" | "duplicate" | "cancel" | "junto";
  /** "SDU → CGH · CGH → SDU". */
  rota: string;
  /** "qua 09/12/2026 às 07:00", hora do aeroporto. */
  quando: string;
  /** Companhia, localizador, valor e "cancelada". */
  apoio: string;
  receivedOn: string;
  gmailUrl: string | null;
  /** Ano suspeito, ou o motivo de conferir uma passagem juntada de vários e-mails. */
  warning: string | null;
  /** Quantos e-mails entraram nesta passagem (1 = só este). */
  emails: number;
  /** Vem desmarcada mesmo sendo nova (passagem cancelada ou com trecho cancelado). */
  desmarcada: boolean;
  /** Issue 115: o que muda na passagem já cadastrada, uma frase por trecho. */
  mudancas: string[];
  /** Remarcação sem código para outro dia: "Isto substitui a passagem de 14/12/2026?". */
  pergunta: string | null;
  /** Para "junto": "Junto com a passagem ABC123". */
  junto: string | null;
}

const KIND: Record<CandidateView["kind"], string> = {
  new: "Nova",
  update: "Remarcação",
  cancel: "Cancelamento",
  duplicate: "Já cadastrada",
  junto: "Junto com outra linha",
};

/**
 * Revisão em lote (visual A3): uma passagem por linha, com a caixa de importar, a
 * rota e o dia; o ano suspeito vira "confira" com ícone. Novas, remarcações e
 * cancelamentos vêm marcados; as já cadastradas, os e-mails juntados a outra linha e as
 * novas que já chegam canceladas, não.
 */
export function ImportForm({
  items,
  jaPassaram,
}: {
  items: CandidateView[];
  /** Viagens que já passaram: recolhidas e desmarcadas. */
  jaPassaram: CandidateView[];
}) {
  const [state, action, pending] = useActionState<ImportState, FormData>(
    importCandidatesAction,
    {},
  );
  return (
    <form {...semApagar(action)} className="flex flex-col gap-3">
      {items.length ? <Linhas items={items} /> : null}
      {jaPassaram.length ? (
        <details className="group">
          <Abridor>Já passaram ({jaPassaram.length})</Abridor>
          <p className="text-texto-medio pb-2">
            Viagens que já aconteceram. Marque só se quiser guardar alguma, por exemplo para somar
            em Gastos.
          </p>
          <Linhas items={jaPassaram} />
        </details>
      ) : null}
      {state.errors?.length ? (
        <p role="alert" className="text-erro">
          Não deu para importar: {state.errors.join("; ")}. Cadastre essas à mão em Nova passagem.
        </p>
      ) : null}
      {state.imported != null ? (
        <p role="status" className="text-sucesso">
          {resultadoDaImportacao({
            imported: state.imported,
            updated: state.updated ?? 0,
            cancelled: state.cancelled ?? 0,
          })}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className={`${button.primary} self-start disabled:opacity-60`}
      >
        {pending ? "Importando…" : "Importar marcadas"}
      </button>
    </form>
  );
}

function Linhas({ items }: { items: CandidateView[] }) {
  return (
    <ul className="divide-linha border-linha flex flex-col divide-y border-y">
      {items.map((c) => (
        <li key={c.id} className="flex flex-col py-2">
          <label
            htmlFor={`c-${c.id}`}
            className="grid min-h-11 cursor-pointer grid-cols-[1.25rem_minmax(0,1fr)] gap-x-3 py-1"
          >
            <input
              id={`c-${c.id}`}
              type="checkbox"
              name="candidate"
              value={c.id}
              defaultChecked={c.kind !== "duplicate" && c.kind !== "junto" && !c.desmarcada}
              className="accent-marca mt-1 h-5 w-5"
            />
            <span className="flex flex-col gap-0.5">
              <span className="font-placa text-texto-forte text-lg font-semibold">{c.rota}</span>
              <span className="text-texto-forte">{c.quando}</span>
              <span className="text-apagado text-sm">{c.apoio}</span>
              <span className="text-apagado text-sm">
                <span className="text-texto-medio font-medium">{c.junto ?? KIND[c.kind]}</span>,
                e-mail de {c.receivedOn}
                {c.emails > 1 ? ` (junta ${c.emails} e-mails desta passagem)` : null}
              </span>
            </span>
          </label>
          {c.mudancas.length ? (
            <ul className="text-texto-medio flex flex-col gap-0.5 pl-8 text-sm">
              {c.mudancas.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          ) : null}
          {c.pergunta ? (
            <span className="pl-8">
              <Estado tom="confira">{c.pergunta} Se sim, marque esta linha.</Estado>
            </span>
          ) : null}
          {c.warning ? (
            <span className="pl-8">
              <Estado tom="confira">{c.warning}</Estado>
            </span>
          ) : null}
          {c.gmailUrl ? (
            <a
              className={`${acaoDeLinha} self-start pl-8`}
              href={c.gmailUrl}
              target="_blank"
              rel="noreferrer"
            >
              Abrir no Gmail <span aria-hidden>›</span>
            </a>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
