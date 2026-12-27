import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { EXTRA_EXPORT_COLUMNS } from "@/lib/account/export-tables";
import { lerTudo } from "@/lib/account/ler-tudo";
import { getOptionalUser } from "@/lib/auth/current-user";
import { listOverrides } from "@/lib/holidays/repo";
import { listIntegrationsPublic } from "@/lib/integrations/repo";
import { getProfile } from "@/lib/profiles/repo";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { listTrips } from "@/lib/trips/repo";
import { listCredits, listCreditUses } from "@/lib/trips/credits-repo";

/** Exporta todos os dados do usuário em JSON (sem chaves nem segredos). */
export async function GET() {
  const user = await getOptionalUser();
  if (!user) return NextResponse.json({ error: "não autenticado" }, { status: 401 });

  // As tabelas extras variam no laço abaixo; o cliente sem tipos por tabela aceita
  // o nome dinâmico. As colunas vêm de uma lista fixa (export-tables.ts).
  const supabase: SupabaseClient = await createSupabaseServerClient();
  const [profile, integrations, holidayOverrides, trips, credits, usos, ...extra] =
    await Promise.all([
      getProfile(user.id),
      listIntegrationsPublic(user.id),
      listOverrides(user.id),
      listTrips(user.id),
      listCredits(user.id),
      listCreditUses(user.id),
      ...Object.entries(EXTRA_EXPORT_COLUMNS).map(async ([table, cols]) => {
        return [table, await lerTudo(supabase, table, cols, user.id)] as const;
      }),
    ]);

  const payload = {
    exported_at: new Date().toISOString(),
    schema_version: 2,
    user: { id: user.id, email: user.email, name: user.name },
    profile,
    integrations,
    holiday_overrides: holidayOverrides,
    bookings: trips.bookings,
    flights: trips.flights,
    refunds_credits: credits,
    credit_uses: usos,
    ...Object.fromEntries(extra),
  };

  const stamp = new Date().toISOString().slice(0, 10);
  // Aos pedaços: a Vercel recusa resposta inteira acima de 4,5 MB, e o histórico só cresce.
  return new NextResponse(new Blob([JSON.stringify(payload)]).stream(), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="minhas-passagens-${stamp}.json"`,
      "cache-control": "no-store",
    },
  });
}
