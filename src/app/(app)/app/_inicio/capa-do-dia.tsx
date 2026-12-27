import Link from "next/link";
import { CartaoDeEmbarque } from "@/components/cartao-de-embarque";
import { Checkin } from "@/components/checkin";
import { CopiarLocalizador } from "@/components/copiar-localizador";
import { lista, acaoDeLinha, Estado } from "@/components/ui";
import { airportTimeZone } from "@/lib/airports";
import type { CartaoDoTrecho } from "@/lib/cartao-de-embarque";
import type { Capa, OutroVoo, VooDoDia } from "@/lib/dia-do-voo/capa";
import { TELA_DE_IMPORTAR } from "@/lib/mail/mudancas";
import { DEFAULT_TZ, type FlightRow } from "@/lib/trips/draft";
import { Ceu } from "@/components/ceu";
import { SemInternet } from "./virada";

/**
 * A tela do dia do voo (docs/DESIGN.md, "Dia do voo"): no lugar do Início, só o voo, com o
 * céu da hora da saída. O que muda o caminho da pessoa (aeroporto fora do costume, e-mail
 * por conferir) vem antes da hora. As regras estão em `src/lib/dia-do-voo/capa.ts`; a
 * página sem internet (src/app/offline/route.ts) repete este desenho.
 */
