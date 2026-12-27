import { useId } from "react";
import type { HolidayEvent } from "@/lib/holidays/types";
import { datasParaChecar, diaComSemana, NOMES_DOS_DIAS } from "@/lib/prices/formulario";
import { holidayWindows, WEEKDAYS_PT } from "@/lib/prices/rule";
import type { DateRange, WeeklySlot } from "@/lib/prices/types";
import { Aviso, botaoLeve, Horario, input, Remover, rotulo } from "./campos";
import { dataVazia, regraDo, semanasDe, type Mudar, type Rascunho, type Trecho } from "./rascunho";

const bloco = "border-linha flex flex-col gap-3 border-t pt-3";

/** "Quando": os dias e horários conforme o tipo, por quantas semanas e quantas datas dá. */
export function Quando({
  r,
  mudar,
  today,
  holidays,
}: {
  r: Rascunho;
  mudar: Mudar;
  today: string;
  holidays: HolidayEvent[];
}) {
  const datas = datasParaChecar({
    rule: regraDo(r),
    horizonWeeks: semanasDe(r),
    frequency: r.frequency,
    provider: r.provider,
    today,
    holidays,
  });
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="font-placa text-texto-forte mb-1 text-lg font-semibold">
        Quando{" "}
        <span className="text-apagado font-sans text-sm font-normal">
          (horário local da origem)
        </span>
      </legend>
      {r.kind === "weekly" ? (
        <DiasDaSemana slots={r.slots} onChange={(v) => mudar("slots", v)} />
      ) : r.kind === "dates" ? (
        <Datas ranges={r.ranges} onChange={(v) => mudar("ranges", v)} />
      ) : (
        <Feriadao r={r} mudar={mudar} />
      )}
      {r.kind === "dates" ? null : (
        <label className={rotulo}>
          Por quantas semanas acompanhar
          <input
            type="number"
            min={1}
            max={52}
            className={input}
            value={r.horizon}
            onChange={(e) => mudar("horizon", Number(e.target.value) || 1)}
          />
        </label>
      )}
      <div role="status">
        {datas.problema ? (
          <Aviso>{datas.texto}</Aviso>
        ) : (
          <p className="text-apagado text-sm">{datas.texto}</p>
        )}
      </div>
    </fieldset>
  );
}

function DiasDaSemana({
  slots,
  onChange,
}: {
  slots: WeeklySlot[];
  onChange: (v: WeeklySlot[]) => void;
}) {
  const trocar = (i: number, patch: Partial<WeeklySlot>) =>
    onChange(slots.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <>
      {slots.map((s, i) => (
        <div key={i} className={bloco}>
          <div className="flex items-end gap-2">
            <label className={`${rotulo} flex-1`}>
              Dia da semana
              <select
                className={input}
                value={s.weekday}
                onChange={(e) => trocar(i, { weekday: Number(e.target.value) })}
              >
                {WEEKDAYS_PT.map((d, wd) => (
                  <option key={d} value={wd}>
                    {d}
                  </option>
                ))}
              </select>
            </label>
            <Remover
              nome={WEEKDAYS_PT[s.weekday]}
              onClick={() => onChange(slots.filter((_, j) => j !== i))}
            />
          </div>
          <Horario janela={s} onChange={(j) => trocar(i, j)} />
        </div>
      ))}
      <button
        type="button"
        className={`${botaoLeve} self-start`}
        onClick={() => onChange([...slots, { weekday: 1, from: "00:00", to: "23:59" }])}
      >
        + Adicionar dia
      </button>
    </>
  );
}

function Datas({ ranges, onChange }: { ranges: DateRange[]; onChange: (v: DateRange[]) => void }) {
  const trocar = (i: number, patch: Partial<DateRange>) =>
    onChange(ranges.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <>
      {ranges.map((r, i) => (
        <div key={i} className={bloco}>
          <div className="grid grid-cols-2 gap-3">
            <CampoDeData
              nome="De"
              valor={r.start}
              onChange={(v) => trocar(i, { start: v, ...(!r.end ? { end: v } : {}) })}
            />
            <CampoDeData nome="Até" valor={r.end} onChange={(v) => trocar(i, { end: v })} />
          </div>
          <Horario janela={r} onChange={(j) => trocar(i, j)} />
          {ranges.length > 1 ? (
            <button
              type="button"
              className={`${botaoLeve} self-start`}
              onClick={() => onChange(ranges.filter((_, j) => j !== i))}
            >
              Remover esta data
            </button>
          ) : null}
        </div>
      ))}
      <button
        type="button"
        className={`${botaoLeve} self-start`}
        onClick={() => onChange([...ranges, dataVazia()])}
      >
        + Adicionar data
      </button>
    </>
  );
}

/** Campo de data com o dia da semana embaixo, fora do rótulo (o nome continua "De"). */
function CampoDeData({
  nome,
  valor,
  onChange,
}: {
  nome: string;
  valor: string;
  onChange: (v: string) => void;
}) {
  const id = useId();
  const semana = diaComSemana(valor);
  return (
    <div className="flex flex-col gap-1">
      <label className={rotulo}>
        {nome}
        <input
          type="date"
          className={input}
          value={valor}
          aria-describedby={semana ? id : undefined}
          onChange={(e) => onChange(e.target.value)}
          required
        />
      </label>
      {semana ? (
        <span id={id} className="text-apagado text-sm">
          {semana}
        </span>
      ) : null}
    </div>
  );
}

function Feriadao({ r, mudar }: { r: Rascunho; mudar: Mudar }) {
  const id = useId();
  const trocarTrecho = (leg: Trecho) => {
    const p = holidayWindows(leg);
    mudar("leg", leg);
    mudar("janelas", [p.window, p.secondWindow]);
  };
  return (
    <>
      <label className={rotulo}>
        Trecho
        <select
          className={input}
          value={r.leg}
          onChange={(e) => trocarTrecho(e.target.value as Trecho)}
        >
          <option value="outbound">Ida (véspera e 1º dia)</option>
          <option value="return">Volta (último dia e dia seguinte)</option>
        </select>
      </label>
      {NOMES_DOS_DIAS[r.leg].map((nome, i) => (
        <div key={nome} role="group" aria-labelledby={`${id}-${i}`} className={bloco}>
          <p id={`${id}-${i}`} className="text-texto-forte text-sm font-semibold">
            {nome}
          </p>
          <Horario
            janela={r.janelas[i]}
            onChange={(j) => mudar("janelas", i === 0 ? [j, r.janelas[1]] : [r.janelas[0], j])}
          />
        </div>
      ))}
    </>
  );
}
