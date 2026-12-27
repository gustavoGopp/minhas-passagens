"use client";
import type { ReactNode } from "react";
import { clearOfflineData } from "./offline-sync";

/** "Sair": apaga do aparelho o que ficou para abrir sem internet e encerra a sessão. Sem
 * internet não dá para sair, então nada é apagado: o cartão de embarque não se refaz. */
export function LogoutButton({
  className,
  children = "Sair",
}: {
  className?: string;
  /** O que aparece no botão; o nome lido continua "Sair" se o resto for só ícone. */
  children?: ReactNode;
}) {
  return (
    <form action="/auth/sair" method="post" onSubmit={() => navigator.onLine && clearOfflineData()}>
      <button className={className} type="submit">
        {children}
      </button>
    </form>
  );
}
