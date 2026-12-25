import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { registrarFalha } from "@/lib/falhas";
import { addDays, diffDays, weekday } from "@/lib/holidays/dates";
import { listDecryptedKeys } from "@/lib/integrations/repo";
import { claimInterval } from "@/lib/notify/config";
import { buscasQueCabem, contarBusca } from "@/lib/prices/cota";
import { filterOffers, normalizeAirline } from "@/lib/prices/filter";
import { lerLinhaDoMonitor, MONITOR_COLS, type LinhaDoMonitor } from "@/lib/prices/linha";
import { serpapi } from "@/lib/prices/providers/serpapi";
import type { FetchLike } from "@/lib/prices/providers/types";
import { holidaysFor } from "@/lib/prices/repo";
import type { Offer } from "@/lib/prices/types";
import type { Profile } from "@/lib/profiles/repo";
import { precosVistos, voosDaRotina } from "@/lib/semanas/repo";
import type { TrechoDaSemana } from "@/lib/semanas/sem-viagem";
import { lerMarcas } from "@/lib/semanas/sem-viagem-repo";
import { proximasSemanas, rotinaDe } from "@/lib/semanas/semanas";
import { exigir } from "@/lib/supabase/exigir";
import { utcToLocal } from "@/lib/trips/time";
import { testeAberto } from "./placar";
import { escolherNaSemana, rotaDaPonte, sobraDoMes, vooParaComprar, type Escolha } from "./regras";
import { inicioDoTeste, lerComprasDeMentira } from "./repo";

const FUSO = "America/Sao_Paulo";
/** Depois das checagens das 7h, que se espalham por até 24 minutos. */
const DEPOIS_DAS = "08:00";
const INTERVALO_MIN = 22 * 60;
/** Cobre os 150 dias que os monitores olham à frente. */
const SEMANAS = 22;
/** Com o saldo (4 s) e duas buscas seguidas, uma pessoa leva 20 s no pior caso. */
const ESPERA_DA_BUSCA_MS = 8_000;
/** Voo a menos que isto não espera a vez: em poucos dias o app já não poderia comprar. */
const DIAS_COM_PRESSA = 21;

type Trecho = Parameters<typeof escolherNaSemana<LinhaDoMonitor>>[0] & {
  trecho: TrechoDaSemana;
};
interface Candidata extends Trecho {
  escolha: Escolha<LinhaDoMonitor>;
}

const chaveDo = (t: TrechoDaSemana) => `${t.de}|${t.para}|${t.dia}`;
const chaveDaData = (r: { origin: string; destination: string }, date: string) =>
  `${r.origin.trim()}|${r.destination.trim()}|${date}`;

/** Monitores semanais ligados. Linha fora do formato fica de fora, sem travar as outras. */
async function monitoresSemanais(admin: SupabaseClient, userId: string) {
  const lidos = await admin
    .from("price_monitors")
    .select(MONITOR_COLS)
    .eq("user_id", userId)
    .eq("active", true)
    .eq("kind", "weekly")
    .order("created_at");
  exigir(lidos, "Falha ao ler os monitores da compra de mentira");
  const monitores: LinhaDoMonitor[] = [];
  for (const m of lidos.data ?? []) {
    try {
      monitores.push(lerLinhaDoMonitor(m));
    } catch (e) {
      await registrarFalha("mentira:regra-do-monitor", e);
    }
  }
  return monitores;
}

/** Quando cada data foi conferida pela última vez, para as que não deram certo se revezarem. */
async function ultimasConferencias(admin: SupabaseClient, userId: string) {
  const lidas = await admin
    .from("buscas_de_compra")
    .select("origin, destination, flight_date, feita_em")
    .eq("user_id", userId)
    .eq("motivo", "conferir")
    .order("feita_em")
    .limit(1000);
  exigir(lidas, "Falha ao ler as conferências de preço");
  const linhas = z
    .array(
      z.object({
        origin: z.string(),
        destination: z.string(),
        flight_date: z.string(),
        feita_em: z.string(),
      }),
    )
    .parse(lidas.data ?? []);
  return new Map(linhas.map((l) => [chaveDaData(l, l.flight_date), l.feita_em]));
}

