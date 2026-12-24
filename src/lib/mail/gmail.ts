import { z } from "zod";
import { cleanText } from "@/lib/extract/text";

/**
 * Cliente fino da Gmail API (só leitura), com `fetch` injetável. Não guarda nada:
 * quem chama decide o que persistir (só metadados, nunca o corpo).
 */
export const GMAIL_API = "https://gmail.googleapis.com/gmail/v1/users/me";

type FetchLike = typeof fetch;

/** Remetentes de companhias, agências e programas de milhas (conferir com e-mails reais). */
export const TRAVEL_SENDERS = [
  "voeazul.com.br",
  "voeazul-news.com.br",
  "voegol.com.br",
  "latam.com",
  "latamairlines.com",
  "smiles.com.br",
  "tudoazul.com.br",
  "latampass.com",
  "123milhas.com",
  "123milhas.com.br",
  "decolar.com",
  "zupper.com.br",
  "maxmilhas.com.br",
  "viajanet.com.br",
  "submarinoviagens.com.br",
  "livelo.com.br",
  "trip.com",
];

/** Duas consultas: por remetente e por termos (pega agências fora da lista). Spam e lixeira inclusos. */
export function scanQueries(years = 5): string[] {
  return [
    `in:anywhere newer_than:${years}y from:(${TRAVEL_SENDERS.join(" OR ")})`,
    `in:anywhere newer_than:${years}y (localizador OR "código de reserva" OR "codigo da reserva" OR e-ticket OR "bilhete eletrônico" OR "cartão de embarque")`,
  ];
}

export class GmailError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** O Gmail respondeu, mas não no formato da API. */
export class GmailFormatoError extends Error {
  constructor() {
    super("Gmail: resposta fora do formato");
  }
}

const erroSchema = z.object({
  error: z.object({
    errors: z.array(z.object({ reason: z.string().regex(/^[A-Za-z]{1,40}$/) })).min(1),
  }),
});

/**
 * O motivo que o Google dá para a recusa ("rateLimitExceeded"), para o registro de falhas dizer
 * se foi o limite de pedidos ou o acesso. Só essa palavra: o resto da resposta não é guardado.
 */
async function motivoDaRecusa(res: Response): Promise<string> {
  const lido = erroSchema.safeParse(await res.json().catch(() => null));
  return lido.success ? ` (${lido.data.error.errors[0].reason})` : "";
}

const objetoSchema = z.record(z.string(), z.unknown());

