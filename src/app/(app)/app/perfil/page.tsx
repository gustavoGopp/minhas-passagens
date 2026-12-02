import { Suspense } from "react";
import { Voltar } from "@/components/ui";
import { listAirportCities } from "@/lib/airports";
import { getCurrentUser } from "@/lib/auth/current-user";
import { listCities } from "@/lib/holidays";
import { getProfile, UF_LIST } from "@/lib/profiles/repo";
import { ProfileForm } from "./profile-form";

export const metadata = { title: "Perfil e preferências" };

/** Perfil e preferências (visual A3, docs/DESIGN.md): grupos de campos e um botão cheio. */
export default function PerfilPage() {
  return (
    <main className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <Voltar href="/app/conta">Mais</Voltar>
        <h1 className="text-2xl font-semibold tracking-tight">Perfil e preferências</h1>
      </div>
      <Suspense fallback={<p className="text-apagado text-sm">Carregando…</p>}>
        <ProfileLoader />
      </Suspense>
    </main>
  );
}

async function ProfileLoader() {
  const user = await getCurrentUser();
  const profile = await getProfile(user.id);
  if (!profile) {
    return (
      <p role="alert" className="text-erro">
        Não achamos o seu perfil. Saia e entre de novo; se continuar, veja o roteiro de emergência.
      </p>
    );
  }
  return (
    <ProfileForm
      profile={profile}
      ufs={UF_LIST}
      cities={listCities()}
      homeCities={listAirportCities()}
    />
  );
}
