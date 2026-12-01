import { Suspense } from "react";
import { LogoutButton } from "@/components/logout-button";
import { getCurrentUser } from "@/lib/auth/current-user";
import { Conteudo, Grupo, Icone, ICONE, linha, LinhaDeLink } from "./_partes/linha";
import { DeleteAccountForm } from "./delete-account-form";

export const metadata = { title: "Mais" };

/**
 * Mais (visual A3, docs/DESIGN.md): três grupos de linhas e, no fim, "Apagar conta"
 * recolhido. Gastos fica só no menu; Créditos mora aqui no celular.
 */
export default function ContaPage() {
  return (
    <main className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Mais</h1>
        <Suspense fallback={null}>
          <Conectado />
        </Suspense>
      </div>
      <Grupo id="dia-a-dia" titulo="Dia a dia">
        <LinhaDeLink href="/app/passagens" icone={ICONE.passagens} nome="Passagens" />
        <LinhaDeLink href="/app/creditos" icone={ICONE.creditos} nome="Créditos e reembolsos" />
        <LinhaDeLink href="/app/notificacoes" icone={ICONE.notificacoes} nome="Notificações" />
      </Grupo>
      <Grupo id="ajustes" titulo="Ajustes">
        <LinhaDeLink href="/app/perfil" icone={ICONE.perfil} nome="Perfil e preferências" />
        <LinhaDeLink
          href="/app/integracoes"
          icone={ICONE.integracoes}
          nome="Integrações"
          dica="Gmail e chaves da Anthropic e da fonte de preços"
        />
        <LinhaDeLink
          href="/app/calendario/celular"
          icone={ICONE.calendario}
          nome="Calendário no celular"
        />
      </Grupo>
      <Grupo id="seus-dados" titulo="Seus dados">
        <li>
          {/* Download de arquivo: link comum, não navegação do app. */}
          <a href="/api/conta/exportar" className={linha}>
            <Conteudo icone={ICONE.exportar} nome="Exportar meus dados" />
          </a>
        </li>
        <li>
          <LogoutButton className={linha}>
            <Icone d={ICONE.sair} />
            <span className="text-texto-forte">Sair</span>
          </LogoutButton>
        </li>
      </Grupo>
      <ApagarConta />
    </main>
  );
}

async function Conectado() {
  const user = await getCurrentUser();
  return (
    <p className="text-apagado text-sm">
      Conectado como <span className="text-texto-forte font-medium">{user.email}</span>
    </p>
  );
}

/** "Apagar conta" recolhido e discreto; aberto, explica e pede para digitar APAGAR. */
function ApagarConta() {
  return (
    <details className="group">
      <summary className="text-apagado hover:text-texto-forte inline-flex min-h-11 cursor-pointer list-none items-center text-sm underline underline-offset-4">
        Apagar conta
      </summary>
      <div className="border-linha mt-2 flex flex-col gap-3 border-t pt-3">
        <p className="text-erro flex items-center gap-2 font-semibold">
          <Icone d={ICONE.problema} className="text-erro" />
          Apaga tudo, para sempre.
        </p>
        <p className="text-texto-medio text-sm">
          Passagens, monitores, créditos e configurações somem, e o acesso ao Gmail é desligado. Não
          há como desfazer. Se quiser guardar, exporte os seus dados antes.
        </p>
        <DeleteAccountForm />
      </div>
    </details>
  );
}