async function get(path: string, token: string, f: FetchLike) {
  const res = await f(`${GMAIL_API}${path}`, {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok)
    throw new GmailError(res.status, `Gmail respondeu ${res.status}${await motivoDaRecusa(res)}`);
  // Cada leitor abaixo confere os campos que usa; aqui só se exige um objeto.
  const lido = objetoSchema.safeParse(await res.json());
  if (!lido.success) throw new GmailFormatoError();
  return lido.data;
}

/** Uma página de ids (até 500), com spam e lixeira. */
export async function listMessageIds(
  token: string,
  q: string,
  pageToken: string | null,
  f: FetchLike = fetch,
): Promise<{ ids: string[]; nextPageToken: string | null }> {
  const p = new URLSearchParams({ q, includeSpamTrash: "true", maxResults: "500" });
  if (pageToken) p.set("pageToken", pageToken);
  const j = await get(`/messages?${p}`, token, f);
  const msgs = (j.messages as { id: string }[] | undefined) ?? [];
  return { ids: msgs.map((m) => m.id), nextPageToken: (j.nextPageToken as string) ?? null };
}

/**
 * E-mails adicionados desde `startHistoryId` (sincronização incremental).
 * Lança GmailError(404) quando o id é antigo demais: aí refaz a busca recente.
 */
export async function listHistory(
  token: string,
  startHistoryId: string,
  pageToken: string | null,
  f: FetchLike = fetch,
): Promise<{ ids: string[]; nextPageToken: string | null; historyId: string | null }> {
  const p = new URLSearchParams({
    startHistoryId,
    historyTypes: "messageAdded",
    maxResults: "500",
  });
  if (pageToken) p.set("pageToken", pageToken);
  const j = await get(`/history?${p}`, token, f);
  const ids = new Set<string>();
  for (const h of (j.history as
    { messagesAdded?: { message?: { id?: string } }[] }[] | undefined) ?? []) {
    for (const a of h.messagesAdded ?? []) if (a.message?.id) ids.add(a.message.id);
  }
  return {
    ids: [...ids],
    nextPageToken: (j.nextPageToken as string) ?? null,
    historyId: (j.historyId as string) ?? null,
  };
}

/** Busca recente (quando o histórico expirou): as mesmas consultas, só os últimos dias. */
export function recentQueries(days = 30): string[] {
  return scanQueries().map((q) => q.replace(/newer_than:\d+y/, `newer_than:${days}d`));
}

interface Part {
  mimeType?: string;
  filename?: string;
  headers?: { name: string; value: string }[];
  body?: { data?: string; size?: number };
  parts?: Part[];
}

// Parte do e-mail conferida na entrada (M6); campos que o app não usa passam sem olhar.
const partSchema: z.ZodType<Part> = z.lazy(() =>
  z.looseObject({
    mimeType: z.string().optional(),
    filename: z.string().optional(),
    headers: z.array(z.looseObject({ name: z.string(), value: z.string() })).optional(),
    body: z.looseObject({ data: z.string().optional(), size: z.number().optional() }).optional(),
    parts: z.array(partSchema).optional(),
  }),
);

/** O `payload` da mensagem do Gmail, conferido. Sem payload: parte vazia. */
function lerPayload(j: Record<string, unknown>): Part {
  if (j.payload == null) return {};
  const lido = partSchema.safeParse(j.payload);
  if (!lido.success) throw new GmailFormatoError();
  return lido.data;
}

export interface MessageMeta {
  id: string;
  receivedAt: string;
  from: string;
  subject: string;
  listUnsubscribe: boolean;
}

function header(headers: { name: string; value: string }[] | undefined, name: string) {
  return headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? "";
}

export function parseMeta(j: Record<string, unknown>): MessageMeta {
  const payload = lerPayload(j);
  const internal = Number(j.internalDate ?? 0);
  return {
    id: String(j.id ?? ""),
    receivedAt: new Date(Number.isFinite(internal) && internal > 0 ? internal : 0).toISOString(),
    from: header(payload.headers, "From"),
    subject: header(payload.headers, "Subject"),
    listUnsubscribe: Boolean(header(payload.headers, "List-Unsubscribe")),
  };
}

/** Cabeçalhos mínimos para o pré-filtro (remetente, assunto, se é lista de e-mails). */
export async function getMeta(token: string, id: string, f: FetchLike = fetch) {
  const p = new URLSearchParams({ format: "metadata" });
  for (const h of ["From", "Subject", "List-Unsubscribe"]) p.append("metadataHeaders", h);
  return parseMeta(await get(`/messages/${encodeURIComponent(id)}?${p}`, token, f));
}

const decode = (data: string) => Buffer.from(data, "base64url").toString("utf8");

/** Texto do e-mail: prefere text/plain; senão, o HTML limpo. Anexos ficam de fora. */
export function bodyText(payload: Part): string {
  const plain: string[] = [];
  const html: string[] = [];
  const walk = (p: Part) => {
    if (p.filename) return; // anexo
    if (p.body?.data) {
      if (p.mimeType === "text/plain") plain.push(decode(p.body.data));
      else if (p.mimeType === "text/html") html.push(decode(p.body.data));
    }
    for (const c of p.parts ?? []) walk(c);
  };
  walk(payload);
  const text = plain.join("\n").trim();
  // Muitos e-mails de companhia têm um text/plain vazio ou só "veja no navegador".
  return text.length >= 200 ? cleanText(text) : cleanText(html.join("\n") || text);
}

export async function getBody(token: string, id: string, f: FetchLike = fetch) {
  const j = await get(`/messages/${encodeURIComponent(id)}?format=full`, token, f);
  return { meta: parseMeta(j), text: bodyText(lerPayload(j)) };
}

/** Link para abrir a mensagem no Gmail (na conta logada). */
export function gmailLink(id: string): string {
  return `https://mail.google.com/mail/u/0/#all/${encodeURIComponent(id)}`;
}
