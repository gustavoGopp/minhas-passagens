/**
 * Onde está o erro do formulário de passagem (M1 da auditoria de telas): a chave do campo
 * na tela (`data-campo`) e o nome como a pessoa o vê ("Trecho 1, De"). Caminho que a tela
 * não conhece devolve null: a mensagem fica só no fim do formulário.
 */
const DO_TRECHO: Record<string, string> = {
  origin: "De",
  destination: "Para",
  departure_local: "Partida",
  arrival_local: "Chegada",
  flight_number: "Voo",
  airline: "Companhia do trecho",
  origin_place: "Ponto de embarque",
  destination_place: "Ponto de desembarque",
};

const DA_PASSAGEM: Record<string, string> = {
  airline: "Companhia",
  locator: "Localizador",
  amount: "Valor pago",
  taxes: "Taxas",
  miles: "Milhas",
  currency: "Moeda",
  purchased_on: "Data da compra",
  confirm_unknown_airports: "Conferi os horários",
};

export function campoDoErro(path: readonly PropertyKey[]): { chave: string; nome: string } | null {
  const [a, b, c] = path;
  if (a === "legs" && typeof b === "number" && typeof c === "string" && DO_TRECHO[c])
    return { chave: `legs.${b}.${c}`, nome: `Trecho ${b + 1}, ${DO_TRECHO[c]}` };
  if (path.length === 1 && typeof a === "string" && DA_PASSAGEM[a])
    return { chave: a, nome: DA_PASSAGEM[a] };
  return null;
}

/** "Trecho 1, De: <mensagem>", sem repetir o nome quando a mensagem já começa por ele. */
export function mensagemNoCampo(nome: string, mensagem: string): string {
  const curto = nome.split(", ").pop()!;
  if (mensagem.startsWith(`${curto}:`)) return `${nome}${mensagem.slice(curto.length)}`;
  return `${nome}: ${mensagem}`;
}
