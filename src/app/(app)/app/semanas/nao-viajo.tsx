import { PendingButton } from "@/components/pending-button";
import { Abridor, acaoDeResposta } from "@/components/ui";
import type { Semana } from "@/lib/semanas/semanas";
import { ddmm } from "@/lib/semanas/textos";
import { desfazerSemViagemAction, marcarSemViagemAction } from "./actions";

/** "Não viajo" numa semana com trecho faltando: os dois trechos, só a ida ou só a volta. */
export function NaoViajo({ semana, aberta }: { semana: Semana; aberta: boolean }) {
  const [ida, volta] = [semana.ida, semana.volta].map((p) => (p?.tipo === "falta" ? p : null));
  const faltam = [ida, volta].filter((p) => p !== null);
  if (!faltam.length) return null;
  const quando = `na semana de ${ddmm(semana.inicio)}`;
  const opcoes = [
    ...(ida && volta ? [{ nome: "Nos dois trechos", pernas: [ida, volta] }] : []),
    ...(ida ? [{ nome: "Só na ida", pernas: [ida] }] : []),
    ...(volta ? [{ nome: "Só na volta", pernas: [volta] }] : []),
  ];
  return (
    <details className="group" open={aberta}>
      <Abridor>
        Não viajo<span className="sr-only"> {quando}</span>
      </Abridor>
      <div className="flex flex-wrap gap-x-6">
        {opcoes.map(({ nome, pernas }) => (
          <form key={nome} action={marcarSemViagemAction}>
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
            <PendingButton pendingLabel="Marcando…" className={acaoDeResposta}>
              {nome}
              <span className="sr-only">, {quando}</span>
            </PendingButton>
          </form>
        ))}
      </div>
    </details>
  );
}

/** Desfaz o "Não viajo" de um trecho. */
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
