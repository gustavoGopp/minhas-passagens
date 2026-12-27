import Link from "next/link";

/** Duas vistas da mesma tela, lado a lado: a aberta fica clara. Cada uma tem endereço. */
export function Abas({
  nome,
  opcoes,
}: {
  /** O que se escolhe, para o leitor de tela. */
  nome: string;
  opcoes: { href: string; texto: string; aberta: boolean }[];
}) {
  return (
    <nav aria-label={nome} className="bg-ceu-fundo grid grid-cols-2 rounded-xl p-1 sm:max-w-sm">
      {opcoes.map((o) => (
        <Link
          key={o.href}
          href={o.href}
          aria-current={o.aberta ? "page" : undefined}
          className={`font-placa flex min-h-11 items-center justify-center rounded-lg text-center ${
            o.aberta ? "bg-superficie text-texto-forte font-semibold" : "text-ceu font-medium"
          }`}
        >
          {o.texto}
        </Link>
      ))}
    </nav>
  );
}
