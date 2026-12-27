"use client";
import { useActionState, useState } from "react";
import { FaixaDaSemana } from "@/components/faixa-da-semana";
import { semApagar } from "@/components/sem-apagar";
import { Abridor, bloco, button, campo, rotulo } from "@/components/ui";
import { cidadeCurta } from "@/lib/dia-do-voo/janela";
import { WEEKDAYS_PT } from "@/lib/prices/rule";
import type { WeeklySlot } from "@/lib/prices/types";
import { SEMANAS_DA_ROTINA, type DaRotina, type SentidoDaRotina } from "@/lib/rotina/rotina";
import { emOrdem } from "@/lib/rotina/tela";
import { salvarRotinaAction, type EstadoDaRotina } from "./actions";

const COMPANHIAS = [
  { code: "AD", nome: "Azul" },
  { code: "G3", nome: "Gol" },
  { code: "LA", nome: "Latam" },
];
const emReais = (cents: number) =>
  cents ? (cents / 100).toFixed(cents % 100 ? 2 : 0).replace(".", ",") : "";

/** O formulário da rotina: a semana desenhada muda junto com os dias e os horários. */
export function RotinaForm({ rotina, notas }: { rotina: DaRotina; notas: string[] }) {
  const [estado, salvar, salvando] = useActionState<EstadoDaRotina, FormData>(
    salvarRotinaAction,
    {},
  );
  const [r, setR] = useState(() => ({
    ida: rotina.ida,
    volta: rotina.volta,
    teto: emReais(rotina.teto_cents),
    aceita: emReais(rotina.margem_cents ? rotina.teto_cents + rotina.margem_cents : 0),
    airlines: rotina.airlines,
    allow_connections: rotina.allow_connections,
  }));
  const mudar = (parte: Partial<typeof r>) => setR((antes) => ({ ...antes, ...parte }));
  const semAeroporto = !rotina.ida.destination;
  return (
    <form {...semApagar(salvar)} className="flex flex-col gap-4">
      <input type="hidden" name="rotina" value={JSON.stringify(r)} />
      <div className={bloco}>
        <FaixaDaSemana
          ida={r.ida.slots}
          volta={r.volta.slots}
          cidade={r.ida.destination ? cidadeCurta(r.ida.destination) : ""}
        />
      </div>
      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-2 lg:items-start">
        <Sentido nome="Ida" s={r.ida} mudar={(ida) => mudar({ ida })} />
        <Sentido nome="Volta" s={r.volta} mudar={(volta) => mudar({ volta })} />
      </div>
      <section aria-labelledby="teto" className={`${bloco} flex flex-col gap-3`}>
        <h2 id="teto" className="font-placa text-xl font-bold">
          Quanto pagar
        </h2>
        <div className="grid grid-cols-2 gap-3">
          <label className={rotulo}>
            Teto por passagem (R$)
            <input
              className={`${campo} font-placa text-2xl font-bold`}
              inputMode="decimal"
              value={r.teto}
              onChange={(e) => mudar({ teto: e.target.value })}
            />
          </label>
          <label className={rotulo}>
            Aceita até (R$)
            <input
              className={`${campo} font-placa text-2xl font-bold`}
              inputMode="decimal"
              placeholder={r.teto}
              value={r.aceita}
              onChange={(e) => mudar({ aceita: e.target.value })}
            />
          </label>
        </div>
        <p className="text-apagado text-sm">Vale para a ida e para a volta.</p>
      </section>
      <details className={`${bloco} group`} open={semAeroporto}>
        <Abridor>Aeroportos e companhias</Abridor>
        <div className="flex flex-col gap-4 pt-2">
          <Aeroportos nome="Ida" s={r.ida} mudar={(ida) => mudar({ ida })} />
          <Aeroportos nome="Volta" s={r.volta} mudar={(volta) => mudar({ volta })} />
          <fieldset className="flex flex-col">
            <legend className="text-texto-medio text-sm font-medium">
              Companhias (nenhuma marcada vale todas)
            </legend>
            {COMPANHIAS.map((c) => (
              <label
                key={c.code}
                className="text-texto-forte flex min-h-11 w-full items-center gap-3 py-1"
              >
                <input
                  type="checkbox"
                  className="accent-marca h-5 w-5 shrink-0"
                  checked={r.airlines.includes(c.code)}
                  onChange={(e) =>
                    mudar({
                      airlines: e.target.checked
                        ? [...r.airlines, c.code]
                        : r.airlines.filter((x) => x !== c.code),
                    })
                  }
                />
                {c.nome}
              </label>
            ))}
          </fieldset>
          <label className="text-texto-forte flex min-h-11 w-full items-center gap-3 py-1">
            <input
              type="checkbox"
              className="accent-marca h-5 w-5 shrink-0"
              checked={r.allow_connections}
              onChange={(e) => mudar({ allow_connections: e.target.checked })}
            />
            Aceita voo com conexão
          </label>
        </div>
      </details>
      {estado.error ? (
        <p role="alert" className="text-erro">
          {estado.error}
        </p>
      ) : null}
      <button
        disabled={salvando}
        className={`${button.primary} w-full disabled:opacity-60 sm:w-auto sm:min-w-40 sm:self-start`}
      >
        {salvando ? "Salvando…" : "Salvar"}
      </button>
      <div className="text-apagado flex flex-col gap-1 text-sm">
        <p>
          O app olha os preços das próximas {SEMANAS_DA_ROTINA} semanas sozinho. Passagem já
          comprada não muda.
        </p>
        {notas.map((n) => (
          <p key={n}>{n}</p>
        ))}
      </div>
    </form>
  );
}

