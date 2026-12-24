"use client";
import { useActionState, useState } from "react";
import { PendingButton } from "@/components/pending-button";
import { button, acaoDePerigo } from "@/components/ui";
import { desligarLinkAction, gerarLinkAction, type EstadoDoLink } from "./actions";

/**
 * O link do calendário no celular: gerar, copiar (aparece uma vez), trocar e
 * desligar. `situacao` vem do servidor; sem ela, o link está desligado.
 */
export function Painel({ situacao }: { situacao: { desde: string; leitura: string } | null }) {
  const [estado, gerar] = useActionState<EstadoDoLink>(gerarLinkAction, {});
  const link = situacao && estado.link && estado.webcal ? estado : null;
  return (
    <section aria-labelledby="seu-link" className="flex flex-col gap-3">
      <h2 id="seu-link" className="font-placa text-texto-forte text-lg font-semibold">
        Link
      </h2>
      {link ? <LinkNovo key={link.link} link={link.link ?? ""} webcal={link.webcal ?? ""} /> : null}
      {situacao ? (
        <>
          <div className="text-texto-medio flex flex-col gap-0.5 text-sm">
            <p>{situacao.desde}</p>
            <p>{situacao.leitura}</p>
          </div>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <form action={gerar}>
              <PendingButton
                className={button.secondary}
                pendingLabel="Gerando…"
                confirm="Gerar um link novo? O link atual para de funcionar na hora. No aparelho que usa o link atual, apague o calendário antigo e adicione o novo: ele pode guardar voos velhos."
              >
                Gerar novo link
              </PendingButton>
            </form>
            <form action={desligarLinkAction}>
              <PendingButton
                className={acaoDePerigo}
                pendingLabel="Desligando…"
                confirm="Desligar o calendário no celular? O link para de funcionar. O aparelho pode guardar os últimos voos: apague o calendário nele também."
              >
                Desligar
              </PendingButton>
            </form>
          </div>
        </>
      ) : (
        <form action={gerar} className="flex flex-col items-start gap-2">
          <p className="text-texto-medio text-sm">Desligado. Gere o link para começar.</p>
          <PendingButton className={button.primary} pendingLabel="Gerando…">
            Gerar link
          </PendingButton>
        </form>
      )}
    </section>
  );
}

/** O link em claro, logo depois de gerado, com copiar e abrir no iPhone. */
function LinkNovo({ link, webcal }: { link: string; webcal: string }) {
  const [copiado, setCopiado] = useState(false);
  async function copiar() {
    try {
      await navigator.clipboard.writeText(link);
      setCopiado(true);
    } catch {
      document.getElementById("link-do-calendario")?.focus();
    }
  }
  return (
    <div className="border-linha bg-superficie flex flex-col gap-3 rounded-lg border p-4">
      <label className="flex flex-col gap-1 text-sm font-medium">
        Seu link
        <input
          id="link-do-calendario"
          readOnly
          value={link}
          onFocus={(e) => e.currentTarget.select()}
          className="border-linha-forte bg-superficie text-texto-forte min-h-11 w-full rounded-lg border px-3 py-2 text-base"
        />
      </label>
      <p className="text-texto-medio text-sm">
        Guarde agora: o link aparece só desta vez. Se perder, gere outro.
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={copiar} className={button.secondary}>
          {copiado ? "Copiado" : "Copiar link"}
        </button>
        <a href={webcal} className={button.secondary}>
          Abrir no iPhone ou Mac
        </a>
      </div>
      <span role="status" className="sr-only">
        {copiado ? "Link copiado" : ""}
      </span>
    </div>
  );
}
