import { PendingButton } from "@/components/pending-button";
import { acaoDeLinha, acaoDePerigo, button, SectionTitle } from "@/components/ui";
import { gmailLink } from "@/lib/mail/gmail";
import type { VoucherAchado } from "@/lib/mail/voucher";
import { formatBRL } from "@/lib/trips/summary";
import { descartarVoucherAction, guardarVoucherAction } from "./actions";

const dataBr = (iso: string) => iso.split("-").reverse().join("/");

/** Vouchers que chegaram por e-mail e esperam a pessoa confirmar. Sem nenhum, não aparece. */
export function VouchersDoEmail({ vouchers }: { vouchers: VoucherAchado[] }) {
  if (!vouchers.length) return null;
  return (
    <section aria-labelledby="vouchers" className="flex flex-col gap-2">
      <SectionTitle id="vouchers">Vouchers no seu e-mail</SectionTitle>
      <p className="text-texto-medio">
        Confira no e-mail e guarde os que valem. Eles só entram no saldo depois disso.
      </p>
      <ul className="divide-linha border-linha flex flex-col divide-y border-y">
        {vouchers.map(({ id, messageId, voucher: v }) => (
          <li key={id} className="flex flex-col gap-2 pt-3 pb-1">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="text-texto-forte font-semibold">{v.companhia}</span>
                <span className="text-texto-forte">
                  {v.validade ? `Vale até ${dataBr(v.validade)}` : "Validade não informada"}
                </span>
                <span className="text-apagado text-sm">
                  Voucher {v.numero}, e-mail de {dataBr(v.emitidoEm)}
                </span>
              </div>
              <span className="font-placa text-texto-forte shrink-0 text-2xl font-semibold tabular-nums">
                {formatBRL(v.valorCents)}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
              <form action={guardarVoucherAction}>
                <input type="hidden" name="id" value={id} />
                <PendingButton className={button.secondary} pendingLabel="Guardando…">
                  Guardar em Créditos
                </PendingButton>
              </form>
              {messageId ? (
                <a
                  className={acaoDeLinha}
                  href={gmailLink(messageId)}
                  target="_blank"
                  rel="noreferrer"
                >
                  Abrir no Gmail <span aria-hidden>›</span>
                </a>
              ) : null}
              <form action={descartarVoucherAction}>
                <input type="hidden" name="id" value={id} />
                <PendingButton
                  className={acaoDePerigo}
                  pendingLabel="Descartando…"
                  confirm="Descartar este voucher? Ele sai da lista e não volta sozinho."
                >
                  Descartar
                </PendingButton>
              </form>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
