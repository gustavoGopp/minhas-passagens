import { z } from "zod";
import { MODELOS_PADRAO } from "@/lib/extract/modelos";

/**
 * Variáveis públicas (prefixo NEXT_PUBLIC_) são embutidas no bundle do cliente
 * pelo Next.js; por isso são lidas por nome literal, não via process.env[chave].
 */
const publicSchema = z.object({
  /** Opcional: a origem real da requisição é usada no OAuth. */
  NEXT_PUBLIC_APP_URL: z.url().optional(),
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
});

const serverSchema = z.object({
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  /** Base64 de 32 bytes. Gere com: openssl rand -base64 32 */
  BYOK_MASTER_KEY: z
    .string()
    .refine(
      (v) => Buffer.from(v, "base64").length === 32,
      "BYOK_MASTER_KEY deve ter 32 bytes em base64",
    ),
  EXTRACTION_MODEL_DEFAULT: z.string().default(MODELOS_PADRAO.padrao),
  EXTRACTION_MODEL_RETRY: z.string().default(MODELOS_PADRAO.reforco),
});

/**
 * Variáveis opcionais do servidor: cada uma tem um valor alternativo no código
 * (configuração gravada no banco, padrão do provedor). Ausência não é erro.
 */
const opcionalSchema = z.object({
  /** Segredo que o agendador e o vigia enviam (Vercel Cron e pg_cron). */
  CRON_SECRET: z.string().optional(),
  NEXT_PUBLIC_APP_URL: z.string().optional(),
  /** Preenchidas pela Vercel. */
  VERCEL_PROJECT_PRODUCTION_URL: z.string().optional(),
  VERCEL_GIT_REPO_OWNER: z.string().optional(),
  VERCEL_GIT_REPO_SLUG: z.string().optional(),
  /** "dono/repositorio" onde o vigia confere o último backup. */
  BACKUP_GITHUB_REPO: z.string().optional(),
  TELEGRAM_BOT_TOKEN: z.string().optional(),
  VAPID_SUBJECT: z.string().optional(),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().optional(),
  GOOGLE_OAUTH_CLIENT_ID: z.string().optional(),
  GOOGLE_OAUTH_CLIENT_SECRET: z.string().optional(),
  /**
   * E-mail da conta do dono da instância, que recebe os alertas do vigia. Sem ele,
   * vale a conta mais antiga. Conferido em src/lib/dono.ts, não aqui: valor errado
   * não pode derrubar as outras leituras de envOpcional().
   */
  DONO_EMAIL: z.string().optional(),
});

export type PublicEnv = z.infer<typeof publicSchema>;
export type ServerEnv = z.infer<typeof serverSchema>;
export type EnvOpcional = z.infer<typeof opcionalSchema>;

function formatIssues(prefix: string, error: z.ZodError): string {
  const lines = error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`);
  return `${prefix}\n${lines.join("\n")}\nVeja .env.example para os nomes esperados.`;
}

export function parsePublicEnv(source: Record<string, string | undefined>): PublicEnv {
  const result = publicSchema.safeParse(source);
  if (!result.success) {
    throw new Error(
      formatIssues("Variáveis públicas de ambiente ausentes ou inválidas:", result.error),
    );
  }
  return result.data;
}

export function parseServerEnv(source: Record<string, string | undefined>): ServerEnv {
  const result = serverSchema.safeParse(source);
  if (!result.success) {
    throw new Error(formatIssues("Variáveis de servidor ausentes ou inválidas:", result.error));
  }
  return result.data;
}

let publicCache: PublicEnv | undefined;
let serverCache: ServerEnv | undefined;

/** Variáveis públicas, validadas uma vez. Seguras para uso no cliente. */
export function publicEnv(): PublicEnv {
  publicCache ??= parsePublicEnv({
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
  return publicCache;
}

/** Variáveis de servidor, validadas uma vez. Nunca importe em componentes cliente. */
export function serverEnv(): ServerEnv {
  serverCache ??= parseServerEnv(process.env);
  return serverCache;
}

/**
 * Variáveis opcionais do servidor. Lidas a cada chamada, sem cache: os testes
 * trocam esses valores entre um caso e outro. Só recusa valor que não seja texto.
 */
export function envOpcional(): EnvOpcional {
  return opcionalSchema.parse(process.env);
}
