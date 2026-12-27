import { Suspense, type ReactNode } from "react";
import { AppNav, NavList } from "@/components/app-nav";
import { ContarTela } from "@/components/contar-tela";
import { LimpaCartoes } from "@/components/offline-sync";
import { UserProvider } from "@/components/user-provider";
import { getCurrentUser } from "@/lib/auth/current-user";

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-full flex-1 flex-col lg:flex-row">
      {/* M6: pelo teclado, o primeiro Tab oferece pular o menu (só aparece com o foco). */}
      <a
        href="#conteudo"
        className="bg-superficie text-texto-forte border-linha-forte sr-only z-20 rounded-lg border font-medium focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:px-4 focus:py-3"
      >
        Pular para o conteúdo
      </a>
      <LimpaCartoes />
      <Suspense fallback={<NavList pathname={null} />}>
        <AppNav />
        <ContarTela />
      </Suspense>
      <div
        id="conteudo"
        tabIndex={-1}
        className="mx-auto w-full max-w-3xl flex-1 px-4 pt-6 pb-28 outline-none lg:max-w-4xl lg:px-8 lg:pt-8 lg:pb-10"
      >
        <Suspense fallback={<p className="text-apagado text-sm">Carregando sua conta…</p>}>
          <UserGate>{children}</UserGate>
        </Suspense>
      </div>
    </div>
  );
}

/** Lê a sessão atrás do Suspense (exigência do Cache Components) e redireciona se não houver. */
async function UserGate({ children }: { children: ReactNode }) {
  const user = await getCurrentUser();
  return <UserProvider userPromise={Promise.resolve(user)}>{children}</UserProvider>;
}
