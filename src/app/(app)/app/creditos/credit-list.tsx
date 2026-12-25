import Link from "next/link";
import { PendingButton } from "@/components/pending-button";
import { lista, acaoDeLinha, Abridor, acaoDePerigo } from "@/components/ui";
import { descricaoDoCredito, situacaoDoCredito, type TomDoCredito } from "@/lib/trips/creditos";
import type { CreditRow, CreditUseRow } from "@/lib/trips/rules";
import { confirmacaoAoApagar } from "@/lib/trips/uso-de-credito";
import { formatMoney } from "@/lib/trips/summary";
import { DESENHO, Icone } from "../monitor/_lista/icone";
import { deleteCreditAction, updateRemainingAction } from "./actions";

/** Ícone e cor de cada situação. Verde só para o que está feito ou pronto para usar. */
const TOM: Record<TomDoCredito, { desenho: keyof typeof DESENHO; cor: string }> = {
  feito: { desenho: "ok", cor: "text-sucesso" },
  valido: { desenho: "ok", cor: "text-sucesso" },
  prazo: { desenho: "relogio", cor: "text-texto-forte" },
  fim: { desenho: "vazio", cor: "text-apagado" },
};

const campo =
  "border-linha-forte bg-superficie text-texto-forte min-h-11 w-32 rounded-lg border px-3 text-base";

/**
 * Registros de crédito e reembolso: uma linha por registro, com o
 * fornecedor, a situação em palavra e o valor à direita; as ações ficam discretas
 * embaixo. Usada em Créditos e dentro da passagem.
 */
export function CreditList({
  credits,
  today,
  usos,
  showBookingLink = true,
}: {
  credits: CreditRow[];
  today: string;
  /** Usos dos créditos: apagar um crédito usado pede uma confirmação que avisa de Gastos. */
  usos: readonly CreditUseRow[];
  showBookingLink?: boolean;
}) {
  if (!credits.length) return <p className="text-apagado">Nada registrado.</p>;
  return (
    <ul className={lista}>
      {credits.map((c) => {
        const s = situacaoDoCredito(c, today);
        const tom = TOM[s.tom];
        const valor = c.kind === "credit" ? (c.remaining_cents ?? c.amount_cents) : c.amount_cents;
        return (
          <li key={c.id} className="flex flex-col gap-1 pt-3 pb-1">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="text-texto-forte font-semibold">
                  {c.provider ?? "Sem fornecedor"}
                </span>
                <span className="flex items-center gap-1.5">
                  <Icone desenho={tom.desenho} className={tom.cor} />
                  <span className={s.tom === "fim" ? "text-texto-medio" : "text-texto-forte"}>
                    {s.palavra}
                  </span>
                </span>
                <span className="text-apagado text-sm">{descricaoDoCredito(c)}</span>
                {c.notes ? <span className="text-apagado text-sm">{c.notes}</span> : null}
              </div>
              <span
                className={`font-placa shrink-0 text-2xl font-semibold tabular-nums ${s.tom === "fim" ? "text-apagado" : "text-texto-forte"}`}
              >
                {formatMoney(valor, c.currency)}
              </span>
            </div>
            {c.kind === "credit" && s.tom !== "fim" && valor < c.amount_cents ? (
              <span aria-hidden className="bg-fundo-sutil mt-1 block h-2 w-full rounded-full">
                <span
                  className="bg-ceu-medio block h-full rounded-full"
                  style={{ width: `${Math.round((valor / c.amount_cents) * 100)}%` }}
                />
              </span>
            ) : null}
            <div className="flex flex-wrap items-start gap-x-5">
              {showBookingLink && c.booking_id ? (
                <Link className={acaoDeLinha} href={`/app/passagens/${c.booking_id}`}>
                  Ver passagem <span aria-hidden>›</span>
                </Link>
              ) : null}
              {c.kind === "credit" && s.tom !== "fim" ? <AtualizarSaldo c={c} /> : null}
              <form action={deleteCreditAction}>
                <input type="hidden" name="id" value={c.id} />
                <input type="hidden" name="booking_id" value={c.booking_id ?? ""} />
                <PendingButton
                  className={acaoDePerigo}
                  pendingLabel="Apagando…"
                  confirm={confirmacaoAoApagar(c, usos)}
                >
                  Apagar
                </PendingButton>
              </form>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** "Atualizar saldo" recolhido: aberto, o campo e o botão de salvar. */
function AtualizarSaldo({ c }: { c: CreditRow }) {
  const saldo = ((c.remaining_cents ?? c.amount_cents) / 100).toFixed(2).replace(".", ",");
  return (
    <details className="group">
      <Abridor>Atualizar saldo</Abridor>
      <form action={updateRemainingAction} className="flex flex-wrap items-end gap-3 pb-3">
        <input type="hidden" name="id" value={c.id} />
        <label className="text-texto-medio flex flex-col gap-1 text-sm">
          Saldo restante
          <input name="remaining" inputMode="decimal" defaultValue={saldo} className={campo} />
        </label>
        <PendingButton
          className="bg-ceu-fundo text-ceu hover:ring-ceu font-placa inline-flex min-h-11 items-center rounded-xl px-4 text-base font-semibold hover:ring-2"
          pendingLabel="Salvando…"
        >
          Salvar saldo
        </PendingButton>
      </form>
    </details>
  );
}
