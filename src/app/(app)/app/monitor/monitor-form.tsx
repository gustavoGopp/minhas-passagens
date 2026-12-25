"use client";
import { useActionState, useState } from "react";
import { semApagar } from "@/components/sem-apagar";
import { bloco, button } from "@/components/ui";
import type { HolidayEvent } from "@/lib/holidays/types";
import type { MonitorInput } from "@/lib/prices/schema";
import type { MonitorKind, PriceProviderId } from "@/lib/prices/types";
import { Aviso, botaoLeve, input, rotulo } from "./_formulario/campos";
import { MaisOpcoes } from "./_formulario/mais-opcoes";
import { Preco } from "./_formulario/preco";
import { Quando } from "./_formulario/quando";
import { monitorDo, ponteAerea, rascunhoInicial, type Mudar } from "./_formulario/rascunho";
import { saveMonitorAction, type MonitorFormState } from "./actions";

/**
 * Formulário de monitor (Novo e Editar). `today` (data local da pessoa) e `holidays`
 * vêm do servidor: contam as datas a checar, inclusive as dos feriadões.
 */
export function MonitorForm({
  id,
  initial,
  configuredProviders,
  today,
  holidays = [],
}: {
  id?: string;
  initial?: MonitorInput;
  configuredProviders: PriceProviderId[];
  today: string;
  holidays?: HolidayEvent[];
}) {
  const [state, action, pending] = useActionState<MonitorFormState, FormData>(
    saveMonitorAction,
    {},
  );
  const [r, setR] = useState(() => rascunhoInicial(initial));
  const mudar: Mudar = (k, v) => setR((p) => ({ ...p, [k]: v }));

  return (
    <form {...semApagar(action)} className="flex flex-col gap-4">
      <input type="hidden" name="id" value={id ?? ""} />
      <input type="hidden" name="payload" value={JSON.stringify(monitorDo(r))} />
      {/* O servidor relê os valores como digitados e recusa o que não for valor em reais. */}
      <input type="hidden" name="target_text" value={r.target} />
      <input type="hidden" name="margin_text" value={r.margin} />
      <input type="hidden" name="margin_mode" value={r.marginMode} />

      {!id ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-apagado w-full text-sm">Preencher com a ponte aérea:</span>
          <button
            type="button"
            className={botaoLeve}
            onClick={() => setR((p) => ({ ...p, ...ponteAerea("rioSp") }))}
          >
            SDU → CGH
          </button>
          <button
            type="button"
            className={botaoLeve}
            onClick={() => setR((p) => ({ ...p, ...ponteAerea("spRio") }))}
          >
            CGH → SDU
          </button>
        </div>
      ) : null}

      <div className={`${bloco} grid grid-cols-2 gap-3`}>
        <label className={rotulo}>
          Origem
          <input
            className={`${input} uppercase`}
            value={r.origin}
            onChange={(e) => mudar("origin", e.target.value)}
            maxLength={3}
            required
          />
        </label>
        <label className={rotulo}>
          Destino
          <input
            className={`${input} uppercase`}
            value={r.destination}
            onChange={(e) => mudar("destination", e.target.value)}
            maxLength={3}
            required
          />
        </label>
        <label className={`${rotulo} col-span-2`}>
          Nome (opcional)
          <input
            className={input}
            value={r.name}
            onChange={(e) => mudar("name", e.target.value)}
            maxLength={80}
          />
        </label>
        <label className={`${rotulo} col-span-2`}>
          Tipo
          <select
            className={input}
            value={r.kind}
            onChange={(e) => mudar("kind", e.target.value as MonitorKind)}
          >
            <option value="weekly">Toda semana</option>
            <option value="dates">Datas fixas ou janela de datas</option>
            <option value="holiday">Feriado prolongado</option>
          </select>
        </label>
      </div>

      <div className={bloco}>
        <Quando r={r} mudar={mudar} today={today} holidays={holidays} />
      </div>
      <div className={bloco}>
        <Preco r={r} mudar={mudar} />
        <MaisOpcoes r={r} mudar={mudar} configuredProviders={configuredProviders} />
      </div>

      {!configuredProviders.includes(r.provider) ? (
        <Aviso>
          Falta a chave desta fonte de preços. O monitor fica salvo, mas só começa a checar depois
          que você colar a chave em Mais → Integrações.
        </Aviso>
      ) : null}

      {state.error ? (
        <p role="alert" className="text-erro text-sm">
          {state.error}
        </p>
      ) : null}
      <button disabled={pending} className={`${button.primary} w-full disabled:opacity-60`}>
        {pending ? "Salvando…" : id ? "Salvar" : "Criar monitor"}
      </button>
    </form>
  );
}
