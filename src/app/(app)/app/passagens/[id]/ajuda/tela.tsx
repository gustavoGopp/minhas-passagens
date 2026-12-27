import Link from "next/link";
import { notFound } from "next/navigation";
import { LinhaDeViagem } from "@/components/linha-de-viagem";
import { SectionTitle, Voltar, acaoDeLinha, bloco, lista } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { TELA_DE_IMPORTAR } from "@/lib/mail/mudancas";
import { ajudaDoVoo } from "@/lib/protecao/direitos";
import { casoDoEndereco } from "@/lib/protecao/tela";
import { getTrip } from "@/lib/trips/repo";
import { CopiarPedido } from "./copiar-pedido";
import { ProximosVoos } from "./proximos-voos";

type Busca = Parameters<typeof casoDoEndereco>[0];

/** O que pedir quando a companhia cancela, atrasa ou muda o voo ("Compra protegida", `?ajuda=1`). */
export async function Ajuda({ id, busca }: { id: string; busca: Busca }) {
  const user = await getCurrentUser();
  const endereco = casoDoEndereco(busca);
  if (!endereco) notFound();
  const viagem = await getTrip(user.id, id);
  const voo = viagem?.flights.find((f) => f.id === endereco.voo);
  if (!viagem || !voo) notFound();
  const ajuda = ajudaDoVoo({
    caso: endereco.caso,
    voo,
    passagem: viagem.booking,
    now: new Date().toISOString(),
  });

  return (
    <>
      <Voltar solto href={`/app/passagens/${id}`}>
        Passagem
      </Voltar>
      <h1 className="font-placa text-3xl font-bold">{ajuda.titulo}</h1>
      <div className={lista}>
        <LinhaDeViagem f={voo} companhia />
      </div>

      <section aria-labelledby="escolhas" className="flex flex-col gap-2">
        <SectionTitle id="escolhas">
          {ajuda.saidas.length ? "Você pode escolher" : "O que fazer"}
        </SectionTitle>
        {ajuda.saidas.length ? (
          <ol className={lista}>
            {ajuda.saidas.map((s, i) => (
              <li key={s} className="flex items-center gap-4 py-3">
                <span
                  aria-hidden
                  className="bg-ceu-fundo text-ceu font-placa flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-lg font-bold"
                >
                  {i + 1}
                </span>
                <span className="text-lg">{s}</span>
              </li>
            ))}
          </ol>
        ) : null}
        {ajuda.notas.map((n) => (
          <p key={n} className={ajuda.saidas.length ? "text-apagado" : bloco}>
            {n}
          </p>
        ))}
      </section>

      {ajuda.pedido ? (
        <section aria-labelledby="titulo-do-pedido" className="flex flex-col gap-2">
          <SectionTitle id="titulo-do-pedido">Pedido pronto</SectionTitle>
          <div className={`${bloco} flex flex-col gap-4`}>
            <CopiarPedido pedido={ajuda.pedido} />
            <p className="text-apagado">Mande à companhia ou mostre no balcão.</p>
          </div>
        </section>
      ) : null}

      {ajuda.saidas.length ? (
        <section aria-labelledby="proximos" className="flex flex-col gap-2">
          <SectionTitle id="proximos">
            Próximos voos, {voo.origin} → {voo.destination}
          </SectionTitle>
          <ProximosVoos passagem={id} voo={voo.id} />
        </section>
      ) : null}

      {ajuda.espera.length ? (
        <section aria-labelledby="espera" className="flex flex-col gap-2">
          <SectionTitle id="espera">Enquanto espera, a companhia deve</SectionTitle>
          <ul className={lista}>
            {ajuda.espera.map((e) => (
              <li key={e} className="py-3">
                {e}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="flex flex-col items-start">
        <p className="text-apagado">Resolveu? Atualize a passagem:</p>
        <Link href={TELA_DE_IMPORTAR} className={acaoDeLinha}>
          Pelo e-mail da companhia <span aria-hidden>›</span>
        </Link>
        <Link href={`/app/passagens/${id}?editar=1`} className={acaoDeLinha}>
          À mão <span aria-hidden>›</span>
        </Link>
      </div>
    </>
  );
}
