"use client";
import { useActionState, useState, type ReactNode } from "react";
import { button, campo, Marcar, rotulo } from "@/components/ui";
import type { Profile } from "@/lib/profiles/repo";
import { saveProfileAction, type ProfileFormState } from "./actions";

export interface CityOption {
  code: string;
  uf: string;
  name: string;
}

const ajuda = "text-apagado text-sm font-normal";

/** Um grupo do formulário: título na letra de placa e os campos embaixo. */
function Grupo({ id, titulo, children }: { id: string; titulo: string; children: ReactNode }) {
  return (
    <fieldset aria-labelledby={id} className="flex flex-col gap-4">
      <h2 id={id} className="font-placa text-texto-forte text-lg font-semibold">
        {titulo}
      </h2>
      {children}
    </fieldset>
  );
}

/**
 * Perfil e preferências (visual A3): você, onde mora, feriados e silêncio dos
 * avisos, com "Salvar" como único botão cheio. O fuso fica em "Mais opções".
 */
export function ProfileForm({
  profile,
  ufs,
  cities,
  homeCities,
}: {
  profile: Profile;
  ufs: readonly string[];
  cities: CityOption[];
  homeCities: string[];
}) {
  const [state, action, pending] = useActionState<ProfileFormState, FormData>(
    saveProfileAction,
    {},
  );
  return (
    <form action={action} className="flex flex-col gap-8">
      <Grupo id="voce" titulo="Você">
        <label className={rotulo}>
          Nome
          <input className={campo} name="display_name" defaultValue={profile.display_name ?? ""} />
        </label>
        {profile.email ? (
          <p className="text-apagado text-sm">
            Conta do Google: <span className="text-texto-forte">{profile.email}</span>
          </p>
        ) : null}
        <label className={rotulo}>
          Cidade onde você mora
          <select className={campo} name="home_city" defaultValue={profile.home_city ?? ""}>
            <option value="">Não informar</option>
            {homeCities.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <span className={ajuda}>
            Para avisar quando a volta para casa ainda não foi comprada.
          </span>
        </label>
      </Grupo>

      <Feriados profile={profile} ufs={ufs} cities={cities} />

      <Grupo id="silencio" titulo="Silêncio dos avisos">
        <div className="grid grid-cols-2 gap-4">
          <label className={rotulo}>
            Começa às
            <input
              className={campo}
              type="time"
              name="quiet_hours_start"
              defaultValue={profile.quiet_hours_start.slice(0, 5)}
            />
          </label>
          <label className={rotulo}>
            Termina às
            <input
              className={campo}
              type="time"
              name="quiet_hours_end"
              defaultValue={profile.quiet_hours_end.slice(0, 5)}
            />
          </label>
        </div>
        <p className={ajuda}>
          Nesse horário só chega o aviso de check-in de 24 horas antes; o resto espera a manhã.
        </p>
      </Grupo>

      <details className="group">
        <summary className="text-apagado hover:text-texto-forte inline-flex min-h-11 cursor-pointer list-none items-center gap-1 text-sm">
          Mais opções <span aria-hidden>›</span>
        </summary>
        <label className={`${rotulo} pt-2`}>
          Fuso horário
          <input className={campo} name="timezone" defaultValue={profile.timezone} />
          <span className={ajuda}>
            O horário de Brasília é America/Sao_Paulo. Os voos usam sempre a hora do aeroporto.
          </span>
        </label>
      </details>

      <p className="text-apagado text-sm">
        O texto, print ou PDF que você envia para ler com IA não fica guardado: vai só para a
        extração, com a sua chave da Anthropic, e é descartado. Ficam só os dados da passagem.
      </p>
      {state.error ? (
        <p role="alert" className="text-erro">
          {state.error}
        </p>
      ) : null}
      {state.ok ? (
        <p role="status" className="text-sucesso">
          Perfil salvo.
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className={`${button.primary} self-start disabled:opacity-60`}
      >
        {pending ? "Salvando…" : "Salvar"}
      </button>
    </form>
  );
}

/** Estado e cidade dos feriados, e quais datas extras aparecem no calendário. */
function Feriados({
  profile,
  ufs,
  cities,
}: {
  profile: Profile;
  ufs: readonly string[];
  cities: CityOption[];
}) {
  const [uf, setUf] = useState(profile.uf ?? "");
  const citiesOfUf = cities.filter((c) => c.uf === uf);
  return (
    <Grupo id="feriados" titulo="Feriados no calendário">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className={rotulo}>
          Estado
          <select className={campo} name="uf" value={uf} onChange={(e) => setUf(e.target.value)}>
            <option value="">Nenhum</option>
            {ufs.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        </label>
        <label className={rotulo}>
          Cidade
          <select
            key={uf}
            className={campo}
            name="holiday_city"
            defaultValue={profile.uf === uf ? (profile.holiday_city ?? "") : ""}
            disabled={citiesOfUf.length === 0}
          >
            <option value="">{citiesOfUf.length ? "Nenhuma" : "Sem cidades deste estado"}</option>
            {citiesOfUf.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className={ajuda}>
        Sua cidade não está na lista? Cadastre os feriados dela no Calendário.
      </p>
      <div className="divide-linha border-linha flex flex-col divide-y border-y">
        <Marcar name="show_optional_holidays" defaultChecked={profile.show_optional_holidays}>
          Pontos facultativos (Carnaval, Corpus Christi)
        </Marcar>
        <Marcar name="show_christian_holidays" defaultChecked={profile.show_christian_holidays}>
          Datas cristãs móveis (Ramos, Páscoa, Ascensão, Pentecostes)
        </Marcar>
        <Marcar name="show_jewish_holidays" defaultChecked={profile.show_jewish_holidays}>
          Feriados judaicos (começam ao pôr do sol da véspera)
        </Marcar>
        <Marcar name="jewish_israel" defaultChecked={profile.jewish_israel}>
          Usar o calendário de Israel (um dia de festa em vez de dois)
        </Marcar>
      </div>
    </Grupo>
  );
}
