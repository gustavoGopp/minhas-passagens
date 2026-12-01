/**
 * Link secreto do calendário no celular, lógica pura. O banco guarda só o sha256
 * do token; o link aparece uma vez, logo depois de gerado.
 */
import { createHash, randomBytes } from "node:crypto";

/** Token: 32 bytes aleatórios em base64url (43 caracteres). */
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
/** Grava a última leitura no máximo uma vez por hora (o calendário relê sozinho). */
const MARCA_DE_LEITURA_MIN = 60;

export function newFeedToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashFeedToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Aceita "<token>" ou "<token>.ics"; devolve null se o formato não bate. */
export function parseFeedParam(param: string): string | null {
  const token = param.endsWith(".ics") ? param.slice(0, -4) : param;
  return TOKEN_RE.test(token) ? token : null;
}

export function feedUrl(origin: string, token: string): string {
  return `${origin}/api/calendario/${token}.ics`;
}

/** A última leitura só é gravada se não houver uma na última hora. */
export function deveMarcarLeitura(ultima: string | null, agora: string): boolean {
  return !ultima || Date.parse(agora) - Date.parse(ultima) >= MARCA_DE_LEITURA_MIN * 60_000;
}

/** "webcal://…": o iPhone e o Mac abrem direto a tela de assinar o calendário. */
export function webcalUrl(url: string): string {
  return url.replace(/^https?:\/\//, "webcal://");
}
