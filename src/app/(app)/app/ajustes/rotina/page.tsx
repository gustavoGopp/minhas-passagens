import { Suspense } from "react";
import { bloco, Esperando, LinkButton, Voltar } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { listMonitors } from "@/lib/prices/repo";
import { PONTE_AEREA } from "@/lib/prices/rule";
import { cidadeDe, cidadeDoTrecho } from "@/lib/prices/resolvidas";
import { getProfile } from "@/lib/profiles/repo";
import { planoDaRotina, rotinaNaTela, type DaRotina } from "@/lib/rotina/rotina";
import { DEFAULT_TZ } from "@/lib/trips/draft";
import { utcToLocal } from "@/lib/trips/time";
import { RotinaForm } from "./rotina-form";

export const metadata = { title: "Sua rotina" };

/** A rotina escrita uma vez: quando vai, quando volta e até quanto paga. */
export default function RotinaPage() {
  return (
    <main className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <Voltar href="/app/ajustes">Ajustes</Voltar>
        <h1 className="font-placa text-3xl font-bold">Sua rotina</h1>
      </div>
      <Suspense fallback={<Esperando />}>
        <Rotina />
      </Suspense>
    </main>
  );
}

/** Quem ainda não tem rotina começa sem dia marcado; no Rio e em São Paulo, pela ponte aérea. */
function rotinaVazia(homeCity: string): DaRotina {
  const casa = cidadeDoTrecho(homeCity);
  const { rioSp, spRio } = PONTE_AEREA;
  const [ida, volta] = cidadeDe(spRio.origin) === casa ? [spRio, rioSp] : [rioSp, spRio];
  const naPonte = cidadeDe(ida.origin) === casa;
  const lado = (l: typeof ida) => ({
    origin: naPonte ? l.origin : "",
    destination: naPonte ? l.destination : "",
    slots: [],
  });
  return {
    ida: lado(ida),
    volta: lado(volta),
    teto_cents: 0,
    margem_cents: 0,
    airlines: ["AD", "G3", "LA"],
    allow_connections: false,
  };
}

async function Rotina() {
  const user = await getCurrentUser();
  const [monitores, perfil] = await Promise.all([listMonitors(user.id), getProfile(user.id)]);
  const homeCity = perfil?.home_city;
  if (!homeCity)
    return (
      <section className={`${bloco} flex flex-col items-start gap-3`}>
        <p className="text-texto-medio">
          Diga a cidade onde você mora para o app saber o que é ida e o que é volta.
        </p>
        <LinkButton href="/app/ajustes?ver=voce">Dizer minha cidade</LinkButton>
      </section>
    );
  // Com as duas buscas pausadas, a rotina de antes já vem escrita; salvar liga de novo.
  const atual =
    rotinaNaTela(monitores, homeCity) ??
    rotinaNaTela(
      monitores.map((m) => ({ ...m, active: true })),
      homeCity,
    );
  const rotina = atual?.rotina ?? rotinaVazia(homeCity);
  const today = utcToLocal(new Date().toISOString(), perfil.timezone || DEFAULT_TZ).slice(0, 10);
  const plano = planoDaRotina({ rotina, monitores, homeCity, today });
  const repetidos = plano.desligar.length + plano.encurtar.length;
  return (
    // O Next guarda esta tela ao sair dela: rotina salva de novo abre o formulário de novo.
    <RotinaForm
      key={JSON.stringify(rotina)}
      rotina={rotina}
      notas={[
        atual?.tetosDiferentes
          ? "Hoje a ida e a volta têm tetos diferentes. Ao salvar, vale o que está escrito acima para as duas."
          : null,
        repetidos
          ? `Ao salvar, ${repetidos === 1 ? "1 busca de preço repetida para" : `${repetidos} buscas de preço repetidas param`}. O histórico fica guardado.`
          : null,
      ].filter((n) => n !== null)}
    />
  );
}
