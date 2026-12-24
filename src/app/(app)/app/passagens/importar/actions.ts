"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/current-user";
import { registrarFalha } from "@/lib/falhas";
import { decideCandidates } from "@/lib/mail/dedupe";
import {
  avancarBusca,
  cancelarBusca,
  candidatosPendentes,
  confirmarBusca,
  descartarCandidatos,
  descartarPendentes,
  emailConferido,
  iniciarBusca,
  marcarCandidato,
  type Progresso,
} from "@/lib/mail/importacao";
import { idsQueJaPassaram } from "@/lib/mail/passadas";
import { draftSchema, rowsFromDraft } from "@/lib/trips/draft";
import {
  createTrip,
  listTrips,
  setTripStatus,
  ultimasMudancas,
  updateTrip,
} from "@/lib/trips/repo";

const PATH = "/app/passagens/importar";

/** Recusa da conferência do rascunho (texto em português feito pelo app): vai para a tela. */
class Recusa extends Error {}

export async function startScanAction() {
  const user = await getCurrentUser();
  await iniciarBusca(user.id);
  revalidatePath(PATH);
}

/**
 * Aeroporto fora das listas e moeda não reconhecida pedem uma conferência que
 * esta tela não tem: a mensagem manda para o formulário, onde dá para conferir.
 */
function importMessage(message: string): string {
  if (!/Conferi os horários|Escolha a moeda/.test(message)) return message;
  return `${message.split(". ")[0]}. Cadastre esta passagem pelo formulário (Passagens → Nova) para conferir os horários e a moeda.`;
}

export type ProgressState = Progresso;

/** Avança a varredura por até ~40 s (a tela chama em sequência enquanto estiver aberta). */
export async function advanceScanAction(): Promise<ProgressState> {
  const user = await getCurrentUser();
  return avancarBusca(user.id, Date.now() + 40_000);
}

/** O dono confirmou o custo: começa a leitura com IA (chave dele). */
export async function confirmScanAction(formData: FormData) {
  const user = await getCurrentUser();
  // Na mesma confirmação, o dono decide se os e-mails novos serão lidos sozinhos.
  await confirmarBusca(user.id, formData.get("auto_sync") === "on");
  revalidatePath(PATH);
}

export async function cancelScanAction() {
  const user = await getCurrentUser();
  await cancelarBusca(user.id);
  revalidatePath(PATH);
}

export interface ImportState {
  imported?: number;
  updated?: number;
  cancelled?: number;
  skipped?: number;
  errors?: string[];
}

const idsSchema = z.array(z.uuid()).max(500);

