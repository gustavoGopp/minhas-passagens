"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/current-user";
import { registrarFalha } from "@/lib/falhas";
import { MENSAGEM_DO_TETO, registrarChamadas, reservarLeitura } from "@/lib/extract/consumo";
import { extractBookings, type ExtractInput } from "@/lib/extract/extract";
import { getDecryptedKey } from "@/lib/integrations/repo";
import {
  draftFromExtraction,
  draftSchema,
  purchaseAfterFlight,
  rowsFromDraft,
  todayInBrazil,
  type BookingDraft,
} from "@/lib/trips/draft";
import { jaCadastrada, lerListaDeOnibus, type ErroDeLinha } from "@/lib/trips/colar";
import { campoDoErro, faltaCompanhia, mensagemNoCampo } from "./campo-do-erro";
import { cidadeNoLugarDoCodigo } from "./cidade-no-campo";
import {
  createTrip,
  deleteTrip,
  listTrips,
  setCheckin,
  setIgnoreMissingLeg,
  setIgnoreMissingReturn,
  setSemUso,
  setTripStatus,
  updateTrip,
} from "@/lib/trips/repo";
import { semUsoSchema } from "@/lib/trips/sem-uso";

export interface ExtractState {
  drafts?: BookingDraft[];
  warnings?: string[];
  error?: string;
  model?: string;
}

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
const MAX_BYTES = 3_800_000;

export async function extractAction(
  _prev: ExtractState,
  formData: FormData,
): Promise<ExtractState> {
  const user = await getCurrentUser();
  const apiKey = await getDecryptedKey(user.id, "anthropic");
  if (!apiKey)
    return {
      error:
        "Cadastre sua chave da Anthropic em Mais → Integrações para usar a leitura automática.",
    };

  let input: ExtractInput;
  let source: "text" | "image" = "text";
  const file = formData.get("file");
  const text = String(formData.get("text") ?? "").trim();
  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_BYTES)
      return { error: "Arquivo muito grande (máx. ~3,8 MB). Tente um print menor." };
    const base64 = Buffer.from(await file.arrayBuffer()).toString("base64");
    source = "image";
    if (file.type === "application/pdf") input = { kind: "pdf", base64 };
    else if ((IMAGE_TYPES as readonly string[]).includes(file.type))
      input = { kind: "image", mediaType: file.type as (typeof IMAGE_TYPES)[number], base64 };
    else return { error: "Envie uma imagem (JPG, PNG, WEBP) ou PDF." };
  } else if (text.length >= 20) {
    input = { kind: "text", text };
  } else {
    return { error: "Cole o texto da confirmação ou escolha um print/PDF." };
  }

  // Teto diário da leitura com IA (P25): envio e leitura automática somam 30 por dia.
  // A leitura é reservada antes da chamada: duas ao mesmo tempo não passam do teto.
  const reserva = await reservarLeitura(user.id, "envio");
  if (reserva === null) return { error: MENSAGEM_DO_TETO };
  // Conteúdo sem passagem é resposta válida: não paga o modelo de reforço à toa.
  const result = await extractBookings(apiKey, input, { allowEmpty: true });
  await registrarChamadas(user.id, "envio", result.chamadas, undefined, reserva);
  if (!result.ok) return { error: result.error };
  if (result.data.bookings.length === 0) {
    return { error: "Não encontrei passagens nesse conteúdo.", warnings: result.data.warnings };
  }
  return {
    drafts: result.data.bookings.map((b) => draftFromExtraction(b, source)),
    warnings: [...result.avisos, ...result.data.warnings],
    model: result.model,
  };
}

export interface SaveState {
  error?: string;
  /** Chave do campo com o erro (`data-campo` no formulário), para marcar e pôr o foco. */
  campo?: string;
  /** A mensagem com o nome do campo ("Trecho 1, De: …"), mostrada logo embaixo dele. */
  erroNoCampo?: string;
  savedId?: string;
}

export async function saveBookingAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const user = await getCurrentUser();
  let raw: unknown;
  try {
    raw = JSON.parse(String(formData.get("payload") ?? ""));
  } catch {
    return { error: "Dados do formulário inválidos." };
  }
  // M2: no Manual a companhia começa sem escolha; a mensagem diz isso em português.
  const semCompanhia = faltaCompanhia(raw);
  if (semCompanhia) {
    const error = "Escolha a companhia.";
    return {
      error,
      campo: semCompanhia.chave,
      erroNoCampo: mensagemNoCampo(semCompanhia.nome, error),
    };
  }
  // M3: "Rio" em De vira "RIO", que não é aeroporto; a tela pergunta qual e aqui recusa.
  const cidade = cidadeNoLugarDoCodigo(raw);
  if (cidade) {
    return {
      error: cidade.mensagem,
      campo: cidade.chave,
      erroNoCampo: mensagemNoCampo(cidade.nome, cidade.mensagem),
    };
  }
  const parsed = draftSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    if (!issue) return { error: "Verifique os campos." };
    // M1: a tela marca e foca o campo, e embaixo dele diz qual é ("Trecho 1, De: …").
    // A mensagem do fim do formulário continua a mesma (cenário C2).
    const campo = campoDoErro(issue.path);
    return campo
      ? {
          error: issue.message,
          campo: campo.chave,
          erroNoCampo: mensagemNoCampo(campo.nome, issue.message),
        }
      : { error: issue.message };
  }
  if (purchaseAfterFlight(parsed.data)) {
    return {
      error: "A compra não pode ser depois do voo. Confira a data da compra e o ano do voo.",
      campo: "purchased_on",
    };
  }
  const rows = rowsFromDraft(parsed.data);
  let id = parsed.data.id;
  try {
    if (id) await updateTrip(user.id, id, rows);
    else id = await createTrip(user.id, rows);
  } catch (e) {
    // O detalhe técnico vai para o registro de falhas; a tela diz o que fazer (G2).
    await registrarFalha("tela:salvar-passagem", e);
    const semTrechos = e instanceof Error && /ficou gravada sem trechos/.test(e.message);
    return {
      error: semTrechos
        ? "Não deu para salvar os trechos. A passagem ficou gravada sem trechos: apague-a na lista e cadastre de novo."
        : "Não deu para salvar agora. Confira a passagem e tente de novo.",
    };
  }
  revalidatePath("/app");
  revalidatePath(`/app/passagens/${id}`);
  return { savedId: id };
}

