import Link from "next/link";
import { Suspense } from "react";
import { Ceu } from "@/components/ceu";
import { acaoDeLinha, button, Marca } from "@/components/ui";
import { ceuDe } from "@/lib/dia-do-voo/ceu";
import { friendlyAuthError } from "@/lib/auth/parse-auth-hash";
import { signInWithGoogle } from "./actions";
import { HashError } from "./hash-error";

export const metadata = { title: "Entrar" };

/**
 * Entrada (docs/DESIGN.md): a marca, o título, o que o app usa da conta
 * Google e "Entrar com Google", o único botão da tela (cenário C1).
 */
export default function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; erro?: string }>;
}) {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 px-4 py-12">
      <Ceu ceu={ceuDe("SDU", "17:30")} className="h-44 overflow-hidden rounded-3xl" />
      <Marca />
      <header className="flex flex-col gap-2">
        <h1 className="font-placa text-texto-forte text-4xl font-bold">Entrar</h1>
        <p className="text-texto-medio">
          Use sua conta Google. Não pedimos acesso ao seu e-mail: só nome e endereço para
          identificar a conta.
        </p>
      </header>
      <Suspense fallback={null}>
        <LoginForm searchParams={searchParams} />
      </Suspense>
      <Link className={`${acaoDeLinha} self-start`} href="/">
        <span aria-hidden>‹</span> Página inicial
      </Link>
    </main>
  );
}

async function LoginForm({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; erro?: string }>;
}) {
  const params = await searchParams;
  return (
    <form action={signInWithGoogle} className="flex flex-col gap-4">
      <input type="hidden" name="next" value={params.next ?? "/app"} />
      {params.erro ? (
        <p
          role="alert"
          className="border-erro-linha bg-erro-fundo text-erro-forte rounded-lg border p-3"
        >
          Não foi possível entrar: {friendlyAuthError(params.erro)}
        </p>
      ) : (
        <HashError />
      )}
      <button type="submit" className={`${button.primary} w-full`}>
        Entrar com Google
      </button>
    </form>
  );
}
