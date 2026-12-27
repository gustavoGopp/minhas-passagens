import { unstable_rethrow } from "next/navigation";
import { cache, type ReactNode } from "react";
import { Estado } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { registrarFalha } from "@/lib/falhas";
import { horaCurta, resumoDasChaves, resumoDosAvisos } from "@/lib/conta/resumos";
import { situacaoDoGmail, type Situacao } from "@/lib/integrations/situacao";
import { listIntegrationsPublic } from "@/lib/integrations/repo";
import { getMailAccount } from "@/lib/mail/accounts";
import { getProfile } from "@/lib/profiles/repo";
import { exigir } from "@/lib/supabase/exigir";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { carregarCanais } from "../../notificacoes/dados";

// Cada resumo carrega sozinho; a pessoa e o perfil são lidos uma vez só por visita.
const quem = cache(getCurrentUser);
const perfil = cache(getProfile);

/**
 * Como está cada ajuste, ao lado do nome, em Ajustes. É um resumo: se uma leitura falhar, a
 * linha fica só com o nome, e a tela do ajuste mostra o erro.
 */
async function semDerrubar(oQue: string, ler: () => Promise<ReactNode>): Promise<ReactNode> {
  try {
    return await ler();
  } catch (e) {
    unstable_rethrow(e);
    await registrarFalha(`ajustes:${oQue}`, e);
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

export async function DoGmail() {
  const user = await quem();
  return semDerrubar("gmail", async () => emEstado(situacaoDoGmail(await getMailAccount(user.id))));
}

export async function DasChaves() {
  const user = await quem();
  return semDerrubar("chaves", async () =>
    emEstado(resumoDasChaves(await listIntegrationsPublic(user.id))),
  );
}

export async function DoCalendario() {
  const user = await quem();
  return semDerrubar("calendario", async () => {
    const supabase = await createSupabaseServerClient();
    const feed = await supabase
      .from("calendar_feeds")
      .select("user_id")
      .eq("user_id", user.id)
      .maybeSingle();
    return exigir(feed, "Falha ao ler o calendário do celular")
      ? emEstado({ tom: "ok", palavra: "Ligado" })
      : apoio("Desligado");
  });
}

/** A conta em que a pessoa entrou. */
export async function DaConta() {
  return apoio((await quem()).email ?? "");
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
