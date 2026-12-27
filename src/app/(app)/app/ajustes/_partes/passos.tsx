import { getCurrentUser } from "@/lib/auth/current-user";
import { passosDaPessoa } from "@/lib/onboarding-repo";
import { LinhaConfiguracao } from "../../_inicio/configuracao";

/** "Configuração: 2 de 5 passos", enquanto faltar algum. */
export async function Passos() {
  return <LinhaConfiguracao passos={await passosDaPessoa((await getCurrentUser()).id)} />;
}
