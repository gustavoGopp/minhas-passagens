"use client";
import { useActionState } from "react";
import { semApagar } from "@/components/sem-apagar";
import { bloco, button, campo, Marcar, rotulo } from "@/components/ui";
import { VARIACOES, type FormularioDaBusca } from "@/lib/pessoas/busca";
import { salvarBuscaAction, type EstadoDaBusca } from "../actions";

const VARIA = [
  "Só nesses dias",
  "1 dia antes ou depois",
  "2 dias antes ou depois",
  "3 dias antes ou depois",
];

/** Nova busca, ou editar uma (`id`): cada sentido se edita sozinho, por isso sem a volta. */
export function FormularioDeBusca({
  id,
  inicial,
  nomes,
  aeroportos,
}: {
  id?: string;
  inicial?: FormularioDaBusca;
  /** As pessoas que já estão na aba, para escolher sem digitar. */
  nomes: string[];
  aeroportos: { iata: string; nome: string }[];
}) {
  const [estado, action, salvando] = useActionState<EstadoDaBusca, FormData>(salvarBuscaAction, {});
  return (
    <form {...semApagar(action)} className="flex flex-col gap-4">
      <input type="hidden" name="id" value={id ?? ""} />
      <div className={`${bloco} grid grid-cols-2 gap-3`}>
        <label className={`${rotulo} col-span-2`}>
          Para quem
          <input
            className={campo}
            name="para"
            list="pessoas"
            defaultValue={inicial?.para}
            placeholder="Mãe"
            maxLength={40}
            autoComplete="off"
            required
          />
        </label>
        <label className={rotulo}>
          De
          <input
            className={campo}
            name="de"
            list="aeroportos"
            defaultValue={inicial?.de}
            placeholder="Cidade ou código"
            autoComplete="off"
            required
          />
        </label>
        <label className={rotulo}>
          Para
          <input
            className={campo}
            name="ate"
            list="aeroportos"
            defaultValue={inicial?.ate}
            placeholder="Cidade ou código"
            autoComplete="off"
            required
          />
        </label>
        <label className={`${rotulo} ${id ? "col-span-2" : ""}`}>
          {id ? "Dia" : "Ida"}
          <input className={campo} type="date" name="ida" defaultValue={inicial?.ida} required />
        </label>
        {id ? null : (
          <label className={rotulo}>
            Volta (opcional)
            <input className={campo} type="date" name="volta" />
          </label>
        )}
        <label className={`${rotulo} col-span-2`}>
          Pode variar
          <select className={campo} name="varia" defaultValue={inicial?.varia ?? "0"}>
            {VARIACOES.map((v) => (
              <option key={v} value={v}>
                {VARIA[v]}
              </option>
            ))}
          </select>
        </label>
        <label className={`${rotulo} col-span-2`}>
          Até quanto, por trecho e por pessoa (R$)
          <input
            className={campo}
            name="teto"
            inputMode="decimal"
            defaultValue={inicial?.teto}
            placeholder="450"
            autoComplete="off"
            required
          />
        </label>
        <div className="col-span-2">
          <Marcar name="conexao" defaultChecked={inicial?.conexao}>
            Aceita voo com conexão
          </Marcar>
        </div>
      </div>
      <datalist id="pessoas">
        {nomes.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      <datalist id="aeroportos">
        {aeroportos.map((a) => (
          <option key={a.iata} value={a.iata}>
            {a.nome}
          </option>
        ))}
      </datalist>
      {estado.erro ? (
        <p role="alert" className="text-erro text-sm">
          {estado.erro}
        </p>
      ) : null}
      <button disabled={salvando} className={`${button.primary} w-full disabled:opacity-60`}>
        {salvando ? "Salvando…" : id ? "Salvar" : "Acompanhar o preço"}
      </button>
    </form>
  );
}
