import Link from "next/link";
import type { ReactNode } from "react";
import { acaoDeLinha, button, Estado, LinkButton, Marcar } from "@/components/ui";
import { MENSAGEM_DO_TETO } from "@/lib/extract/consumo";
import { estimateUsd, formatUsd } from "@/lib/mail/cost";
import { cancelScanAction, confirmScanAction, startScanAction } from "../actions";
import { ScanRunner } from "../scan-runner";

/** O bloco principal da tela (o único com fundo próprio), com título. */
export function Bloco({
  id,
  titulo,
  children,
}: {
  id: string;
  titulo: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className="border-linha bg-superficie flex flex-col items-start gap-3 rounded-lg border p-4 sm:p-5"
    >
      <h2 id={id} className="font-placa text-texto-forte text-xl font-semibold">
        {titulo}
      </h2>
      {children}
    </section>
  );
}

export function SemGmail({ expirado }: { expirado: boolean }) {
  return (
    <Bloco
      id="sem-gmail"
      titulo={expirado ? "O acesso ao Gmail expirou" : "Conecte o Gmail primeiro"}
    >
      <Estado tom={expirado ? "problema" : "neutro"}>
        {expirado ? "Acesso expirado" : "Não conectado"}
      </Estado>
      <p className="text-texto-medio">
        A conexão é só de leitura e você pode desconectar quando quiser.
      </p>
      <LinkButton href="/app/integracoes">
        {expirado ? "Reconectar em Integrações" : "Ir para Integrações"}
      </LinkButton>
    </Bloco>
  );
}

export function FaltaAnthropic() {
  return (
    <div className="flex flex-col items-start">
      <Estado tom="confira">Falta a chave da Anthropic para ler as passagens com IA</Estado>
      <p className="text-apagado pl-7 text-sm">A busca e a separação funcionam sem ela.</p>
      <Link href="/app/integracoes" className={`${acaoDeLinha} pl-7`}>
        Cadastrar em Integrações <span aria-hidden>›</span>
      </Link>
    </div>
  );
}

const cancelar = (rotulo: string) => (
  <form action={cancelScanAction}>
    <button type="submit" className={acaoDeLinha}>
      {rotulo}
    </button>
  </form>
);

export function Varrendo({
  status,
  noTeto,
  automatica,
}: {
  status: string;
  noTeto: boolean;
  automatica: boolean;
}) {
  return (
    <Bloco id="varrendo" titulo="Procurando no Gmail">
      <ScanRunner initial={status} />
      {noTeto ? (
        <Estado tom="confira">{MENSAGEM_DO_TETO} Os e-mails que faltam ficam na fila.</Estado>
      ) : null}
      {automatica && noTeto ? (
        <form action={startScanAction}>
          <button type="submit" className={button.secondary}>
            Ler agora com a busca completa
          </button>
        </form>
      ) : null}
      {cancelar("Cancelar a varredura")}
    </Bloco>
  );
}

export function Confirmar({
  candidatos,
  total,
  temChave,
}: {
  candidatos: number;
  total: number;
  temChave: boolean;
}) {
  const parecem =
    candidatos === 1 ? "1 e-mail parece passagem" : `${candidatos} e-mails parecem passagens`;
  return (
    <Bloco id="confirmar" titulo={`${parecem}, de ${total} de viagem`}>
      <p className="text-texto-medio">
        Ler com IA custa até cerca de{" "}
        <span className="text-texto-forte font-semibold">{formatUsd(estimateUsd(candidatos))}</span>
        , cobrados na sua chave da Anthropic. Propaganda e newsletters já ficaram de fora, sem
        custo.
      </p>
      <form action={confirmScanAction} className="flex w-full flex-col items-start gap-3">
        <Marcar name="auto_sync" defaultChecked>
          Depois, ler sozinho os e-mails novos de viagem, a cada 30 min (centavos por mês na sua
          chave). Dá para desligar em Integrações.
        </Marcar>
        <button type="submit" className={button.primary} disabled={!temChave}>
          Confirmar e ler com IA
        </button>
      </form>
      {cancelar("Cancelar")}
    </Bloco>
  );
}

export function Ocioso({ antes }: { antes: ReactNode }) {
  return (
    <Bloco id="procurar" titulo="Procurar passagens">
      {antes}
      <p className="text-texto-medio">
        Primeiro o app só procura e separa, de graça. Antes de ler com IA, mostra quantos e-mails
        são e quanto custa, e espera você confirmar.
      </p>
      <form action={startScanAction}>
        <button type="submit" className={button.primary}>
          Procurar passagens no meu Gmail
        </button>
      </form>
    </Bloco>
  );
}