/**
 * De cada sentido, o trecho a conferir hoje: primeiro o que tem pressa, todo dia até dar
 * certo; depois os outros se revezam, do que espera há mais tempo para o mais recente.
 */
async function trechosDeHoje(
  admin: SupabaseClient,
  p: Profile,
  now: string,
  jaAnotados: Set<string>,
): Promise<Candidata[]> {
  const timeZone = p.timezone || FUSO;
  const hoje = utcToLocal(now, timeZone).slice(0, 10);
  const monitores = await monitoresSemanais(admin, p.id);
  const daPonte = new Map(monitores.filter(rotaDaPonte).map((m) => [m.id, m]));
  const rotina = rotinaDe(monitores, p.home_city);
  if (!rotina || !daPonte.size) return [];
  const [flights, precos, marcas, holidays, conferidas] = await Promise.all([
    voosDaRotina(admin, p.id, now),
    precosVistos(admin, p.id, rotina, now, addDays(hoje, (SEMANAS + 1) * 7)),
    lerMarcas(admin, p.id),
    holidaysFor(admin, p.id, p, hoje),
    ultimasConferencias(admin, p.id),
  ]);
  const semanas = proximasSemanas({
    rotina,
    bookings: flights.map((f) => f.bookings),
    flights,
    precos,
    holidays,
    marcas,
    now,
    timeZone,
    quantas: SEMANAS,
  });
  return (["ida", "volta"] as const).flatMap((qual) => {
    const ids = new Set(rotina[qual]?.monitores.map((m) => m.id));
    const doSentido = precos.flatMap(({ monitorId, date, cents }) => {
      const monitor = ids.has(monitorId) ? daPonte.get(monitorId) : undefined;
      return monitor ? [{ date, cents, monitor }] : [];
    });
    const candidatas = semanas.flatMap((s): Candidata[] => {
      const perna = s[qual];
      if (perna?.tipo !== "falta" || jaAnotados.has(chaveDo(perna.trecho))) return [];
      const { trecho, datas } = perna;
      const entrada = {
        hoje,
        qual,
        datas,
        precos: doSentido.filter((x) => datas.includes(x.date)),
      };
      const escolha = escolherNaSemana(entrada);
      return escolha ? [{ ...entrada, trecho, escolha }] : [];
    });
    const vez = ({ escolha: e }: Candidata) => conferidas.get(chaveDaData(e.monitor, e.date)) ?? "";
    return candidatas
      .sort((a, b) => vez(a).localeCompare(vez(b)) || a.trecho.dia.localeCompare(b.trecho.dia))
      .slice(0, 1);
  });
}

/** Busca a data no Google e devolve o voo que o app compraria agora; null: não se confirmou. */
async function conferirNoGoogle(
  e: Escolha<LinhaDoMonitor>,
  key: string,
  f: FetchLike,
): Promise<Offer | null> {
  const m = e.monitor;
  const r = await serpapi().search(
    {
      origin: m.origin,
      destination: m.destination,
      dates: [e.date],
      directOnly: true,
      originTimeZone: FUSO,
    },
    key,
    (url, init) => f(url, { ...init, signal: AbortSignal.timeout(ESPERA_DA_BUSCA_MS) }),
  );
  if (r.failedDates.length) throw new Error("a busca no Google falhou");
  const windows =
    m.rule.kind === "weekly" ? m.rule.slots.filter((s) => s.weekday === weekday(e.date)) : [];
  // Mesmo que o monitor aceite conexão, a compra de mentira só olha voo direto.
  return vooParaComprar(
    filterOffers(r.offers, m, [{ date: e.date, windows }]),
    e.date,
    e.tetoCents,
  );
}

/**
 * Confere no Google até a escolha ficar de pé com preços de agora, e anota. O preço novo
 * refaz a conta dos R$ 30: se a quinta subiu, a sexta é conferida também (regra 7).
 */
