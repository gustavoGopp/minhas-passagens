import type { Provider } from "@/lib/integrations/repo";

/**
 * Textos de apoio por serviço, na tela de Integrações: `titulo` diz para que serve,
 * em palavras simples; `name` é o nome do serviço. Sem jargão (a palavra é "chave").
 */
export const PROVIDER_INFO: Record<
  Provider,
  { titulo: string; name: string; purpose: string; help: string; url: string }
> = {
  anthropic: {
    titulo: "Leitura com IA",
    name: "Anthropic",
    purpose: "Lê as passagens dos e-mails, textos e prints.",
    help: "Crie uma conta individual, compre créditos pré-pagos (a partir de cerca de US$ 5, duram anos neste uso) e gere uma chave.",
    url: "https://platform.claude.com/",
  },
  travelpayouts: {
    titulo: "Fonte de preços",
    name: "Travelpayouts",
    purpose: "Preços para o monitor, de graça.",
    help: "Crie uma conta grátis de parceiro, abra Perfil (ou Ferramentas → API) e copie a chave. Sem custo.",
    url: "https://www.travelpayouts.com/",
  },
  resend: {
    titulo: "Avisos por e-mail",
    name: "Resend",
    purpose: "Manda os avisos para o seu Gmail. Grátis até 3.000 e-mails por mês.",
    help: "Entre com o Google usando o mesmo Gmail do app, clique em “Create API Key” (permissão “Sending access”), copie e cole aqui. Ao salvar, o app manda um e-mail de teste e liga os avisos por e-mail.",
    url: "https://resend.com/api-keys",
  },
  duffel: {
    titulo: "Duffel",
    name: "Duffel",
    purpose: "Preço de cada voo, cobrado por consulta (opcional).",
    help: "Exige ligar o modo de produção, com verificação de identidade.",
    url: "https://duffel.com/",
  },
  serpapi: {
    titulo: "Google Flights",
    name: "SerpApi",
    purpose:
      "Preços do Google Flights nas próximas 2 semanas, ao lado da fonte grátis (piloto). Grátis até 250 consultas por mês; o app para em 240.",
    help: "Crie uma conta grátis (sem cartão), abra Dashboard → Your Private API Key, copie e cole aqui. Conferir a chave não gasta consulta.",
    url: "https://serpapi.com/",
  },
};
