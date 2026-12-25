/** Banco pausado pode nem recusar a conexão: sem prazo, quem vigia ficaria esperando junto. */
export const PRAZO_DO_BANCO_MS = 10_000;

/** O resultado da promessa, ou um erro se ela passar do prazo. */
export async function comPrazo<T>(promessa: Promise<T>, ms = PRAZO_DO_BANCO_MS): Promise<T> {
  let relogio: ReturnType<typeof setTimeout> | undefined;
  const limite = new Promise<never>((_, recusar) => {
    relogio = setTimeout(() => recusar(new Error("O banco não respondeu a tempo.")), ms);
  });
  try {
    return await Promise.race([promessa, limite]);
  } finally {
    clearTimeout(relogio);
  }
}