export function CapaDoDia({
  capa,
  f,
  cartoes,
  now,
}: {
  capa: Capa;
  f: FlightRow;
  /** Os trechos do dia que podem ter cartão de embarque. */
  cartoes: CartaoDoTrecho[];
  now: string;
}) {
  const { voo } = capa;
  const alerta = capa.diferente.length > 0;
  return (
    <section
      aria-label={`${voo.onibus ? "Ônibus" : "Voo"} do dia: ${voo.de.codigo} para ${voo.para.codigo}`}
      className="flex flex-col gap-5"
    >
      <Ceu
        ceu={voo.ceu}
        className={`-mx-4 -mt-6 overflow-hidden lg:mx-0 lg:mt-0 lg:h-72 lg:rounded-lg ${
          alerta || voo.mudanca ? "h-[20svh] min-h-32" : "h-[28svh] min-h-40"
        }`}
      />
      <SemInternet salvoEm={Date.parse(now)} />
      <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[minmax(0,1fr)_17rem] lg:items-start lg:gap-10">
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-3">
            <h1 className="text-apagado text-lg">{capa.dia}</h1>
            <Link href={`/app/passagens/${voo.bookingId}`} className={acaoDeLinha}>
              Detalhes <span aria-hidden>›</span>
            </Link>
          </div>
          {voo.mudanca ? <PorConferir texto={voo.mudanca} ajuda={voo.ajuda} /> : null}
          {capa.diferente.map((d) => (
            <p
              key={d}
              className="font-placa text-texto-forte mb-2 text-4xl leading-tight font-bold text-balance sm:text-5xl"
            >
              {d}
            </p>
          ))}
          <p
            className={`font-placa text-texto-forte -ml-1 leading-none font-bold tracking-tight tabular-nums ${
              alerta ? "text-7xl" : "text-[7rem] sm:text-[8.5rem]"
            }`}
          >
            {voo.hora}
          </p>
          <Rota voo={voo} saiu={capa.saiu} />
          {capa.previsto ? (
            <p className="text-texto-forte text-lg font-semibold">{capa.previsto}</p>
          ) : null}
        </div>
        <div className="flex flex-col gap-3">
          {voo.localizador ? <Localizador voo={voo} /> : null}
          {capa.checkin === "nenhum" || capa.saiu ? null : (
            <div className="flex flex-col gap-2">
              <Checkin f={f} tz={airportTimeZone(f.origin) ?? DEFAULT_TZ} now={now} />
            </div>
          )}
          {cartoes.map((c) => (
            <CartaoDeEmbarque
              key={c.flightId}
              trecho={c}
              principal={c.flightId === f.id && capa.checkin !== "aberto"}
            />
          ))}
          {capa.igual ? <p className="text-texto-forte">{capa.igual}</p> : null}
          <p className="text-apagado text-sm">
            {voo.onibus
              ? "Horário da passagem. Confirme na rodoviária."
              : "Horário da passagem. Confirme no painel do aeroporto."}
          </p>
        </div>
      </div>
      {capa.depois.length ? (
        <ul aria-label="Também neste dia" className={lista}>
          {capa.depois.map((v) => (
            <Depois key={v.id} v={v} mesmaHora={v.sai === voo.sai} />
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function PorConferir({ texto, ajuda }: { texto: string; ajuda?: string }) {
  return (
    <Link
      href={ajuda ?? TELA_DE_IMPORTAR}
      className="border-linha-forte bg-superficie mb-2 flex min-h-12 flex-wrap items-center justify-between gap-x-3 rounded-lg border px-3 py-2"
    >
      <Estado tom="confira">{texto}</Estado>{" "}
      <span className="font-placa text-texto-forte font-semibold underline underline-offset-4">
        {ajuda ? "Ver ajuda" : "Conferir"}
      </span>
    </Link>
  );
}

function Rota({ voo, saiu }: { voo: VooDoDia; saiu: boolean }) {
  const chega = voo.chegada && !saiu ? `chega ${voo.chegada}` : null;
  return (
    <>
      <p className="flex flex-wrap items-baseline gap-x-3">
        <span className="font-placa text-texto-forte text-3xl font-semibold">
          {voo.de.codigo} → {voo.para.codigo}
        </span>
        {voo.quem ? <span className="text-texto-medio text-lg">{voo.quem}</span> : null}
      </p>
      {voo.onibus ? (
        <dl className="mt-1 grid grid-cols-[auto_1fr] items-baseline gap-x-3">
          <dt className="text-apagado">Embarque</dt>
          <dd className="font-placa text-texto-forte text-2xl font-semibold">
            {voo.embarque ?? voo.de.codigo}
          </dd>
          <dt className="text-apagado">Desembarque</dt>
          <dd className="text-texto-medio">
            {[voo.desembarque ?? voo.para.codigo, chega].filter(Boolean).join(", ")}
          </dd>
        </dl>
      ) : (
        <p className="text-texto-medio">
          {[`${voo.de.nome} para ${voo.para.nome}`, chega].filter(Boolean).join(", ")}
        </p>
      )}
    </>
  );
}

function Localizador({ voo }: { voo: VooDoDia }) {
  const id = `localizador-${voo.id}`;
  return (
    <div>
      <p className="text-apagado text-sm">{voo.onibus ? "Reserva" : "Localizador"}</p>
      <p className="flex items-center gap-2">
        <b
          id={id}
          className="font-placa text-texto-forte text-4xl font-semibold tracking-[0.12em] break-all"
        >
          {voo.localizador}
        </b>
        <CopiarLocalizador codigo={voo.localizador ?? ""} alvoId={id} />
      </p>
    </div>
  );
}

/** O outro voo do dia, numa linha; na mesma hora, é outra passagem do mesmo voo. */
function Depois({ v, mesmaHora }: { v: OutroVoo; mesmaHora: boolean }) {
  return (
    <li>
      <Link
        href={`/app/passagens/${v.bookingId}`}
        className="hover:bg-fundo-sutil -mx-2 flex min-h-12 flex-wrap items-baseline gap-x-3 rounded-lg px-2 py-2.5"
      >
        <span className="text-apagado">{v.outroDia ?? (mesmaHora ? "Também" : "Depois")}</span>
        <span className="font-placa text-texto-forte text-xl font-semibold tabular-nums">
          {v.hora}
        </span>
        <span className="font-placa text-texto-forte text-lg font-semibold">
          {v.de.codigo} → {v.para.codigo}
        </span>
        <span className="text-apagado">{[v.quem, v.localizador].filter(Boolean).join(", ")}</span>
        {v.situacao === "aberto" ? <Estado tom="ok">Check-in aberto</Estado> : null}
      </Link>
    </li>
  );
}
