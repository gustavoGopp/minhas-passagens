import { PendingButton } from "@/components/pending-button";
import { Abridor, acaoDeLinha, acaoDeResposta } from "@/components/ui";
import type { Perna, Semana } from "@/lib/semanas/semanas";
import { ddmm } from "@/lib/semanas/textos";
import { desfazerSemViagemAction, marcarSemViagemAction } from "./actions";

type Falta = Extract<Perna, { tipo: "falta" }>;

/** "Não viajo" numa semana com trecho faltando: os dois trechos, só a ida ou só a volta. */
export function NaoViajo({ semana, aberta = false }: { semana: Semana; aberta?: boolean }) {
  const [ida, volta] = [semana.ida, semana.volta].map((p) => (p?.tipo === "falta" ? p : null));
  const quando = `na semana de ${ddmm(semana.inicio)}`;
  const so = ida && volta ? null : (ida ?? volta);
  if (so)
    return (
      <Marcar pernas={[so]} className={acaoDeLinha}>
        Não viajo<span className="sr-only"> {quando}</span>
      </Marcar>
    );
  if (!ida || !volta) return null;
  const opcoes = [
    { nome: "Nos dois trechos", pernas: [ida, volta] },
    { nome: "Só na ida", pernas: [ida] },
    { nome: "Só na volta", pernas: [volta] },
  ];
  return (
    <details className="group" open={aberta}>
      <Abridor>
        Não viajo<span className="sr-only"> {quando}</span>
      </Abridor>
      <div className="flex flex-wrap gap-x-6">
        {opcoes.map(({ nome, pernas }) => (
          <Marcar key={nome} pernas={pernas} className={acaoDeResposta}>
            {nome}
            <span className="sr-only">, {quando}</span>
          </Marcar>
        ))}
      </div>
    </details>
  );
}

/** O botão que marca "Não viajo" nestes trechos. */
export function Marcar({
  pernas,
  className,
  children,
}: {
  pernas: Pick<Falta, "trecho" | "soltar">[];
  className: string;
  children: React.ReactNode;
}) {
  return (
    <form action={marcarSemViagemAction}>
      {pernas.map(({ trecho }) => (
        <span key={trecho.de} hidden>
          <input type="hidden" name="de" value={trecho.de} />
          <input type="hidden" name="para" value={trecho.para} />
          <input type="hidden" name="dia" value={trecho.dia} />
        </span>
      ))}
      {[...new Set(pernas.flatMap((p) => p.soltar))].map((id) => (
        <input key={id} type="hidden" name="soltar" value={id} />
      ))}
      <PendingButton pendingLabel="Marcando…" className={className}>
        {children}
      </PendingButton>
    </form>
  );
}

/** Desfaz o "Não viajo" de uma semana. */
export function Desfazer({ marcas, rotulo }: { marcas: string[]; rotulo: string }) {
  return (
    <form action={desfazerSemViagemAction}>
      {marcas.map((id) => (
        <input key={id} type="hidden" name="id" value={id} />
      ))}
      <PendingButton pendingLabel="Desfazendo…" className={acaoDeResposta}>
        Desfazer<span className="sr-only"> {rotulo}</span>
      </PendingButton>
    </form>
  );
}
