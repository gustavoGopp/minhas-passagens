import "server-only";
import { registrarFalha } from "@/lib/falhas";

/** Para `.catch(...)`: grava a falha no registro e devolve o `{ error }` do resultado do ciclo. */
export function falhou(origem: string) {
  return async (e: unknown): Promise<{ error: string }> => {
    await registrarFalha(origem, e);
    return { error: e instanceof Error ? e.message : String(e) };
  };
}
