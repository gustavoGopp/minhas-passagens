import { NextResponse, type NextRequest } from "next/server";
import { registrarFalha } from "@/lib/falhas";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { TELAS } from "@/lib/telas/enderecos";
import { DEFAULT_TZ } from "@/lib/trips/draft";
import { utcToLocal } from "@/lib/trips/time";

/**
 * Anota que uma tela foi aberta hoje: só o nome dela e o dia, por 90 dias (exemplo 12 aprovado em
 * 26/12/2026). Nunca o endereço, que leva o id da passagem. Se falhar, a pessoa não perde nada.
 */
export async function POST(request: NextRequest) {
  // De outro site, o navegador manda outra origem: não conta.
  if (request.headers.get("sec-fetch-site") === "cross-site")
    return new NextResponse(null, { status: 403 });
  const pedida = await request.text();
  const tela = TELAS.find((t) => t === pedida);
  if (!tela) return new NextResponse(null, { status: 400 });
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return new NextResponse(null, { status: 401 });
  const dia = utcToLocal(new Date().toISOString(), DEFAULT_TZ).slice(0, 10);
  const { error } = await supabase
    .from("telas_abertas")
    .upsert(
      { user_id: data.user.id, tela, dia },
      { onConflict: "user_id,tela,dia", ignoreDuplicates: true },
    );
  if (error) await registrarFalha("telas:contar", new Error(error.message));
  return new NextResponse(null, { status: 204 });
}
