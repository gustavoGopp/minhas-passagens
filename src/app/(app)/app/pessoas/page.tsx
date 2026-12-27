import Link from "next/link";
import { Suspense } from "react";
import { AvisoDoEndereco } from "@/components/aviso-do-endereco";
import {
  Abridor,
  acaoDeLinha,
  bloco,
  Esperando,
  Estado,
  LinkButton,
  lista,
  SectionTitle,
} from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { listIntegrationsPublic } from "@/lib/integrations/repo";
import { porPessoa } from "@/lib/pessoas/busca";
import { listarBuscas } from "@/lib/pessoas/repo";
import { listChecks } from "@/lib/prices/repo";
import { getProfile } from "@/lib/profiles/repo";
import { DEFAULT_TZ } from "@/lib/trips/draft";
import { utcToLocal } from "@/lib/trips/time";
import { buscasNaTela } from "./_partes/dados";
import { LinhaDeBusca } from "./_partes/linha";

export const metadata = { title: "Pessoas" };

type Busca = Promise<Record<string, string | string[] | undefined>>;

/**
 * Pessoas: os preços que se olha para a família e os amigos. Nada daqui entra na rotina, no
 * Início, no resumo de domingo ou em Dinheiro (14 exemplos aprovados em 27/12/2026).
 */
export default function PessoasPage({ searchParams }: { searchParams: Busca }) {
  return (
    <main className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-placa text-3xl font-bold">Pessoas</h1>
        <LinkButton href="/app/pessoas/nova" variant="secondary">
          + Nova busca
        </LinkButton>
      </div>
      <AvisoDoEndereco busca={searchParams} tipo="busca" parametro="salvo" />
      <Suspense fallback={<Esperando />}>
        <Conteudo />
      </Suspense>
    </main>
  );
}

async function Conteudo() {
  const user = await getCurrentUser();
  const [buscas, perfil, chaves] = await Promise.all([
    listarBuscas(user.id),
    getProfile(user.id),
    listIntegrationsPublic(user.id),
  ]);
  if (!buscas.length) return <Vazia />;
  const checks = await listChecks(
    user.id,
    buscas.map((b) => b.id),
  );
  const hoje = utcToLocal(new Date().toISOString(), perfil?.timezone || DEFAULT_TZ).slice(0, 10);
  const { pessoas, encerradas } = porPessoa(await buscasNaTela(user.id, { buscas, checks, hoje }));
  return (
    <>
      {chaves.some((c) => c.provider === "travelpayouts") ? null : (
        <div className="flex flex-col items-start">
          <Estado tom="problema">Falta a chave da fonte de preços.</Estado>
          <Link href="/app/ajustes?ver=chaves" className={acaoDeLinha}>
            Pôr a chave <span aria-hidden>›</span>
          </Link>
        </div>
      )}
      {pessoas.map(({ para, buscas: dela }, i) => (
        <section key={para} aria-labelledby={`pessoa-${i}`} className="flex flex-col gap-2">
          <SectionTitle id={`pessoa-${i}`}>{para}</SectionTitle>
          <ul className={lista}>
            {dela.map((b) => (
              <LinhaDeBusca key={b.id} busca={b} />
            ))}
          </ul>
        </section>
      ))}
      {encerradas.length ? (
        <details className="group">
          <Abridor>
            Ver {encerradas.length === 1 ? "1 encerrada" : `${encerradas.length} encerradas`}
          </Abridor>
          <ul className={`${lista} mt-1`}>
            {encerradas.map((b) => (
              <LinhaDeBusca key={b.id} busca={b} nome />
            ))}
          </ul>
        </details>
      ) : null}
    </>
  );
}

function Vazia() {
  return (
    <section className={`${bloco} flex flex-col items-start gap-3`}>
      <h2 className="font-placa text-xl font-bold">Vai comprar para alguém?</h2>
      <p className="text-texto-medio">
        Diga para quem é, os dias e até quanto pagar. O app olha o preço todo dia e avisa, sem mexer
        na sua rotina.
      </p>
      <LinkButton href="/app/pessoas/nova">Criar a primeira busca</LinkButton>
    </section>
  );
}
