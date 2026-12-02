import { acaoDeLinha, Estado, LinkButton, Marca } from "@/components/ui";
import Link from "next/link";

export const metadata = { title: "Página não encontrada" };

/** Não encontrada, fora do app (visual A3): o que houve e o caminho de volta. */
export default function NotFound() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 px-4 py-16">
      <Marca />
      <Estado tom="neutro">Erro 404</Estado>
      <h1 className="font-placa text-texto-forte text-3xl font-semibold">Esta página não existe</h1>
      <p className="text-texto-medio">
        O endereço pode ter mudado, ou a passagem ou o monitor foi apagado.
      </p>
      <LinkButton href="/app" className="self-start">
        Ir para o Início
      </LinkButton>
      <Link href="/" className={`${acaoDeLinha} self-start`}>
        Página inicial <span aria-hidden>›</span>
      </Link>
    </main>
  );
}
