"use client";
import type { ReactNode } from "react";
import { clearOfflineData } from "./offline-sync";

/** "Sair": apaga do aparelho os voos guardados para o modo offline e encerra a sessão. */
export function LogoutButton({
  className,
  children = "Sair",
}: {
  className?: string;
  /** O que aparece no botão; o nome lido continua "Sair" se o resto for só ícone. */
  children?: ReactNode;
}) {
  return (
    <form action="/auth/sair" method="post" onSubmit={() => clearOfflineData()}>
      <button className={className} type="submit">
        {children}
      </button>
    </form>
  );
}
