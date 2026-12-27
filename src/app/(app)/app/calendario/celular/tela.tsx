import { Suspense } from "react";
import { bloco, Esperando, SectionTitle } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/current-user";
import { situacaoDoLink } from "@/lib/calendar/situacao";
import { getProfile } from "@/lib/profiles/repo";
import { exigir } from "@/lib/supabase/exigir";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { Painel } from "./painel";

/**
 * "Calendário do celular", em Ajustes: um link secreto que o Google Agenda ou o iPhone
 * relê sozinho. O calendário mostra rota, horário e voo; sem localizador.
 */
export function CalendarioDoCelular() {
  return (
    <div className="flex flex-col gap-6">
      <p className="text-texto-medio">
        Seus voos aparecem no Google Agenda ou no calendário do iPhone e se atualizam sozinhos. Você
        adiciona o link uma vez.
      </p>
      <Suspense fallback={<Esperando />}>
        <Situacao />
      </Suspense>
      <ComoAdicionar />
    </div>
  );
}

async function Situacao() {
  const user = await getCurrentUser();
  const supabase = await createSupabaseServerClient();
  const [feed, profile] = await Promise.all([
    supabase
      .from("calendar_feeds")
      .select("created_at, last_fetched_at")
      .eq("user_id", user.id)
      .maybeSingle(),
    getProfile(user.id),
  ]);
  const linha = exigir(feed, "Falha ao ler o calendário no celular");
  const tz = profile?.timezone ?? "America/Sao_Paulo";
  return <Painel situacao={linha ? situacaoDoLink(linha, tz) : null} />;
}

function ComoAdicionar() {
  return (
    <section aria-labelledby="como" className={`${bloco} flex flex-col gap-3`}>
      <SectionTitle id="como">Como adicionar</SectionTitle>
      <ol className="text-texto-medio flex list-decimal flex-col gap-2 pl-5">
        <li>
          <span className="text-texto-forte">iPhone ou Mac:</span> toque em “Abrir no iPhone ou Mac”
          e confirme “Assinar”.
        </li>
        <li>
          <span className="text-texto-forte">Google Agenda:</span> no computador, em “Outras
          agendas”, escolha “+” e “Do URL”, cole o link e confirme. O celular mostra a agenda
          depois.
        </li>
      </ol>
      <p className="text-apagado text-sm">
        Quem tiver o link vê os seus voos ativos: rota, horário e número do voo, sem localizador nem
        valores. Se o link vazar, gere outro: o antigo para na hora.
      </p>
    </section>
  );
}
