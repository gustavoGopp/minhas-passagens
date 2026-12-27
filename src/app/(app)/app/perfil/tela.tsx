import { listAirportCities } from "@/lib/airports";
import { getCurrentUser } from "@/lib/auth/current-user";
import { listCities } from "@/lib/holidays";
import { getProfile, UF_LIST } from "@/lib/profiles/repo";
import { ProfileForm } from "./profile-form";

/** "Você e feriados", em Ajustes: grupos de campos e um botão cheio. */
export async function Perfil() {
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