/** Importa os candidatos marcados (novas, atualizações e cancelamentos). Duplicadas são descartadas. */
export async function importCandidatesAction(
  _prev: ImportState,
  formData: FormData,
): Promise<ImportState> {
  const user = await getCurrentUser();
  const selected = new Set(idsSchema.parse(formData.getAll("candidate")));
  let candidates;
  try {
    candidates = await candidatosPendentes(user.id);
  } catch (e) {
    await registrarFalha("tela:importar", e);
    return { errors: ["Não deu para ler as passagens encontradas agora. Tente de novo."] };
  }
  const [trips, alteradaEm] = await Promise.all([listTrips(user.id), ultimasMudancas(user.id)]);
  const decisions = decideCandidates({ candidates, ...trips, alteradaEm });
  const out: Required<ImportState> = {
    imported: 0,
    updated: 0,
    cancelled: 0,
    skipped: 0,
    errors: [],
  };
  const now = new Date().toISOString();

  for (const d of decisions) {
    if (!selected.has(d.id)) continue;
    const c = candidates.find((x) => x.id === d.id)!;
    // Vários e-mails da mesma passagem: o que se importa é a passagem juntada.
    const draft = d.junta?.draft ?? c.draft;
    /** Os outros e-mails que entraram na passagem juntada saem da lista junto com ela. */
    const fecharGrupo = async (bookingId: string) => {
      for (const outro of d.junta?.de ?? [])
        if (outro !== d.id) await marcarCandidato(user.id, outro, "dismissed", bookingId, now);
    };
    const mark = (status: "imported" | "dismissed", bookingId: string | null) =>
      marcarCandidato(user.id, d.id, status, bookingId, now);
    try {
      if (d.kind === "duplicate") {
        await mark(
          "dismissed",
          d.coveredBy && trips.bookings.some((b) => b.id === d.coveredBy) ? d.coveredBy : null,
        );
        out.skipped++;
        continue;
      }
      if (d.kind === "cancel" && d.bookingId) {
        await setTripStatus(user.id, d.bookingId, "cancelled");
        await mark("imported", d.bookingId);
        await fecharGrupo(d.bookingId);
        out.cancelled++;
        continue;
      }
      if (d.kind === "update" && d.bookingId) {
        // Remarcação (issue 115): grava a passagem cadastrada com o que os e-mails
        // mudaram. Os trechos cadastrados vêm com o id; o que o e-mail não cita fica como
        // está. O valor, a data da compra e a etiqueta são os da passagem cadastrada.
        if (!d.junta) throw new Recusa("Confira esta passagem.");
        // "Remarcada" é uma marca do dono na passagem: um e-mail não a tira.
        const eraRemarcada =
          trips.bookings.find((b) => b.id === d.bookingId)?.status === "rebooked";
        const merged =
          eraRemarcada && d.junta.draft.status === "active"
            ? { ...d.junta.draft, status: "rebooked" as const }
            : d.junta.draft;
        const parsed = draftSchema.safeParse(merged);
        if (!parsed.success)
          throw new Recusa(parsed.error.issues[0]?.message ?? "Confira esta passagem.");
        await updateTrip(user.id, d.bookingId, rowsFromDraft(parsed.data));
        await mark("imported", d.bookingId);
        await fecharGrupo(d.bookingId);
        out.updated++;
        continue;
      }
      const parsed = draftSchema.safeParse(draft);
      if (!parsed.success)
        throw new Recusa(parsed.error.issues[0]?.message ?? "Confira esta passagem.");
      const id = await createTrip(user.id, rowsFromDraft(parsed.data));
      await mark("imported", id);
      await fecharGrupo(id);
      out.imported++;
    } catch (e) {
      // Recusa da conferência vai para a tela; falha técnica vai para o registro (G2).
      let motivo = "não deu para gravar agora. Tente de novo.";
      if (e instanceof Recusa) motivo = importMessage(e.message);
      else await registrarFalha("tela:importar", e);
      out.errors.push(`${draft.locator || "sem localizador"}: ${motivo}`);
    }
  }
  revalidatePath(PATH);
  revalidatePath("/app");
  revalidatePath("/app/gastos");
  return out;
}

/**
 * Limpa da lista só os e-mails de viagens que já passaram: os que a tela mostrava, e que
 * continuam passados na conta feita agora.
 */
export async function limparPassadasAction(formData: FormData) {
  const user = await getCurrentUser();
  const naTela = new Set(z.array(z.uuid()).max(1000).parse(formData.getAll("passada")));
  const candidates = await candidatosPendentes(user.id);
  const [trips, alteradaEm] = await Promise.all([listTrips(user.id), ultimasMudancas(user.id)]);
  const decisions = decideCandidates({ candidates, ...trips, alteradaEm });
  const passadas = idsQueJaPassaram(decisions, candidates, new Date().toISOString());
  await descartarCandidatos(
    user.id,
    [...passadas].filter((id) => naTela.has(id)),
  );
  revalidatePath(PATH);
  revalidatePath("/app");
}

/** Descarta os candidatos que sobraram (não importa nada). */
export async function dismissPendingAction() {
  const user = await getCurrentUser();
  await descartarPendentes(user.id);
  revalidatePath(PATH);
}

/** "Já conferi": a pessoa viu no Gmail o e-mail que o app não conseguiu ler. */
export async function jaConferiEmailAction(formData: FormData) {
  const user = await getCurrentUser();
  await emailConferido(user.id, z.uuid().parse(formData.get("id")));
  revalidatePath(PATH);
}
