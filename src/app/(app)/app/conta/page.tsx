import { Abridor } from "@/components/ui";
import { Suspense } from "react";
import { LogoutButton } from "@/components/logout-button";
import { Icone, ICONE, Redondo } from "@/components/icones";
import { Conteudo, Grupo, linha, LinhaDeLink } from "./_partes/linha";
import { DasIntegracoes, DoPerfil, DosAvisos, DosCreditos, Quem } from "./_partes/situacoes";
import { DeleteAccountForm } from "./delete-account-form";

export const metadata = { title: "Mais" };

/**
 * Mais (docs/DESIGN.md): quem está no app, três grupos de linhas, cada uma dizendo como
 * está agora, e "Apagar conta" recolhido. Gastos fica só no menu; Créditos mora aqui no
 * celular.
 */
export default function ContaPage() {
  return (
    <main className="flex flex-col gap-6">
      <h1 className="font-placa text-3xl font-bold">Mais</h1>
      <Suspense fallback={<div className="bg-superficie h-44 rounded-2xl sm:h-52" />}>
        <Quem />
      </Suspense>
      <Grupo id="dia-a-dia" titulo="Dia a dia">
        <LinhaDeLink href="/app/passagens" icone={ICONE.passagens} nome="Passagens" />
        <LinhaDeLink
          href="/app/creditos"
          icone={ICONE.creditos}
          nome="Créditos e reembolsos"
          estado={<DosCreditos />}
        />
        <LinhaDeLink
          href="/app/notificacoes"
          icone={ICONE.notificacoes}
          nome="Notificações"
          estado={<DosAvisos />}
        />
      </Grupo>
      <Grupo id="ajustes" titulo="Ajustes">
        <LinhaDeLink
          href="/app/perfil"
          icone={ICONE.perfil}
          nome="Perfil e preferências"
          estado={<DoPerfil />}
        />
        <LinhaDeLink
          href="/app/integracoes"
          icone={ICONE.integracoes}
          nome="Integrações"
          dica="Gmail e chaves da Anthropic e da fonte de preços"
          estado={<DasIntegracoes />}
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
            <Redondo>
              <Icone d={ICONE.sair} className="text-ceu" />
            </Redondo>
            <span className="text-texto-forte">Sair</span>
          </LogoutButton>
        </li>
      </Grupo>
      <ApagarConta />
    </main>
  );
}

/** "Apagar conta" recolhido e discreto; aberto, explica e pede para digitar APAGAR. */
function ApagarConta() {
  return (
    <details className="group">
      <Abridor>Apagar conta</Abridor>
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
