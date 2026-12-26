"use client";
import { useActionState, useState, type ReactNode } from "react";
import { AvisoSalvo } from "@/components/aviso-salvo";
import { semApagar } from "@/components/sem-apagar";
import { Icone, ICONE, Redondo } from "@/components/icones";
import { Abridor, bloco, button, campo, Chave, rotulo } from "@/components/ui";
import { BarraDoDia } from "@/components/barra-do-dia";
import type { Profile } from "@/lib/profiles/repo";
import { saveProfileAction, type ProfileFormState } from "./actions";

export interface CityOption {
  code: string;
  uf: string;
  name: string;
}

const ajuda = "text-apagado text-sm font-normal";

/** Um grupo do formulário: um bloco com o ícone, o título na letra de placa e os campos. */
function Grupo({
  id,
  titulo,
  icone,
  children,
}: {
  id: string;
  titulo: string;
  icone: string;
  children: ReactNode;
}) {
  return (
    <fieldset aria-labelledby={id} className={`${bloco} flex min-w-0 flex-col gap-4`}>
      <h2
        id={id}
        className="font-placa text-texto-forte flex items-center gap-3 text-xl leading-tight font-bold"
      >
        <Redondo>
          <Icone d={icone} className="text-ceu" />
        </Redondo>
        {titulo}
      </h2>
      {children}
    </fieldset>
  );
}

/**
 * Perfil e preferências: você, onde mora, feriados e silêncio dos
 * avisos, um bloco para cada, com "Salvar" como único botão cheio. O fuso fica em "Mais
 * opções".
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
    <form {...semApagar(action)} className="flex flex-col gap-4">
      <Grupo id="voce" titulo="Você" icone={ICONE.perfil}>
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

      <Silencio inicio={profile.quiet_hours_start} fim={profile.quiet_hours_end} />

      <details className="group">
        <Abridor>Mais opções</Abridor>
        <label className={`${rotulo} pt-2`}>
          Fuso horário
          <input className={campo} name="timezone" defaultValue={profile.timezone} />
          <span className={ajuda}>
            O horário de Brasília é America/Sao_Paulo. Os voos usam sempre a hora do aeroporto.
          </span>
        </label>
      </details>

      <details className="group">
        <Abridor>O que acontece com o que a IA lê</Abridor>
        <p className="text-texto-medio pt-1 text-sm">
          O texto, print ou PDF que você envia para ler com IA não fica guardado: vai só para a
          extração, com a sua chave da Anthropic, e é descartado. Ficam só os dados da passagem.
        </p>
      </details>
      {state.error ? (
        <p role="alert" className="text-erro">
          {state.error}
        </p>
      ) : null}
      {state.ok ? <AvisoSalvo texto="Perfil salvo." /> : null}
      <button
        type="submit"
        disabled={pending}
        className={`${button.primary} w-full disabled:opacity-60 sm:w-auto sm:min-w-40 sm:self-start`}
      >
        {pending ? "Salvando…" : "Salvar"}
      </button>
    </form>
  );
}

/** As horas de silêncio, com o dia desenhado: o azul cheio é quando os avisos esperam. */
function Silencio({ inicio, fim }: { inicio: string; fim: string }) {
  const [horas, setHoras] = useState({ inicio: inicio.slice(0, 5), fim: fim.slice(0, 5) });
  return (
    <Grupo id="silencio" titulo="Silêncio dos avisos" icone={ICONE.lua}>
      <BarraDoDia inicio={horas.inicio} fim={horas.fim} />
      <div className="grid grid-cols-2 gap-4">
        <label className={rotulo}>
          Começa às
          <input
            className={campo}
            type="time"
            name="quiet_hours_start"
            value={horas.inicio}
            onChange={(e) => setHoras((h) => ({ ...h, inicio: e.target.value }))}
          />
        </label>
        <label className={rotulo}>
          Termina às
          <input
            className={campo}
            type="time"
            name="quiet_hours_end"
            value={horas.fim}
            onChange={(e) => setHoras((h) => ({ ...h, fim: e.target.value }))}
          />
        </label>
      </div>
      <p className={ajuda}>
        Nesse horário só chega o que não pode esperar, como o check-in de 24 horas antes e o voo
        mudado em cima da hora.
      </p>
    </Grupo>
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
    <Grupo id="feriados" titulo="Feriados no calendário" icone={ICONE.feriado}>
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
      <div className="divide-linha border-linha flex flex-col divide-y border-t">
        <Chave name="show_optional_holidays" defaultChecked={profile.show_optional_holidays}>
          Pontos facultativos (Carnaval, Corpus Christi)
        </Chave>
        <Chave name="show_christian_holidays" defaultChecked={profile.show_christian_holidays}>
          Datas cristãs móveis (Ramos, Páscoa, Ascensão, Pentecostes)
        </Chave>
        <Chave name="show_jewish_holidays" defaultChecked={profile.show_jewish_holidays}>
          Feriados judaicos (começam ao pôr do sol da véspera)
        </Chave>
        <Chave name="jewish_israel" defaultChecked={profile.jewish_israel}>
          Usar o calendário de Israel (um dia de festa em vez de dois)
        </Chave>
      </div>
    </Grupo>
  );
}
