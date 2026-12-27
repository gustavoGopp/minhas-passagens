/**
 * As telas do app (dez de 26/12/2026 e as duas da aba Pessoas) e para onde vai cada endereço antigo ("Construir tudo", aprovado pelo
 * dono em 26/12/2026). O endereço antigo continua valendo: está em e-mail e em aviso que já
 * chegou ao celular. Sem import nenhum: `next.config.ts` lê este arquivo.
 */
const ID = ":id([0-9a-fA-F-]{36})";

/** O resto do endereço (`?dia=`, `?q=`) segue junto; o primeiro que casa manda. */
export const ENDERECOS_ANTIGOS: { source: string; destination: string }[] = [
  { source: "/app/semanas", destination: "/app/viagens" },
  { source: "/app/compras", destination: "/app/viagens" },
  { source: "/app/monitor", destination: "/app/viagens" },
  { source: "/app/monitor/piloto", destination: "/app/viagens" },
  { source: "/app/monitor/novo", destination: "/app/nova?jeito=quero" },
  { source: `/app/monitor/${ID}/editar`, destination: "/app/trecho/:id?editar=1" },
  { source: `/app/monitor/${ID}`, destination: "/app/trecho/:id" },
  { source: "/app/passagens", destination: "/app/viagens" },
  { source: "/app/passagens/nova", destination: "/app/nova" },
  { source: "/app/passagens/importar", destination: "/app/nova?jeito=gmail" },
  { source: "/app/passagens/onibus", destination: "/app/nova?jeito=onibus" },
  { source: `/app/passagens/${ID}/editar`, destination: "/app/passagens/:id?editar=1" },
  { source: `/app/passagens/${ID}/ajuda`, destination: "/app/passagens/:id?ajuda=1" },
  { source: "/app/calendario", destination: "/app/viagens?ver=mes" },
  { source: "/app/calendario/celular", destination: "/app/ajustes?ver=calendario" },
  { source: "/app/avisos", destination: "/app" },
  { source: "/app/gastos", destination: "/app/dinheiro?ver=gastos" },
  { source: "/app/creditos", destination: "/app/dinheiro?ver=creditos" },
  { source: "/app/conta", destination: "/app/ajustes" },
  { source: "/app/perfil", destination: "/app/ajustes?ver=voce" },
  { source: "/app/notificacoes", destination: "/app/ajustes?ver=avisos" },
  { source: "/app/integracoes", destination: "/app/ajustes?ver=chaves" },
];

export const TELAS = [
  "inicio",
  "viagens",
  "dinheiro",
  "viagem",
  "trecho",
  "comprar",
  "nova",
  "ajustes",
  "rotina",
  "conferir",
  "pessoas",
  "busca",
] as const;
export type Tela = (typeof TELAS)[number];

/** O caminho de cada tela; `*` é o id da passagem ou o trecho. */
const CAMINHOS: Record<string, Tela> = {
  "/app": "inicio",
  "/app/viagens": "viagens",
  "/app/dinheiro": "dinheiro",
  "/app/passagens/*": "viagem",
  "/app/trecho/*": "trecho",
  "/app/comprar": "comprar",
  "/app/nova": "nova",
  "/app/ajustes": "ajustes",
  "/app/ajustes/rotina": "rotina",
  "/app/conferir": "conferir",
  "/app/pessoas": "pessoas",
  "/app/pessoas/*": "busca",
};

/** A tela de um caminho; null se ele não é de nenhuma. */
export const nomeDaTela = (caminho: string): Tela | null =>
  CAMINHOS[caminho.replace(/^(\/app\/(?:passagens|trecho|pessoas))\/[^/]+$/, "$1/*")] ?? null;
