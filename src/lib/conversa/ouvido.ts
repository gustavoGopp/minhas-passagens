/**
 * Junta os trechos que o reconhecimento de voz devolve. Há Chrome de Android que manda, em
 * cada trecho, tudo de novo desde o começo: aí o mais novo substitui em vez de somar.
 */
export function juntarOuvido(trechos: string[]): string {
  let dito = "";
  for (const trecho of trechos) {
    const novo = trecho.replace(/\s+/g, " ").trim();
    if (!novo) continue;
    const repete = `${novo} `.toLowerCase().startsWith(`${dito} `.toLowerCase());
    dito = !dito || repete ? novo : `${dito} ${novo}`;
  }
  return dito;
}
