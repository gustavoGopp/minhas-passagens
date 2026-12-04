"use client";
import { useRouter } from "next/navigation";
import {
  createContext,
  useActionState,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { button, Estado } from "@/components/ui";
import { listAirports } from "@/lib/airports";
import { AIRLINES, BUS, CHANNELS, isBus } from "@/lib/trips/airlines";
import { emptyLeg, unknownAirports, type BookingDraft, type LegDraft } from "@/lib/trips/draft";
import { aeroportosDaCidade, perguntaDaCidade } from "./cidade-no-campo";
import { saveBookingAction, type SaveState } from "./actions";

/**
 * Campo com 16 px de letra (no iPhone, menos que isso dá zoom) e 44 px de altura. O campo
 * com erro ganha borda vermelha mais grossa (M1), além da mensagem embaixo dele.
 */
const input =
  "min-h-11 w-full rounded-lg border border-linha-forte bg-superficie px-3 py-2 text-base text-texto-forte aria-invalid:border-2 aria-invalid:border-erro";
const label = "flex flex-col gap-1 text-sm font-medium";
// Moedas mais comuns; a que já veio na passagem entra na lista mesmo se não estiver aqui.
const CURRENCIES = ["BRL", "USD", "EUR", "ARS", "CLP", "GBP"];

/** Marca de campo obrigatório: fora do nome que o leitor de tela lê. */
const Obrigatorio = () => (
  <span aria-hidden className="text-apagado">
    *
  </span>
);

type Set = <K extends keyof BookingDraft>(k: K, v: BookingDraft[K]) => void;

/** O erro do último salvamento e o campo dele (M1 da auditoria de telas). */
const ErroDoCampo = createContext<{ campo?: string; mensagem?: string; id: string }>({ id: "" });

/**
 * `marca(chave)`: os atributos de um campo. A chave serve para achar o campo e pôr o foco;
 * o campo do erro fica inválido e descrito pela mensagem logo embaixo dele.
 */
function useMarcas() {
  const { campo, id } = useContext(ErroDoCampo);
  return (chave: string) => ({
    "data-campo": chave,
    "aria-invalid": campo === chave || undefined,
    "aria-describedby": campo === chave ? id : undefined,
  });
}

/** A mensagem logo embaixo do campo com erro; nada nos outros. */
function ErroAqui({ chave }: { chave: string }) {
  const { campo, mensagem, id } = useContext(ErroDoCampo);
  if (campo !== chave || !mensagem) return null;
  return (
    // Fora do nome do campo (alguns ficam dentro do rótulo); o campo a lê como descrição.
    <span id={id} aria-hidden="true" className="text-erro text-sm font-normal">
      {mensagem}
    </span>
  );
}

export function BookingForm({
  initial,
  onSaved,
  conferirHora = false,
}: {
  initial: BookingDraft;
  onSaved?: (id: string) => void;
  /** A data veio do Calendário e a hora começa em 00:00: só salva depois de conferir. */
  conferirHora?: boolean;
}) {
  const [d, setD] = useState<BookingDraft>(initial);
  const [horaConferida, setHoraConferida] = useState(false);
  const [state, action, pending] = useActionState<SaveState, FormData>(saveBookingAction, {});
  const router = useRouter();

  // Dispara uma única vez por salvamento (onSaved muda a cada render do pai).
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (!state.savedId || handled.current === state.savedId) return;
    handled.current = state.savedId;
    if (onSaved) onSaved(state.savedId);
    else router.push(`/app/passagens/${state.savedId}?salvo=1`);
  }, [state.savedId, onSaved, router]);

  // Erro novo: o foco vai para o campo marcado (no celular, a tela rola até ele).
  const formRef = useRef<HTMLFormElement>(null);
  const erroId = useId();
  useEffect(() => {
    if (!state.campo) return;
    formRef.current
      ?.querySelector<HTMLElement>(`[data-campo="${CSS.escape(state.campo)}"]`)
      ?.focus();
  }, [state]);

  const set: Set = (k, v) => setD((p) => ({ ...p, [k]: v }));
  const setLeg = (i: number, patch: Partial<LegDraft>) =>
    setD((p) => ({
      ...p,
      legs: p.legs.map((l, j) => (j === i ? { ...l, ...patch } : l)),
      // Trocou aeroporto ou horário: a conferência anterior deixa de valer.
      confirm_unknown_airports: false,
    }));
  const bus = isBus(d.airline);
  // Cidade no lugar do código (M3): a pergunta embaixo do campo vale no lugar do aviso.
  const unknown = unknownAirports(d).filter((c) => !aeroportosDaCidade(c).length);

  return (
    <ErroDoCampo.Provider
      value={{ campo: state.campo, mensagem: state.erroNoCampo ?? state.error, id: erroId }}
    >
      <form ref={formRef} action={action} className="flex flex-col gap-5">
        <input type="hidden" name="payload" value={JSON.stringify(d)} />
        <datalist id="aeroportos">
          {listAirports().map((a) => (
            <option key={a.iata} value={a.iata}>
              {a.city} – {a.name}
            </option>
          ))}
        </datalist>
        <p className="text-apagado text-sm">
          Só os campos com * são obrigatórios. O resto pode ficar em branco.
        </p>

        <Companhia d={d} setD={setD} />

        <fieldset className="flex flex-col gap-3">
          <legend className="font-placa mb-1 text-lg font-semibold">Trechos</legend>
          {bus ? (
            <p className="text-apagado text-sm">
              Em “De” e “Para”, use o aeroporto que você usaria nessa viagem (ex.: SDU e CGH). É por
              ele que o monitor de preços compara o ônibus com os voos.
            </p>
          ) : null}
          {d.legs.map((l, i) => (
            <Trecho
              key={i}
              l={l}
              n={i + 1}
              bus={bus}
              setLeg={(patch) => setLeg(i, patch)}
              remover={
                d.legs.length > 1
                  ? () => setD((p) => ({ ...p, legs: p.legs.filter((_, j) => j !== i) }))
                  : null
              }
            />
          ))}
          <button
            type="button"
            className={`${button.secondary} self-start`}
            onClick={() =>
              setD((p) => {
                const last = p.legs[p.legs.length - 1];
                // Atalho para a volta: inverte origem e destino do último trecho.
                return {
                  ...p,
                  legs: [
                    ...p.legs,
                    {
                      ...emptyLeg(last?.airline ?? p.airline),
                      origin: last?.destination ?? "",
                      destination: last?.origin ?? "",
                    },
                  ],
                };
              })
            }
          >
            + Adicionar trecho (volta ou conexão)
          </button>
        </fieldset>

        <Compra d={d} set={set} bus={bus} />

        {unknown.length ? (
          <AvisoAeroporto
            aeroportos={unknown}
            conferi={Boolean(d.confirm_unknown_airports)}
            onConferir={(v) => set("confirm_unknown_airports", v)}
          />
        ) : null}

        {conferirHora ? (
          <ConferirHora conferi={horaConferida} onConferir={setHoraConferida} />
        ) : null}

        {state.error ? (
          <p role="alert" className="text-erro text-sm">
            {state.error}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={pending || (conferirHora && !horaConferida)}
          className={`${button.primary} disabled:opacity-60`}
        >
          {pending ? "Salvando…" : d.id ? "Salvar alterações" : "Salvar passagem"}
        </button>
      </form>
    </ErroDoCampo.Provider>
  );
}

/** "Escolha a companhia", só enquanto nenhuma foi escolhida (M2: no Manual ela começa vazia). */
function SemEscolha({ valor }: { valor: string }) {
  return valor ? null : (
    <option value="" disabled>
      Escolha a companhia
    </option>
  );
}

/** A companhia da passagem; trocar entre ônibus e voo troca todos os trechos. */
function Companhia({
  d,
  setD,
}: {
  d: BookingDraft;
  setD: React.Dispatch<React.SetStateAction<BookingDraft>>;
}) {
  const marca = useMarcas();
  return (
    <label className={label}>
      Companhia
      <select
        {...marca("airline")}
        className={input}
        value={d.airline}
        onChange={(e) => {
          const v = e.target.value;
          // Ônibus vale para a passagem inteira: entrar ou sair dele troca todos os trechos.
          const todos = isBus(v) || isBus(d.airline);
          setD((p) => ({
            ...p,
            airline: v,
            legs: p.legs.map((l) => ({
              ...l,
              airline: todos || l.airline === p.airline ? v : l.airline,
            })),
          }));
        }}
      >
        <SemEscolha valor={d.airline} />
        {AIRLINES.map((a) => (
          <option key={a.code} value={a.code}>
            {a.name}
          </option>
        ))}
        <option value={BUS}>Ônibus</option>
      </select>
      <ErroAqui chave="airline" />
    </label>
  );
}

function Trecho({
  l,
  n,
  bus,
  setLeg,
  remover,
}: {
  l: LegDraft;
  n: number;
  bus: boolean;
  setLeg: (patch: Partial<LegDraft>) => void;
  remover: (() => void) | null;
}) {
  const campo = campoDoTrecho(n);
  return (
    <div className="border-linha bg-superficie flex flex-col gap-3 rounded-lg border p-3">
      <p className="font-placa text-base font-semibold" aria-hidden>
        Trecho {n}
      </p>
      <div className="grid grid-cols-2 gap-3">
        {campo(
          "De",
          "origin",
          (id, m) => (
            <>
              <input
                {...m}
                id={id}
                className={input}
                list="aeroportos"
                placeholder="SDU"
                value={l.origin}
                onChange={(e) => setLeg({ origin: e.target.value.toUpperCase().slice(0, 3) })}
              />
              <PerguntaDaCidade texto={l.origin} escolher={(iata) => setLeg({ origin: iata })} />
            </>
          ),
          true,
        )}
        {campo(
          "Para",
          "destination",
          (id, m) => (
            <>
              <input
                {...m}
                id={id}
                className={input}
                list="aeroportos"
                placeholder="CGH"
                value={l.destination}
                onChange={(e) => setLeg({ destination: e.target.value.toUpperCase().slice(0, 3) })}
              />
              <PerguntaDaCidade
                texto={l.destination}
                escolher={(iata) => setLeg({ destination: iata })}
              />
            </>
          ),
          true,
        )}
        {campo(
          "Partida (hora local)",
          "departure_local",
          (id, m) => (
            <input
              {...m}
              id={id}
              className={input}
              type="datetime-local"
              value={l.departure_local}
              onChange={(e) => setLeg({ departure_local: e.target.value })}
            />
          ),
          true,
        )}
        {campo("Chegada (hora local)", "arrival_local", (id, m) => (
          <input
            {...m}
            id={id}
            className={input}
            type="datetime-local"
            value={l.arrival_local}
            onChange={(e) => setLeg({ arrival_local: e.target.value })}
          />
        ))}
        <DetalhesDoTrecho l={l} n={n} bus={bus} setLeg={setLeg} />
      </div>
      {remover ? (
        <button
          type="button"
          className="text-apagado hover:text-texto-forte min-h-11 self-start text-sm underline underline-offset-4"
          onClick={remover}
        >
          Remover trecho
        </button>
      ) : null}
    </div>
  );
}

/**
 * Um campo do trecho: rótulo (com * fora do nome que o leitor de tela lê), o controle e,
 * quando é o campo do erro, a mensagem logo embaixo (M1).
 */
function CampoDoTrecho({
  rotulo,
  chave,
  obrigatorio = false,
  children,
}: {
  rotulo: string;
  chave: string;
  obrigatorio?: boolean;
  children: (id: string, m: ReturnType<ReturnType<typeof useMarcas>>) => React.ReactNode;
}) {
  const id = useId();
  const marca = useMarcas();
  return (
    <div className={label}>
      <span className="flex gap-1">
        <label htmlFor={id}>{rotulo}</label>
        {obrigatorio ? <Obrigatorio /> : null}
      </span>
      {children(id, marca(chave))}
      <ErroAqui chave={chave} />
    </div>
  );
}

/**
 * "RIO não é código de aeroporto. Qual destes?" com um botão por aeroporto da cidade (M3).
 * Um toque troca as 3 letras pelo código. Nada quando o texto é código ou não é cidade.
 */
function PerguntaDaCidade({
  texto,
  escolher,
}: {
  texto: string;
  escolher: (iata: string) => void;
}) {
  const pergunta = useId();
  const opcoes = aeroportosDaCidade(texto);
  if (!opcoes.length) return null;
  return (
    <div role="group" aria-labelledby={pergunta} className="flex flex-col gap-2">
      <p id={pergunta} className="text-texto-medio text-sm font-normal">
        {perguntaDaCidade(texto, opcoes)}
      </p>
      {opcoes.map((a) => (
        <button
          key={a.iata}
          type="button"
          onClick={() => escolher(a.iata)}
          className="border-linha-forte text-texto-forte hover:border-texto-forte flex min-h-11 flex-col items-start rounded-lg border px-3 py-2 text-left"
        >
          <span className="font-semibold">{a.iata}</span>
          <span className="text-texto-medio text-sm font-normal">
            {a.nome.startsWith(a.cidade) ? a.nome : `${a.cidade}, ${a.nome}`}
          </span>
        </button>
      ))}
    </div>
  );
}

/** `campo(rotulo, chave, controle, obrigatorio)` de um trecho: o nome do campo continua "De", "Para"… */
function campoDoTrecho(n: number) {
  function campo(
    rotulo: string,
    chave: keyof LegDraft,
    el: (id: string, m: ReturnType<ReturnType<typeof useMarcas>>) => React.ReactNode,
    obrigatorio = false,
  ) {
    return (
      <CampoDoTrecho rotulo={rotulo} chave={`legs.${n - 1}.${chave}`} obrigatorio={obrigatorio}>
        {el}
      </CampoDoTrecho>
    );
  }
  return campo;
}

/** Ônibus: pontos de embarque e desembarque. Voo: número e companhia do trecho. */
function DetalhesDoTrecho({
  l,
  n,
  bus,
  setLeg,
}: {
  l: LegDraft;
  n: number;
  bus: boolean;
  setLeg: (patch: Partial<LegDraft>) => void;
}) {
  const campo = campoDoTrecho(n);
  return bus ? (
    <>
      {campo("Ponto de embarque", "origin_place", (id, m) => (
        <input
          {...m}
          id={id}
          className={input}
          placeholder="Ex.: Barra Funda"
          maxLength={80}
          value={l.origin_place ?? ""}
          onChange={(e) => setLeg({ origin_place: e.target.value })}
        />
      ))}
      {campo("Ponto de desembarque", "destination_place", (id, m) => (
        <input
          {...m}
          id={id}
          className={input}
          placeholder="Ex.: Leblon"
          maxLength={80}
          value={l.destination_place ?? ""}
          onChange={(e) => setLeg({ destination_place: e.target.value })}
        />
      ))}
    </>
  ) : (
    <>
      {campo("Voo", "flight_number", (id, m) => (
        <input
          {...m}
          id={id}
          className={input}
          placeholder="AD 4512"
          value={l.flight_number}
          onChange={(e) => setLeg({ flight_number: e.target.value.toUpperCase() })}
        />
      ))}
      {campo("Companhia do trecho", "airline", (id, m) => (
        <select
          {...m}
          id={id}
          className={input}
          value={l.airline}
          onChange={(e) => setLeg({ airline: e.target.value })}
        >
          <SemEscolha valor={l.airline} />
          {AIRLINES.map((a) => (
            <option key={a.code} value={a.code}>
              {a.name}
            </option>
          ))}
        </select>
      ))}
    </>
  );
}

/**
 * Compra: localizador, valor e data à vista; o que se usa menos ("Onde comprou",
 * vendedor, etiqueta, observações) fica recolhido em "Mais sobre a compra".
 */
function Compra({ d, set, bus }: { d: BookingDraft; set: Set; bus: boolean }) {
  const marca = useMarcas();
  const isMiles = d.channel === "miles";
  const currency = d.currency ?? "BRL";
  const currencySelect = (
    <select
      {...marca("currency")}
      className={`${input} w-24`}
      value={currency}
      aria-label="Moeda"
      onChange={(e) => set("currency", e.target.value)}
    >
      {currency === "" ? <option value="">moeda?</option> : null}
      {[...new Set([...CURRENCIES, currency])].filter(Boolean).map((c) => (
        <option key={c} value={c}>
          {c === "BRL" ? "R$" : c}
        </option>
      ))}
    </select>
  );
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="font-placa mb-1 text-lg font-semibold">
        Compra <span className="text-apagado font-sans text-sm font-normal">opcional</span>
      </legend>
      <div className="grid grid-cols-2 gap-3">
        <label className={label}>
          Localizador
          <input
            {...marca("locator")}
            className={input}
            value={d.locator}
            onChange={(e) => set("locator", e.target.value.toUpperCase())}
          />
          <ErroAqui chave="locator" />
        </label>
        <label className={label}>
          Data da compra
          <input
            {...marca("purchased_on")}
            className={input}
            type="date"
            value={d.purchased_on}
            onChange={(e) => set("purchased_on", e.target.value)}
          />
          <ErroAqui chave="purchased_on" />
        </label>
        {isMiles ? (
          <>
            <label className={label}>
              Milhas
              <input
                {...marca("miles")}
                className={input}
                inputMode="numeric"
                value={d.miles}
                onChange={(e) => set("miles", e.target.value.replace(/\D/g, ""))}
              />
              <ErroAqui chave="miles" />
            </label>
            <label className={label}>
              Taxas
              <div className="flex gap-2">
                <input
                  {...marca("taxes")}
                  className={input}
                  inputMode="decimal"
                  value={d.taxes}
                  onChange={(e) => set("taxes", e.target.value)}
                />
                {currencySelect}
              </div>
              <ErroAqui chave="taxes" />
              <ErroAqui chave="currency" />
            </label>
          </>
        ) : (
          <label className={`${label} col-span-2`}>
            Valor pago
            <div className="flex gap-2">
              <input
                {...marca("amount")}
                className={input}
                inputMode="decimal"
                placeholder="0,00"
                value={d.amount}
                onChange={(e) => set("amount", e.target.value)}
              />
              {currencySelect}
            </div>
            <ErroAqui chave="amount" />
            <ErroAqui chave="currency" />
          </label>
        )}
      </div>
      {currency === "" ? (
        <p className="text-erro text-sm">
          Não consegui identificar a moeda do valor. Escolha a moeda ao lado dele.
        </p>
      ) : currency !== "BRL" ? (
        <p className="text-apagado text-sm">
          Valor em {currency}: fica guardado nessa moeda e não entra na soma de gastos em reais.
        </p>
      ) : null}
      <MaisSobreACompra d={d} set={set} bus={bus} />
    </fieldset>
  );
}

