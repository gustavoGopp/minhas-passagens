"use client";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { nomeDaTela } from "@/lib/telas/enderecos";

/** Avisa o servidor de que tela abriu, sem segurar a tela (`/api/tela` conta). */
export function ContarTela() {
  const tela = nomeDaTela(usePathname());
  useEffect(() => {
    if (tela) navigator.sendBeacon?.("/api/tela", tela);
  }, [tela]);
  return null;
}
