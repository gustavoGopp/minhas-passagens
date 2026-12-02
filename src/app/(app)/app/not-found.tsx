import Link from "next/link";
import { acaoDeLinha, LinkButton } from "@/components/ui";

/** Não encontrada, dentro do app (visual A3; o C7 confere "pode ter sido apagado"). */
export default function NotFound() {
  return (
    <main className="flex flex-col items-start gap-3 py-8">
      <h1 className="text-2xl font-semibold tracking-tight">Não encontramos isto</h1>
      <p className="text-texto-medio">
        A passagem ou o monitor pode ter sido apagado, ou o link está incompleto.
      </p>
      <LinkButton href="/app">Ir para o Início</LinkButton>
      <Link href="/app/passagens" className={acaoDeLinha}>
        Ver todas as passagens <span aria-hidden>›</span>
      </Link>
    </main>
  );
}
