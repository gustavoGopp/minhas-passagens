import { registrarFalha } from "@/lib/falhas";
import type { HolidayEvent } from "@/lib/holidays/types";
import type { MudancaDeVoo } from "@/lib/mail/mudancas";
import { mudancasPendentes } from "@/lib/mail/mudancas-repo";
import { vouchersPendentes } from "@/lib/mail/vouchers-repo";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { alvosPelaFrente, checagensNoAlvo } from "@/lib/prices/no-alvo";
import { listChecks, precosDasChecagens, type MonitorRow } from "@/lib/prices/repo";
import { pendencias } from "@/lib/trips/pendencias";
import type { BookingRow, FlightRow } from "@/lib/trips/draft";
import { emUso } from "@/lib/trips/sem-uso";
import { semValor } from "@/lib/trips/reports";
import type { CreditRow } from "@/lib/trips/rules";
import { alertasDaPessoa } from "@/lib/semanas/repetidas";
import { datasSemViagem } from "@/lib/semanas/sem-aviso";
import type { SemViagem } from "@/lib/semanas/sem-viagem";
import { lerMarcas } from "@/lib/semanas/sem-viagem-repo";
import { rotinaDe, type Rotina } from "@/lib/semanas/semanas";

/** Monitores ativos com preço no alvo em alguma data que a pessoa ainda não comprou. */
export async function precosNoAlvo(
  userId: string,
  monitores: MonitorRow[],
  viagens: {
    bookings: BookingRow[];
    flights: FlightRow[];
    holidays: HolidayEvent[];
    rotina: Rotina | null;
    marcas: SemViagem[];
    now: string;
  },
) {
  const ativos = monitores.filter((m) => m.active);
  const checagens = await listChecks(
    userId,
    ativos.map((m) => m.id),
    14,
  );
  const situacao = new Map(viagens.bookings.map((b) => [b.id, b.status]));
  return alvosPelaFrente({
    monitores: ativos,
    checagens,
    // Uma leitura por checagem: juntas, passariam do teto de linhas do banco.
    precos: (
      await Promise.all(
        checagensNoAlvo(ativos, checagens).map((c) => precosDasChecagens(userId, [c.id])),
      )
    ).flat(),
    trechos: viagens.flights.map((f) => ({ ...f, status: situacao.get(f.booking_id) ?? "" })),
    holidays: viagens.holidays,
    now: viagens.now,
    semViagem: (rota) =>
      datasSemViagem({
        rotina: viagens.rotina,
        voos: viagens.flights.filter((f) => situacao.get(f.booking_id) === "active" && emUso(f)),
        marcas: viagens.marcas,
        rota,
      }),
  });
}

/**
 * O que os e-mails por conferir dizem dos voos: para "Precisa de você" e para a tela do dia
 * do voo. Se a leitura falhar, devolve null: o resto da tela continua, a falha fica no
 * registro e a frase não diz que está tudo certo.
 */
export async function mudancasDoInicio(
  userId: string,
  viagens: { bookings: BookingRow[]; flights: FlightRow[] },
  now: string,
): Promise<MudancaDeVoo[] | null> {
  return mudancasPendentes(await createSupabaseServerClient(), userId, viagens, now).catch(
    async (e) => {
      await registrarFalha("inicio:mudancas-de-voo", e);
      return null;
    },
  );
}

/** Os alertas das viagens, para "Precisa de você" e para a frase do Início. */
export function alertasDoInicio(input: {
  bookings: BookingRow[];
  flights: FlightRow[];
  credits: CreditRow[];
  monitores: MonitorRow[];
  homeCity: string | null;
  now: string;
}) {
  return alertasDaPessoa({ ...input, rotina: rotinaDe(input.monitores, input.homeCity) });
}

/**
 * Todos os avisos de "Precisa de você", na ordem da lista. O Início mostra os
 * primeiros (`noInicio`); a tela /app/avisos mostra todos.
 */
export async function avisos(input: {
  userId: string;
  bookings: BookingRow[];
  flights: FlightRow[];
  credits: CreditRow[];
  monitores: MonitorRow[];
  homeCity: string | null;
  holidays: HolidayEvent[];
  /** O próximo voo, cujo check-in o Início já mostra no alto (null: mostra todos). */
  proximoId: string | null;
  /** De `mudancasDoInicio`. */
  mudancas: MudancaDeVoo[];
  now: string;
}) {
  const { bookings, flights, credits, now } = input;
  const supabase = await createSupabaseServerClient();
  const rotina = rotinaDe(input.monitores, input.homeCity);
  return pendencias({
    alerts: alertasDoInicio(input),
    flights,
    credits,
    proximoId: input.proximoId,
    alvos: await precosNoAlvo(input.userId, input.monitores, {
      bookings,
      flights,
      holidays: input.holidays,
      rotina,
      marcas: await lerMarcas(supabase, input.userId),
      now,
    }),
    vouchers: await vouchersPendentes(input.userId, credits, now).catch(async (e) => {
      await registrarFalha("inicio:vouchers", e);
      return [];
    }),
    semValor: bookings.filter(semValor).length,
    mudancas: input.mudancas,
  });
}
