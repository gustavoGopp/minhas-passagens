import { unstable_rethrow } from "next/navigation";
import { cache, type ReactNode } from "react";
import { Ceu } from "@/components/ceu";
import { Estado } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { registrarFalha } from "@/lib/falhas";
import { horaCurta, resumoDasIntegracoes, resumoDosAvisos } from "@/lib/conta/resumos";
import { ceuDe } from "@/lib/dia-do-voo/ceu";
import type { Situacao } from "@/lib/integrations/situacao";
import { listIntegrationsPublic } from "@/lib/integrations/repo";
import { getMailAccount } from "@/lib/mail/accounts";
import { getProfile } from "@/lib/profiles/repo";
import { saldoTotal } from "@/lib/trips/creditos";
import { listCredits } from "@/lib/trips/credits-repo";
import { DEFAULT_TZ } from "@/lib/trips/draft";
import { formatBRL } from "@/lib/trips/summary";
import { utcToLocal } from "@/lib/trips/time";
import { carregarCanais } from "../../notificacoes/dados";

// Cada resumo carrega sozinho; a pessoa e o perfil são lidos uma vez só por visita.
const quem = cache(getCurrentUser);
const perfil = cache(getProfile);

/**
 * Como está cada ajuste, ao lado do nome, em Mais. É um resumo: se uma leitura falhar, a
 * linha fica só com o nome, e a tela do ajuste mostra o erro.
 */
async function semDerrubar(oQue: string, ler: () => Promise<ReactNode>): Promise<ReactNode> {
  try {
    return await ler();
  } catch (e) {
    unstable_rethrow(e);
    await registrarFalha(`mais:${oQue}`, e);
    return null;
  }
}

const emEstado = (s: Situacao) => <Estado tom={s.tom}>{s.palavra}</Estado>;
const apoio = (texto: string) => <span className="text-apagado">{texto}</span>;

export async function DosAvisos() {
  const user = await quem();
  return semDerrubar("avisos", async () => {
    const { prefs, canais } = await carregarCanais(user.id);
    return emEstado(
      resumoDosAvisos(prefs, {
        telegram: canais.telegram.pode,
        push: canais.push.pode,
        email: canais.email.pode,
      }),
    );
  });
}

export async function DasIntegracoes() {
  const user = await quem();
  return semDerrubar("integracoes", async () => {
    const [gmail, chaves] = await Promise.all([
      getMailAccount(user.id),
      listIntegrationsPublic(user.id),
    ]);
    return emEstado(resumoDasIntegracoes(gmail, chaves));
  });
}

export async function DosCreditos() {
  const user = await quem();
  return semDerrubar("creditos", async () => {
    const hoje = utcToLocal(new Date().toISOString(), DEFAULT_TZ).slice(0, 10);
    const { cents } = saldoTotal(await listCredits(user.id), hoje);
    return apoio(cents ? `${formatBRL(cents)} para usar` : "Nenhum crédito com saldo");
  });
}

export async function DoPerfil() {
  const user = await quem();
  return semDerrubar("perfil", async () => {
    const p = await perfil(user.id);
    if (!p) return null;
    const silencio = `silêncio das ${horaCurta(p.quiet_hours_start)} às ${horaCurta(p.quiet_hours_end)}`;
    return apoio(p.home_city ? `${p.home_city}, ${silencio}` : `Sem cidade, ${silencio}`);
  });
}

const AEROPORTO_DA_CENA: Record<string, string> = { "Rio de Janeiro": "SDU", "São Paulo": "CGH" };

/** Quem está no app: o céu de agora na cidade onde mora, o nome e a conta. */
export async function Quem() {
  const user = await quem();
  const cabecalho = await semDerrubar("quem", async () => {
    const p = await perfil(user.id);
    const agora = utcToLocal(new Date().toISOString(), p?.timezone ?? DEFAULT_TZ).slice(11, 16);
    return (
      <>
        <Ceu
          ceu={ceuDe(AEROPORTO_DA_CENA[p?.home_city ?? ""] ?? "", agora)}
          className="h-28 overflow-hidden sm:h-36"
        />
        {p?.display_name ? (
          <p className="font-placa text-texto-forte px-4 pt-3 text-xl leading-tight font-bold sm:px-5">
            {p.display_name}
          </p>
        ) : null}
      </>
    );
  });
  return (
    <div className="bg-superficie overflow-hidden rounded-2xl">
      {cabecalho}
      <p className="text-apagado px-4 pt-0.5 pb-4 text-sm sm:px-5">
        Conectado como <span className="text-texto-forte font-medium">{user.email}</span>
      </p>
    </div>
  );
}
