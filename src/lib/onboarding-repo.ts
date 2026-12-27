import "server-only";
import { listIntegrationsPublic } from "@/lib/integrations/repo";
import { getMailAccount } from "@/lib/mail/accounts";
import { listMonitors } from "@/lib/prices/repo";
import { getProfile } from "@/lib/profiles/repo";
import { rotinaDe } from "@/lib/semanas/semanas";
import { onboardingSteps, type OnboardingStep } from "./onboarding";

/** Os passos que deixam o app útil, com o que a pessoa já fez. */
export async function passosDaPessoa(userId: string): Promise<OnboardingStep[]> {
  const [conta, integracoes, perfil, monitores] = await Promise.all([
    getMailAccount(userId).catch(() => null),
    listIntegrationsPublic(userId),
    getProfile(userId),
    listMonitors(userId),
  ]);
  const tem = (p: string) => integracoes.some((i) => i.provider === p);
  const cidade = perfil?.home_city ?? null;
  return onboardingSteps({
    gmailActive: conta?.status === "active",
    hasAnthropic: tem("anthropic"),
    emailAlerts:
      Boolean((perfil as { notify_email?: boolean } | null)?.notify_email) && tem("resend"),
    homeCity: Boolean(cidade),
    rotina: rotinaDe(monitores, cidade) !== null,
  });
}