export interface ColarState {
  gravadas?: number;
  jaExistiam?: number;
  erros?: ErroDeLinha[];
  error?: string;
}

/**
 * Lista colada de passagens de ônibus (uma por linha, sem IA). Um erro em
 * qualquer linha recusa a lista inteira; o que já está cadastrado é pulado,
 * então colar de novo depois de uma falha não duplica.
 */
export async function colarOnibusAction(
  _prev: ColarState,
  formData: FormData,
): Promise<ColarState> {
  const user = await getCurrentUser();
  const texto = String(formData.get("lista") ?? "");
  if (texto.length > 10_000) return { error: "Lista grande demais. Cole até 30 linhas." };
  const { rascunhos, erros } = lerListaDeOnibus(texto, todayInBrazil());
  if (erros.length) return { erros };
  let gravadas = 0;
  let jaExistiam = 0;
  try {
    // Só a passagem ativa conta como "já cadastrada": a cancelada pode ser comprada de novo.
    const trips = await listTrips(user.id);
    const ativas = new Set(trips.bookings.filter((b) => b.status === "active").map((b) => b.id));
    const flights = trips.flights.filter((f) => ativas.has(f.booking_id));
    for (const d of rascunhos) {
      if (jaCadastrada(d, flights)) {
        jaExistiam++;
        continue;
      }
      await createTrip(user.id, rowsFromDraft(draftSchema.parse(d)));
      gravadas++;
    }
  } catch (e) {
    await registrarFalha("tela:colar-onibus", e);
    return {
      error: `Não deu para gravar agora. ${gravadas} de ${rascunhos.length} foram gravadas. Cole a lista de novo: as já gravadas são puladas.`,
    };
  } finally {
    if (gravadas) revalidatePath("/app");
  }
  return { gravadas, jaExistiam };
}

const idSchema = z.uuid();

export async function setStatusAction(formData: FormData) {
  const user = await getCurrentUser();
  const id = idSchema.parse(formData.get("id"));
  const status = z.enum(["active", "cancelled", "rebooked"]).parse(formData.get("status"));
  await setTripStatus(user.id, id, status);
  revalidatePath("/app");
  revalidatePath(`/app/passagens/${id}`);
}

export async function deleteBookingAction(formData: FormData) {
  const user = await getCurrentUser();
  const id = idSchema.parse(formData.get("id"));
  await deleteTrip(user.id, id);
  revalidatePath("/app");
  redirect("/app");
}

export async function toggleCheckinAction(formData: FormData) {
  const user = await getCurrentUser();
  const flightId = idSchema.parse(formData.get("flight_id"));
  await setCheckin(user.id, flightId, formData.get("done") === "true");
  revalidatePath("/app");
  // A tela da passagem também mostra o check-in (o formulário só tem o trecho).
  revalidatePath("/(app)/app/passagens/[id]", "page");
}

/** "Não vou usar" um trecho, ou "Vou usar, sim". */
export async function semUsoAction(formData: FormData) {
  const user = await getCurrentUser();
  const flightId = idSchema.parse(formData.get("flight_id"));
  const como = z.enum(["", ...semUsoSchema.options]).parse(formData.get("sem_uso"));
  await setSemUso(user.id, flightId, como || null);
  revalidatePath("/app", "layout");
}

export async function ignoreMissingReturnAction(formData: FormData) {
  const user = await getCurrentUser();
  const flightId = idSchema.parse(formData.get("flight_id"));
  await setIgnoreMissingReturn(user.id, flightId, formData.get("value") !== "false");
  revalidatePath("/app");
  revalidatePath("/app/avisos");
}

export async function ignoreMissingLegAction(formData: FormData) {
  const user = await getCurrentUser();
  const flightId = idSchema.parse(formData.get("flight_id"));
  await setIgnoreMissingLeg(user.id, flightId, formData.get("value") !== "false");
  revalidatePath("/app");
  revalidatePath("/app/avisos");
}
