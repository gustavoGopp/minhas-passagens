import { Janela } from "@/components/ceu";
import { Estado } from "@/components/ui";
import type { Bloco, Viagem } from "@/lib/conversa/blocos";

/** As peças da resposta: a viagem como no painel de partidas, valores grandes e campos. */
export function Blocos({ blocos }: { blocos: Bloco[] }) {
  // Uma viagem só ganha a hora grande; em lista, a linha é mais baixa.
  const uma = blocos.filter((b) => b.tipo === "viagem").length === 1;
  return (
    <ul className="divide-linha border-linha flex flex-col divide-y border-t">
      {blocos.map((b, i) => (
        <li key={i} className="py-3">
          <Peca bloco={b} grande={uma} />
        </li>
      ))}
    </ul>
  );
}

function Peca({ bloco, grande }: { bloco: Bloco; grande: boolean }) {
  switch (bloco.tipo) {
    case "viagem":
      return <LinhaDaViagem v={bloco} grande={grande} />;
    case "valor":
      return (
        <p className="flex flex-col">
          <span className="text-apagado text-sm">{bloco.nome}</span>
          <span className="font-placa text-texto-forte text-4xl font-semibold tabular-nums">
            {bloco.valor}
          </span>
        </p>
      );
    case "campo":
      return (
        <p className="flex flex-wrap items-baseline justify-between gap-x-4">
          <span className="text-apagado">{bloco.nome}</span>{" "}
          <span className="text-texto-medio">
            {bloco.antes ? <>de {bloco.antes} para </> : null}
            <b className="font-placa text-texto-forte text-lg font-semibold">{bloco.valor}</b>
          </span>
        </p>
      );
    case "nota":
      return <p className="text-texto-medio text-sm">{bloco.texto}</p>;
  }
}

function LinhaDaViagem({ v, grande }: { v: Viagem; grande: boolean }) {
  return (
    <div className="flex items-start gap-3.5">
      <Janela
        origem={v.rota.slice(0, 3)}
        hora={v.hora}
        className={grande ? "h-20 w-15 rounded-[20px]" : undefined}
      />
      <div className="flex min-w-0 flex-col gap-1">
        <p className="font-placa text-texto-forte flex flex-wrap items-baseline gap-3 font-semibold">
          <span
            className={`tabular-nums ${grande ? "text-5xl leading-none font-bold" : "text-2xl"}`}
          >
            {v.hora}
          </span>{" "}
          <span className={grande ? "text-2xl" : "text-xl"}>{v.rota}</span>
        </p>
        <p className="text-texto-forte font-medium">
          {v.dia}
          <span className="text-apagado font-normal"> · {v.falta}</span>
        </p>
        <p className="text-texto-medio text-sm">
          {v.quem}
          {v.codigo ? (
            <>
              {" · código "}
              <b className="font-placa text-texto-forte text-base font-semibold tracking-[0.08em]">
                {v.codigo}
              </b>
            </>
          ) : null}
        </p>
        {v.nota ? <p className="text-texto-medio text-sm">{v.nota}</p> : null}
        {v.checkin ? (
          <p className="text-sm">
            <Estado tom="ok">
              {v.checkin === "aberto" ? "Check-in aberto" : "Check-in feito"}
            </Estado>
          </p>
        ) : null}
      </div>
    </div>
  );
}
