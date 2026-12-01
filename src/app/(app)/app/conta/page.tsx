import Link from "next/link";
import { LogoutButton } from "@/components/logout-button";
import { Suspense } from "react";
import { getCurrentUser } from "@/lib/auth/current-user";
import { DeleteAccountForm } from "./delete-account-form";

export const metadata = { title: "Conta" };

export default function ContaPage() {
  return (
    <main className="flex flex-col gap-8">
      <h1 className="text-2xl font-semibold tracking-tight">Mais</h1>
      <Suspense fallback={null}>
        <AccountSummary />
      </Suspense>
      <nav className="divide-linha border-linha bg-superficie flex flex-col divide-y rounded-xl border">
        <Link className="px-4 py-3 text-sm" href="/app/passagens">
          Passagens
        </Link>
        <Link className="px-4 py-3 text-sm" href="/app/notificacoes">
          Notificações
        </Link>
        <Link className="px-4 py-3 text-sm" href="/app/gastos">
          Gastos
        </Link>
        <Link className="px-4 py-3 text-sm" href="/app/creditos">
          Créditos e reembolsos
        </Link>
        <Link className="px-4 py-3 text-sm" href="/app/perfil">
          Perfil e preferências
        </Link>
        <Link className="px-4 py-3 text-sm" href="/app/integracoes">
          Integrações (chaves de API)
        </Link>
        <a className="px-4 py-3 text-sm" href="/api/conta/exportar">
          Exportar meus dados (JSON)
        </a>
        <LogoutButton className="w-full px-4 py-3 text-left text-sm" />
      </nav>
      <section className="flex flex-col gap-3 rounded-xl border border-red-200 p-4 dark:border-red-900">
        <h2 className="text-erro-forte font-semibold">Apagar conta</h2>
        <p className="text-apagado text-sm">
          Remove sua conta e todos os dados (passagens, monitores, chaves). Não há como desfazer.
          Exporte antes, se quiser guardar.
        </p>
        <DeleteAccountForm />
      </section>
    </main>
  );
}

async function AccountSummary() {
  const user = await getCurrentUser();
  return (
    <p className="text-apagado text-sm">
      Conectado como <span className="text-texto-forte font-medium">{user.email}</span>
    </p>
  );
}