type DoSentido = { nome: "Ida" | "Volta"; s: SentidoDaRotina; mudar: (s: SentidoDaRotina) => void };

/** Os dias da semana em sete botões e, para cada dia ligado, das que horas às que horas. */
function Sentido({ nome, s, mudar }: DoSentido) {
  const comSlots = (slots: WeeklySlot[]) => mudar({ ...s, slots });
  const trocar = (este: WeeklySlot, parte: Partial<WeeklySlot>) =>
    comSlots(s.slots.map((x) => (x === este ? { ...x, ...parte } : x)));
  return (
    <fieldset className={`${bloco} flex min-w-0 flex-col gap-3`}>
      <legend className="sr-only">{nome}</legend>
      <div>
        <h2 className="font-placa text-xl font-bold">{nome}</h2>
        {s.origin && s.destination ? (
          <p className="text-apagado text-sm">
            {cidadeCurta(s.origin)} → {cidadeCurta(s.destination)} ({s.origin} → {s.destination})
          </p>
        ) : null}
      </div>
      <div className="flex gap-1.5">
        {WEEKDAYS_PT.map((dia, weekday) => {
          const ligado = s.slots.some((x) => x.weekday === weekday);
          return (
            <button
              key={dia}
              type="button"
              aria-pressed={ligado}
              aria-label={`${nome} ${dia}`}
              onClick={() =>
                comSlots(
                  ligado
                    ? s.slots.filter((x) => x.weekday !== weekday)
                    : [...s.slots, { weekday, from: "00:00", to: "23:59" }],
                )
              }
              className={`font-placa flex h-11 min-w-0 flex-1 items-center justify-center rounded-xl font-semibold ${
                ligado ? "bg-ceu text-superficie" : "bg-fundo-sutil text-apagado"
              }`}
            >
              {dia[0].toUpperCase()}
            </button>
          );
        })}
      </div>
      {emOrdem(s.slots).map((x, i) => (
        <div
          key={`${x.weekday}-${i}`}
          className="grid grid-cols-[2.25rem_minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 sm:grid-cols-[5rem_minmax(0,1fr)_auto_minmax(0,1fr)]"
        >
          <span className="text-texto-forte">
            <span className="sm:hidden">{WEEKDAYS_PT[x.weekday].slice(0, 3)}</span>
            <span className="hidden sm:inline">{WEEKDAYS_PT[x.weekday]}</span>
          </span>
          <Hora
            nome={`${nome} ${WEEKDAYS_PT[x.weekday]}, a partir de`}
            valor={x.from}
            mudar={(from) => trocar(x, { from })}
          />
          <span className="text-apagado text-sm">às</span>
          <Hora
            nome={`${nome} ${WEEKDAYS_PT[x.weekday]}, até`}
            valor={x.to}
            mudar={(to) => trocar(x, { to })}
          />
        </div>
      ))}
    </fieldset>
  );
}

function Hora({ nome, valor, mudar }: { nome: string; valor: string; mudar: (v: string) => void }) {
  return (
    <input
      type="time"
      aria-label={nome}
      required
      value={valor}
      onChange={(e) => mudar(e.target.value)}
      className={`${campo} font-placa min-w-0 text-lg font-semibold`}
    />
  );
}

function Aeroportos({ nome, s, mudar }: DoSentido) {
  const um = (rotuloDele: string, chave: "origin" | "destination") => (
    <label className={rotulo}>
      {nome}, {rotuloDele}
      <input
        className={`${campo} uppercase`}
        value={s[chave]}
        maxLength={3}
        placeholder="SDU"
        autoCapitalize="characters"
        onChange={(e) => mudar({ ...s, [chave]: e.target.value.toUpperCase() })}
      />
    </label>
  );
  return (
    <div className="grid grid-cols-2 gap-3">
      {um("sai de", "origin")}
      {um("chega em", "destination")}
    </div>
  );
}
