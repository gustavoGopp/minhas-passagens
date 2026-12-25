/**
 * A frase conta ou pede algo que o app registra? Lido sem IA: na prova de 25/12 ela às vezes só
 * escrevia "não apago voo; a semana eu levo", e o pedido se perdia. Aí o app exige o registro.
 * Só o que é claro entra; o resto segue com o que a IA decidir. Lógica pura.
 */
import { simples } from "./datas-da-frase";

const COMECO = "^(?:(?:e|ai|ei|oi|entao|mas) )*";
/** "Quanto gastei?", "quais eu cancelei?": nunca contam algo que aconteceu. */
const PERGUNTA = new RegExp(`${COMECO}(?:quanto|quando|quais|qual|que horas|o que|que dias?)\\b`);
/** "E se eu não viajar?", "vale a pena ligar?": supor não é pedir. */
const SUPOE = new RegExp(`${COMECO}(?:e? ?se (?:eu|a gente|nao)|vale a pena|sera que|compensa)\\b`);
export function perguntaOuSupoe(frase: string): boolean {
  const t = simples(frase);
  return PERGUNTA.test(t) || SUPOE.test(t);
}

/** "A viagem que eu cancelei" aponta uma viagem; não conta que cancelou agora. */
const SEM_QUE = "(?<!\\b(?:que|se|quando)(?: (?:eu|a|o|ja|me))*(?: \\w+)? )";
const PEDIDOS = [
  "nao (?:viajo|vou viajar|vou usar)",
  "vou usar",
  "cancelei",
  "cancelaram",
  "cancelou (?:o )?meu",
  "atrasou",
  "fiz (?:o )?(?:check ?-?in|chequim|chekin|checkin)",
  "(?:baixa|abaixa|sobe|aumenta|muda|troca|coloca|bota|poe) (?:\\w+ ){0,3}(?:teto|alvo)",
  "me avis[ae] (?:quando|se)",
  "(?:liga|ligue|ativa|cria) (?:\\w+ ){0,2}monitor(?:es)?",
  "(?:monitora|monitore|vigia|vigie)",
];
const PEDE = new RegExp(`${SEM_QUE}\\b(?:${PEDIDOS.join("|")})\\b`);
/** "Já comprei a volta" pode ser pergunta ditada: fica para a IA. */
const COMPROU = new RegExp(`(?<!\\b(?:que|se|ja|quando|que eu|se eu|ja eu) )\\bcomprei\\b`);

export function pedeRegistro(frase: string): boolean {
  const t = simples(frase);
  if (/\?\s*$/.test(t) || perguntaOuSupoe(frase)) return false;
  return PEDE.test(t) || COMPROU.test(t);
}
