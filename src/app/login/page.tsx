import Link from "next/link";
import { Suspense } from "react";
import { signInWithGoogle } from "./actions";
import { HashError } from "./hash-error";
import { friendlyAuthError } from "@/lib/auth/parse-auth-hash";

export const metadata = { title: "Entrar" };

export default function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; erro?: string }>;
}) {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-8 px-4 py-12">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Entrar</h1>
        <p className="text-apagado text-sm leading-6">
          Use sua conta Google. Não pedimos acesso ao seu e-mail: só nome e endereço para
          identificar a conta.
        </p>
      </header>
      <Suspense fallback={null}>
        <LoginForm searchParams={searchParams} />
      </Suspense>
      <p className="text-apagado text-sm">
        <Link className="underline underline-offset-4" href="/">
          Voltar para a página inicial
        </Link>
      </p>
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
          className="border-erro-linha bg-erro-fundo text-erro-forte rounded-lg border p-3 text-sm"
        >
          Não foi possível entrar: {friendlyAuthError(params.erro)}
        </p>
      ) : (
        <HashError />
      )}
      <button
        type="submit"
        className="bg-marca hover:bg-brand-strong text-sobre-marca hover:bg-texto-medio rounded-xl px-4 py-3 text-sm font-medium"
      >
        Entrar com Google
      </button>
    </form>
  );
}
