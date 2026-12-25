import Link from "next/link";
import { Janela } from "@/components/ceu";
import { monthGrid, MONTH_NAMES, WEEKDAYS_LONG } from "@/lib/calendar/grid";
import type { MarcasDoDia } from "@/lib/calendar/dia";
import { diaComFoco } from "@/lib/calendar/teclado";
import { hrefDia } from "./caminhos";
import { TecladoDaGrade } from "./teclado-da-grade";

const SEMANA_CURTA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

const DESENHO = {
  voo: "M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5Z",
  onibus: "M6 4h12a2 2 0 0 1 2 2v10H4V6a2 2 0 0 1 2-2zM4 11h16M7 19v-3M17 19v-3",
  problema: "M12 4 2.5 20h19zM12 10v4.5M12 17.2v.1",
  sua: "M12 3.5 20.5 12 12 20.5 3.5 12z",
  feriado: "M5 21V4M5 4h12l-2 4 2 4H5",
};

export function Sinal({
  qual,
  className = "",
}: {
  qual: keyof typeof DESENHO;
  className?: string;
}) {
  const cheio = qual === "voo";
  return (
    <svg
      viewBox="0 0 24 24"
      className={`h-4 w-4 shrink-0 ${className}`}
      fill={cheio ? "currentColor" : "none"}
      stroke={cheio ? "none" : "currentColor"}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={DESENHO[qual]} />
    </svg>
  );
}

/** A viagem do dia, na janela com o céu da saída. */
function JanelaDoDia({ v }: { v: MarcasDoDia["viagens"][number] }) {
  return <Janela origem={v.rota.slice(0, 3)} hora={v.hora} className="h-8 w-6 rounded-[9px]" />;
}

/** O que o leitor de tela ouve em cada dia: a data e tudo o que há nele. */
function descricao(dia: string, m: MarcasDoDia | undefined, hoje: boolean): string {
  const semana = WEEKDAYS_LONG[new Date(`${dia}T12:00:00Z`).getUTCDay()];
  const partes = [`de ${MONTH_NAMES[Number(dia.slice(5, 7)) - 1].toLowerCase()}, ${semana}.`];
  if (hoje) partes.push("Hoje.");
  for (const v of m?.viagens ?? [])
    partes.push(
      `${v.onibus ? "Ônibus" : "Voo"} de ${v.rota.replace(" → ", " para ")} às ${v.hora}.`,
    );
  if (m?.problema) partes.push(`Problema: ${m.problema}.`);
  if (m?.feriado) partes.push(`Feriado: ${m.feriado}.`);
  if (m?.facultativo) partes.push(`Ponto facultativo: ${m.facultativo}.`);
  if (m?.sua) partes.push(`Data sua: ${m.sua}.`);
  if (partes.length === (hoje ? 2 : 1)) partes.push("Nada marcado.");
  return ` ${partes.join(" ")}`;
}

