import Link from "next/link";
import { PendingButton } from "@/components/pending-button";
import { acaoDeLinha, acaoDeResposta, SectionTitle } from "@/components/ui";
import { gmailLink } from "@/lib/mail/gmail";
import type { NaoLidosDoGmail } from "@/lib/mail/nao-lidos";
import { jaConferiEmailAction } from "../actions";

const diaDeBrasilia = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

/** E-mails que a leitura não conseguiu abrir ou entender. Sem nenhum, não aparece. */
export function NaoLidos({ emails, total }: NaoLidosDoGmail) {
  if (!emails.length) return null;
  return (
    <section aria-labelledby="nao-lidos" className="flex flex-col gap-2">
      <SectionTitle id="nao-lidos">
        {total === 1
          ? "1 e-mail que o app não conseguiu ler"
          : `${total} e-mails que o app não conseguiu ler`}
      </SectionTitle>
      <p className="text-texto-medio">
        Pode haver uma passagem aqui. Abra no Gmail e, se houver, cadastre no app.
        {total > emails.length ? ` Mostrando os ${emails.length} mais novos.` : null}
      </p>
      <Link href="/app/passagens/nova" className={acaoDeLinha}>
        Cadastrar uma passagem <span aria-hidden>›</span>
      </Link>
      <ul className="divide-linha border-linha flex flex-col divide-y border-y">
        {emails.map((e) => (
          <li key={e.id} className="flex flex-col gap-1 pt-3 pb-1">
            <span className="text-texto-forte font-semibold break-words">
              {e.remetente ?? "Remetente não identificado"}
            </span>
            {e.recebidoEm ? (
              <span className="text-apagado text-sm">
                Recebido em {diaDeBrasilia.format(new Date(e.recebidoEm))}
              </span>
            ) : null}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
              <a
                className={acaoDeLinha}
                href={gmailLink(e.messageId)}
                target="_blank"
                rel="noreferrer"
              >
                <span>
                  Abrir no Gmail
                  <span className="sr-only">
                    {" "}
                    o e-mail de {e.remetente ?? "remetente não identificado"}
                  </span>
                </span>{" "}
                <span aria-hidden>›</span>
              </a>
              <form action={jaConferiEmailAction}>
                <input type="hidden" name="id" value={e.id} />
                <PendingButton className={acaoDeResposta} pendingLabel="Tirando…">
                  Já conferi
                  <span className="sr-only">
                    {" "}
                    o e-mail de {e.remetente ?? "remetente não identificado"}
                  </span>
                </PendingButton>
              </form>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
