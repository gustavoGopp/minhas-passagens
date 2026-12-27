import Link from "next/link";
import { Suspense } from "react";
import { AvisoDoEndereco } from "@/components/aviso-do-endereco";
import { FaixaDaSemana } from "@/components/faixa-da-semana";
import { Icone, ICONE, Redondo } from "@/components/icones";
import { LogoutButton } from "@/components/logout-button";
import { Abridor, acaoDeLinha, Esperando, lista, LinkButton, Voltar } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { cidadeCurta } from "@/lib/dia-do-voo/janela";
import { reaisCurtos } from "@/lib/prices/lista";
import { listMonitors } from "@/lib/prices/repo";
import { getProfile } from "@/lib/profiles/repo";
import { rotinaNaTela } from "@/lib/rotina/rotina";
import { diasEmPalavras } from "@/lib/rotina/tela";
import { CalendarioDoCelular } from "../calendario/celular/tela";
import {
  DaConta,
  DasChaves,
  DoCalendario,
  DoGmail,
  DoPerfil,
  DosAvisos,
} from "../conta/_partes/situacoes";
import { DeleteAccountForm } from "../conta/delete-account-form";
import { GmailCard } from "../integracoes/gmail-card";
import { Chaves } from "../integracoes/tela";
import { Notificacoes } from "../notificacoes/tela";
import { Perfil } from "../perfil/tela";
import { Conteudo, linha, LinhaQueAbre } from "./_partes/linha";
import { Passos } from "./_partes/passos";

export const metadata = { title: "Ajustes" };

type Busca = Promise<Record<string, string | string[] | undefined>>;

/**
 * Ajustes: a rotina em cima, desenhada e em palavras, e uma linha para cada ajuste, dizendo
 * como ele está agora. Cada linha abre ali mesmo (`?ver=`).
 */
export default function AjustesPage({ searchParams }: { searchParams: Busca }) {
  return (
    <main className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <div className="lg:hidden">
          <Voltar href="/app">Início</Voltar>
        </div>
        <h1 className="font-placa text-3xl font-bold">Ajustes</h1>
      </div>
      <AvisoDoEndereco busca={searchParams} tipo="ajustes" parametro="salvo" />
      <Suspense fallback={<div className="bg-superficie h-60 rounded-3xl" />}>
        <Rotina />
      </Suspense>
      <Suspense fallback={null}>
        <Passos />
      </Suspense>
      <Suspense fallback={<Esperando />}>
        <Linhas searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Rotina() {
  const user = await getCurrentUser();
  const [monitores, perfil] = await Promise.all([listMonitors(user.id), getProfile(user.id)]);
  const atual = rotinaNaTela(monitores, perfil?.home_city ?? null);
  if (!atual)
    return (
      <section
        aria-labelledby="rotina"
        className="bg-superficie flex flex-col items-start gap-3 rounded-3xl p-4 sm:p-5"
      >
        <h2 id="rotina" className="font-placa text-2xl font-bold">
          Sua rotina
        </h2>
        <p className="text-texto-medio">
          Diga em que dias você vai e volta e até quanto paga. O app olha os preços sozinho e mostra
          o que falta comprar.
        </p>
        <LinkButton href="/app/ajustes/rotina" variant="secondary">
          Escrever minha rotina
        </LinkButton>
      </section>
    );
  const { ida, volta, teto_cents } = atual.rotina;
  const [vai, vem] = [diasEmPalavras(ida.slots), diasEmPalavras(volta.slots)];
  return (
    <section
      aria-labelledby="rotina"
      className="bg-superficie flex flex-col gap-4 rounded-3xl p-4 sm:p-5"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="rotina" className="font-placa text-2xl font-bold">
          Sua rotina
        </h2>
        <Link href="/app/ajustes/rotina" className={acaoDeLinha}>
          Mudar<span className="sr-only"> a rotina</span> <span aria-hidden>›</span>
        </Link>
      </div>
      <FaixaDaSemana ida={ida.slots} volta={volta.slots} cidade={cidadeCurta(ida.destination)} />
      <p className="text-texto-medio">
        {vai ? `Vai ${vai}. ` : null}
        {vem ? `Volta ${vem}. ` : null}
        Paga até <b className="text-texto-forte">{reaisCurtos(teto_cents)}</b>.
      </p>
    </section>
  );
}

async function Linhas({ searchParams }: { searchParams: Busca }) {
  const { ver } = await searchParams;
  const abre = (id: string) => ({ id, aberta: ver === id });
  return (
    <ul className={lista}>
      <LinhaQueAbre {...abre("gmail")} icone={ICONE.email} nome="Gmail" estado={<DoGmail />}>
        <GmailCard searchParams={searchParams as Promise<{ gmail?: string }>} />
      </LinhaQueAbre>
      <LinhaQueAbre
        {...abre("avisos")}
        icone={ICONE.notificacoes}
        nome="Avisos"
        estado={<DosAvisos />}
      >
        <Notificacoes />
      </LinhaQueAbre>
      <LinhaQueAbre
        {...abre("calendario")}
        icone={ICONE.calendario}
        nome="Calendário do celular"
        estado={<DoCalendario />}
      >
        <CalendarioDoCelular />
      </LinhaQueAbre>
      <LinhaQueAbre
        {...abre("voce")}
        icone={ICONE.perfil}
        nome="Você e feriados"
        estado={<DoPerfil />}
      >
        <Perfil />
      </LinhaQueAbre>
      <LinhaQueAbre {...abre("chaves")} icone={ICONE.chave} nome="Chaves" estado={<DasChaves />}>
        <Chaves />
      </LinhaQueAbre>
      <LinhaQueAbre
        {...abre("dados")}
        icone={ICONE.exportar}
        nome="Conta e seus dados"
        estado={<DaConta />}
      >
        <SeusDados />
      </LinhaQueAbre>
    </ul>
  );
}

function SeusDados() {
  return (
    <div className="flex flex-col gap-2">
      {/* Download de arquivo: link comum, não navegação do app. */}
      <a href="/api/conta/exportar" className={linha}>
        <Conteudo icone={ICONE.exportar} nome="Exportar meus dados" />
      </a>
      <LogoutButton className={linha}>
        <Redondo>
          <Icone d={ICONE.sair} className="text-ceu" />
        </Redondo>
        <span className="text-texto-forte font-medium">Sair</span>
      </LogoutButton>
      <details className="group">
        <Abridor>Apagar conta</Abridor>
        <div className="border-linha mt-2 flex flex-col gap-3 border-t pt-3">
          <p className="text-erro flex items-center gap-2 font-semibold">
            <Icone d={ICONE.problema} className="text-erro" />
            Apaga tudo, para sempre.
          </p>
          <p className="text-texto-medio text-sm">
            Passagens, preços, créditos e configurações somem, e o acesso ao Gmail é desligado. Não
            há como desfazer. Se quiser guardar, exporte os seus dados antes.
          </p>
          <DeleteAccountForm />
        </div>
      </details>
    </div>
  );
}