async function conferirEAnotar(
  admin: SupabaseClient,
  userId: string,
  c: Candidata,
  ctx: { key: string; now: string; f: FetchLike; reservar: () => boolean },
): Promise<void> {
  const conferidos = new Map<string, Offer>();
  let { precos, escolha }: { precos: Trecho["precos"]; escolha: Candidata["escolha"] | null } = c;
  while (escolha && !conferidos.has(escolha.date)) {
    if (!ctx.reservar()) return;
    const { monitor: m, date } = escolha;
    const rota = { origin: m.origin, destination: m.destination };
    await contarBusca(admin, userId, { motivo: "conferir", ...rota, date }, ctx.now);
    const voo = await conferirNoGoogle(escolha, ctx.key, ctx.f);
    // Fora do teto na hora: a data sai da conta. Outro monitor da mesma data também.
    precos = precos.filter((p) => p.date !== date);
    if (voo) {
      conferidos.set(date, voo);
      precos.push({ date, cents: voo.priceCents, monitor: m });
    }
    escolha = escolherNaSemana({ ...c, precos });
  }
  const voo = escolha && conferidos.get(escolha.date);
  if (!escolha || !voo) return;
  const { de, para, dia } = c.trecho;
  exigir(
    await admin.from("compras_de_mentira").upsert(
      {
        user_id: userId,
        de,
        para,
        dia,
        origin: escolha.monitor.origin,
        destination: escolha.monitor.destination,
        departs_local: `${voo.date}T${voo.time}`,
        airline: normalizeAirline(voo.airline),
        flight_number: voo.flightNumber,
        price_cents: voo.priceCents,
        teto_cents: escolha.tetoCents,
        decidido_em: ctx.now,
      },
      { onConflict: "user_id,de,para,dia", ignoreDuplicates: true },
    ),
    "Falha ao anotar a compra de mentira",
  );
}

async function comprasDaPessoa(
  admin: SupabaseClient,
  p: Profile,
  key: string,
  now: string,
  f: FetchLike,
): Promise<void> {
  const timeZone = p.timezone || FUSO;
  const hoje = utcToLocal(now, timeZone).slice(0, 10);
  if (!testeAberto(await inicioDoTeste(admin, p.id), hoje, timeZone)) return;
  const compras = await lerComprasDeMentira(admin, p.id);
  const candidatas = await trechosDeHoje(admin, p, now, new Set(compras.map(chaveDo)));
  if (!candidatas.length) return;
  const cota = await buscasQueCabem(admin, p.id, key, now, f);
  if (!cota.ok) throw new Error(`sem conferir preços: ${cota.motivo}`);
  let sobra = sobraDoMes(cota.cabem, now);
  const reservar = () => sobra-- > 0;
  await Promise.all(
    candidatas.map((c) =>
      conferirEAnotar(admin, p.id, c, { key, now, f, reservar }).catch((e) =>
        registrarFalha("mentira:conferir-preco", e),
      ),
    ),
  );
}

/**
 * A rodada diária da compra de mentira: anota, sem comprar nada, o que o app compraria.
 * Roda no agendador, num ciclo sem checagem de preço (`ocupado` falso), para as duas não
 * disputarem o tempo da função, e só com folga até `prazo` (epoch ms, o limite para começar
 * trabalho novo). Falha de uma pessoa não para as outras.
 */
export async function rodarCompraDeMentira(
  admin: SupabaseClient,
  now: string,
  { ocupado, prazo }: { ocupado: boolean; prazo: number },
  f: FetchLike = fetch,
  relogio: () => number = Date.now,
): Promise<void> {
  // O prazo já deixa 25 s até o fim da função: cabe a rodada de uma pessoa.
  const semTempo = () => relogio() > prazo;
  if (ocupado || semTempo() || utcToLocal(now, FUSO).slice(11, 16) < DEPOIS_DAS) return;
  if (!(await claimInterval("mentira_last_run", now, INTERVALO_MIN)).claimed) return;
  const chaves = await listDecryptedKeys(admin, "serpapi");
  if (!chaves.size) return;
  const perfis = await admin
    .from("profiles")
    .select("*")
    .in("id", [...chaves.keys()]);
  exigir(perfis, "Falha ao ler os perfis da compra de mentira");
  for (const p of (perfis.data ?? []) as Profile[]) {
    if (semTempo()) break;
    try {
      await comprasDaPessoa(admin, p, chaves.get(p.id) ?? "", now, f);
    } catch (e) {
      await registrarFalha("mentira:rodada", e);
    }
  }
}