/** O que se usa menos na compra, recolhido: onde comprou, vendedor, etiqueta, observações. */
function MaisSobreACompra({ d, set, bus }: { d: BookingDraft; set: Set; bus: boolean }) {
  const isMiles = d.channel === "miles";
  return (
    <details className="group border-linha border-t pt-1" open={isMiles || undefined}>
      <summary className="text-texto-forte flex min-h-11 cursor-pointer list-none items-center gap-2 py-1 text-sm font-medium">
        <span aria-hidden className="text-apagado transition-transform group-open:rotate-90">
          ›
        </span>
        <span className="flex flex-col">
          <span>Mais sobre a compra</span>
          <span className="text-apagado font-normal">
            Onde comprou, vendedor, etiqueta e observações
          </span>
        </span>
      </summary>
      <div className="grid grid-cols-2 gap-3 pt-2">
        <label className={label}>
          Onde comprou
          <select
            className={input}
            value={d.channel}
            onChange={(e) => set("channel", e.target.value as BookingDraft["channel"])}
          >
            {CHANNELS.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          {bus ? "Empresa de ônibus" : "Vendedor"}
          <input
            className={input}
            placeholder={bus ? "Ex.: nome da viação" : "Ex.: 123milhas, Smiles"}
            value={d.seller}
            onChange={(e) => set("seller", e.target.value)}
          />
        </label>
        <label className={label}>
          Etiqueta
          <select
            className={input}
            value={d.tag}
            onChange={(e) => set("tag", e.target.value as BookingDraft["tag"])}
          >
            <option value="personal">Pessoal</option>
            <option value="work">Trabalho</option>
          </select>
        </label>
        <label className={`${label} col-span-2`}>
          Observações
          <textarea
            className={input}
            rows={2}
            value={d.notes}
            onChange={(e) => set("notes", e.target.value)}
          />
        </label>
      </div>
    </details>
  );
}

/**
 * Passagem aberta de um dia do Calendário: a data veio pronta, mas a hora começa em
 * 00:00. "Salvar passagem" só funciona depois de "Conferi a hora da partida".
 */
function ConferirHora({
  conferi,
  onConferir,
}: {
  conferi: boolean;
  onConferir: (v: boolean) => void;
}) {
  return (
    <div className="border-linha-forte bg-fundo-sutil flex flex-col gap-1 rounded-lg border p-3">
      <Estado tom="confira">Confira a hora da partida</Estado>
      <p className="text-texto-medio pl-7 text-sm">
        A data veio do Calendário; a hora começa em 00:00. Troque pela hora do voo, no horário do
        aeroporto.
      </p>
      <label className="text-texto-forte flex min-h-11 items-center gap-3 pl-7 font-medium">
        <input
          type="checkbox"
          className="accent-marca h-5 w-5 shrink-0"
          checked={conferi}
          onChange={(e) => onConferir(e.target.checked)}
        />
        Conferi a hora da partida
      </label>
    </div>
  );
}

/** Aeroporto fora das listas: os horários dele valem como de Brasília; a pessoa confere. */
function AvisoAeroporto({
  aeroportos,
  conferi,
  onConferir,
}: {
  aeroportos: string[];
  conferi: boolean;
  onConferir: (v: boolean) => void;
}) {
  const marca = useMarcas();
  return (
    <div className="border-linha-forte bg-fundo-sutil flex flex-col gap-2 rounded-lg border p-3 text-sm">
      <p className="text-texto-forte flex gap-2">
        <span aria-hidden className="font-semibold">
          ⚠
        </span>
        <span>
          <span className="font-semibold">Confira os horários. </span>
          Não conheço o aeroporto {aeroportos.join(", ")}. Informe os horários de{" "}
          {aeroportos.join(", ")} no horário de Brasília. Os demais aeroportos continuam no horário
          local de cada um.
        </span>
      </p>
      <label className="text-texto-forte flex min-h-11 items-center gap-2 font-medium">
        <input
          {...marca("confirm_unknown_airports")}
          type="checkbox"
          className="h-5 w-5"
          checked={conferi}
          onChange={(e) => onConferir(e.target.checked)}
        />
        Conferi os horários
      </label>
      <ErroAqui chave="confirm_unknown_airports" />
    </div>
  );
}
