import Link from "next/link";
import { Janela } from "@/components/ceu";
import { Estado } from "@/components/ui";
import type { Bloco, Falta, Viagem } from "@/lib/conversa/blocos";

/**
 * As peças da resposta: a viagem como no painel de partidas, o trecho que falta como um lugar
 * vazio (igual a "Próximas semanas"), valores grandes e campos.
 */
export function Blocos({ blocos }: { blocos: Bloco[] }) {
  // Uma viagem só ganha a hora grande; em lista, a linha é mais baixa.
  const uma = blocos.filter((b) => b.tipo === "viagem").length === 1;
  // Só lugares vazios: cada um já tem o seu contorno, sem linha no meio.
  const vazios = blocos.every((b) => b.tipo === "falta");
  return (
    <ul
      className={`border-linha flex flex-col border-t ${vazios ? "gap-2 pt-3" : "divide-linha divide-y"}`}
    >
      {blocos.map((b, i) => (
        <li key={i} className={vazios ? "" : "py-3"}>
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
    case "falta":
      return <LugarVazio f={bloco} />;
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

/** O trecho por comprar: o toque abre a compra do voo visto ou, sem ele, o monitor. */
function LugarVazio({ f }: { f: Falta }) {
  return (
    <Link
      href={f.href}
      className="border-linha-forte hover:border-ceu hover:bg-fundo-sutil flex min-w-0 items-center justify-between gap-3 rounded-xl border-[1.5px] border-dashed p-3"
    >
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-texto-forte font-semibold">
          {f.nome}: falta comprar, {f.datas}
        </span>{" "}
        <span className="text-texto-medio text-sm">
          {f.rota}
          {f.preco ? ` · ${f.preco.quando}` : " · sem preço visto nos últimos dias"}
        </span>
      </span>{" "}
      <span className="font-placa text-texto-forte shrink-0 text-xl font-semibold tabular-nums">
        {f.preco ? f.preco.valor : <span aria-hidden>›</span>}
      </span>
    </Link>
  );
}
