import Link from "next/link";
import { bloco } from "@/components/ui";

/** "Compras da semana: 3 dentro do teto", no domingo e na segunda. A linha toda é o toque. */
export function LinhaDasCompras({ texto }: { texto: string }) {
  return (
    <Link
      href="/app/compras"
      className={`${bloco} hover:ring-ceu flex min-h-12 items-center justify-between gap-3 hover:ring-2`}
    >
      <span className="text-texto-forte">{texto}</span>{" "}
      <span className="font-placa text-ceu font-medium whitespace-nowrap">
        Ver <span aria-hidden>›</span>
      </span>
    </Link>
  );
}