function Dia({
  dia,
  m,
  hoje,
  aberto,
  foco,
}: {
  dia: string;
  m: MarcasDoDia | undefined;
  hoje: boolean;
  aberto: boolean;
  /** O único dia na ordem do Tab; os outros se alcançam pelas setas. */
  foco: boolean;
}) {
  const primeira = m?.viagens[0];
  const voo = m?.viagens.find((v) => !v.onibus);
  const temAlgo = Boolean(m?.viagens.length || m?.feriado || m?.problema || m?.sua);
  const nomeDoFeriado = m?.feriado ?? m?.facultativo;
  return (
    <Link
      href={hrefDia(dia)}
      scroll={false}
      data-dia={dia}
      tabIndex={foco ? 0 : -1}
      aria-current={aberto ? "date" : undefined}
      className={`flex h-full min-h-16 flex-col items-start gap-0.5 overflow-hidden rounded-md p-1 text-left sm:min-h-20 sm:p-1.5 ${
        aberto
          ? "bg-sinal text-sobre-sinal ring-sobre-sinal ring-2"
          : m?.feriado
            ? "bg-fundo-sutil hover:bg-marcado"
            : "hover:bg-fundo-sutil"
      }`}
    >
      <span
        className={`font-placa text-base leading-none tabular-nums ${
          temAlgo ? "font-bold" : aberto ? "" : "text-apagado"
        } ${hoje ? "[text-decoration-line:underline] decoration-2 underline-offset-4" : ""}`}
      >
        {Number(dia.slice(8, 10))}
      </span>
      <span className="sr-only">{descricao(dia, m, hoje)}</span>
      <span aria-hidden className="flex flex-wrap items-center gap-0.5 sm:hidden">
        {voo ? <JanelaDoDia v={voo} /> : null}
        {m?.viagens.some((v) => v.onibus) ? <Sinal qual="onibus" /> : null}
        {m?.problema ? <Sinal qual="problema" className={aberto ? "" : "text-erro"} /> : null}
        {nomeDoFeriado ? <Sinal qual="feriado" /> : null}
        {m?.sua ? <Sinal qual="sua" /> : null}
      </span>
      {primeira ? (
        <span aria-hidden className="hidden items-center gap-1.5 sm:flex">
          <JanelaDoDia v={primeira} />
          <span className="flex flex-col">
            <span className="font-placa text-base leading-tight font-semibold tabular-nums">
              {primeira.hora}
              {m!.viagens.length > 1 ? ` +${m!.viagens.length - 1}` : ""}
            </span>
            <span className="text-xs leading-tight whitespace-nowrap">
              {primeira.onibus ? "ônibus" : `→ ${primeira.rota.slice(-3)}`}
            </span>
          </span>
        </span>
      ) : null}
      {m?.problema ? (
        <span
          aria-hidden
          className={`hidden items-center gap-0.5 text-xs leading-tight font-semibold sm:flex ${aberto ? "" : "text-erro"}`}
        >
          <Sinal qual="problema" className="h-3 w-3" />
          {m.problema}
        </span>
      ) : null}
      {nomeDoFeriado ? (
        <span aria-hidden className="hidden w-full truncate text-xs leading-tight sm:block">
          {nomeDoFeriado}
        </span>
      ) : null}
      {m?.sua ? (
        <span aria-hidden className="hidden w-full truncate text-xs leading-tight sm:block">
          ◇ {m.sua}
        </span>
      ) : null}
    </Link>
  );
}

/**
 * Grade do mês (domingo a sábado). Cada dia é um link que abre o dia (`?dia=`); pelo
 * teclado, um dia só entra na ordem do Tab e as setas andam entre os dias.
 */
export function Grade({
  ano,
  mes,
  hoje,
  aberto,
  marcas,
}: {
  ano: number;
  mes: number;
  hoje: string;
  aberto: string | null;
  marcas: Map<string, MarcasDoDia>;
}) {
  const foco = diaComFoco(ano, mes, hoje, aberto);
  return (
    <TecladoDaGrade foco={foco}>
      <p id="dica-teclado" className="sr-only">
        Use as setas para andar entre os dias e Enter para abrir um dia.
      </p>
      <table
        className="w-full table-fixed border-collapse"
        aria-labelledby="mes-titulo"
        aria-describedby="dica-teclado"
      >
        <thead>
          <tr>
            {SEMANA_CURTA.map((d, i) => (
              <th
                key={d}
                scope="col"
                abbr={WEEKDAYS_LONG[i]}
                className="text-apagado border-linha border-b pb-1 text-left text-sm font-normal"
              >
                {d}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {monthGrid(ano, mes).map((semana, si) => (
            <tr key={si} className="border-linha border-b">
              {semana.map((dia, di) => (
                <td key={di} className="h-px p-0.5 align-top">
                  {dia ? (
                    <Dia
                      dia={dia}
                      m={marcas.get(dia)}
                      hoje={dia === hoje}
                      aberto={dia === aberto}
                      foco={dia === foco}
                    />
                  ) : null}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </TecladoDaGrade>
  );
}

/** Legenda dos sinais que aparecem nos dias, no celular. */
export function Legenda() {
  const itens: [keyof typeof DESENHO, string, string][] = [
    ["voo", "voo", ""],
    ["onibus", "ônibus", ""],
    ["problema", "problema", "text-erro"],
    ["feriado", "feriado", ""],
    ["sua", "data sua", ""],
  ];
  return (
    <ul
      aria-label="Sinais do calendário"
      className="text-apagado flex flex-wrap gap-x-4 gap-y-1 text-sm sm:hidden"
    >
      {itens.map(([qual, nome, cor]) => (
        <li key={qual} className="flex items-center gap-1.5">
          {qual === "voo" ? (
            <Janela origem="SDU" hora="09:00" className="h-5 w-4 rounded-md" />
          ) : (
            <Sinal qual={qual} className={cor} />
          )}
          {nome}
        </li>
      ))}
    </ul>
  );
}
