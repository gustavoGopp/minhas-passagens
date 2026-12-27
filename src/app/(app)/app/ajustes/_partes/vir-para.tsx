"use client";
import { useEffect } from "react";

/** Leva a tela até o ajuste que o endereço abriu. */
export function VirPara({ id }: { id: string }) {
  useEffect(() => {
    document.getElementById(id)?.scrollIntoView({ block: "start" });
  }, [id]);
  return null;
}
