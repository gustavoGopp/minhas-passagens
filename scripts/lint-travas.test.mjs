import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";
import { TETO_DE_FUNCAO, TETOS_HERDADOS } from "../eslint.config.mjs";

// As travas de lint, provadas com exemplos: o que deve ser recusado é recusado;
// o jeito certo passa. As da etapa 2b (P20, P23) e as da etapa 4 (P27).
const raiz = new URL("..", import.meta.url).pathname;
const eslint = new ESLint({ cwd: raiz });

async function mensagens(codigo, arquivo) {
  const [r] = await eslint.lintText(codigo, { filePath: arquivo });
  return r.messages;
}

async function regras(codigo, arquivo) {
  return (await mensagens(codigo, arquivo)).map((m) => m.ruleId);
}

/** Texto das mensagens de uma regra: a mensagem precisa dizer o que fazer. */
async function textos(codigo, arquivo, regra) {
  return (await mensagens(codigo, arquivo)).filter((m) => m.ruleId === regra).map((m) => m.message);
}

describe("trava: chave de serviço só na lista curta (P20)", () => {
  const importa =
    'import { createSupabaseAdminClient } from "@/lib/supabase/admin";\nexport const x = createSupabaseAdminClient;\n';

  it("recusa o import numa ação de tela", async () => {
    expect(await regras(importa, "src/app/(app)/app/qualquer/actions.ts")).toContain(
      "no-restricted-imports",
    );
  });

  it("recusa o import por caminho relativo", async () => {
    const relativo = importa.replace("@/lib/supabase/admin", "../../lib/supabase/admin");
    expect(await regras(relativo, "src/app/api/qualquer/route.ts")).toContain(
      "no-restricted-imports",
    );
  });

  it("aceita num arquivo da lista curta", async () => {
    expect(await regras(importa, "src/lib/jobs/tick.ts")).not.toContain("no-restricted-imports");
  });
});

describe("trava: gravação no banco com o erro ignorado (P23)", () => {
  const arquivo = "src/lib/qualquer/repo.ts";
  const recusados = {
    "await solto": `export async function f(db: any) { await db.from("t").update({ a: 1 }).eq("id", 1); }`,
    "sem await": `export function f(db: any) { db.from("t").insert({ a: 1 }); }`,
    "lê só data": `export async function f(db: any) { const { data } = await db.from("t").delete().eq("id", 1); return data; }`,
    upsert: `export async function f(db: any) { await db.from("t").upsert({ a: 1 }); }`,
  };
  for (const [caso, codigo] of Object.entries(recusados)) {
    it(`recusa: ${caso}`, async () => {
      expect(await regras(codigo, arquivo)).toContain("no-restricted-syntax");
    });
  }

  const aceitos = {
    "exigir(await …)": `import { exigir } from "@/lib/supabase/exigir";\nexport async function f(db: any) { exigir(await db.from("t").update({ a: 1 }).eq("id", 1), "x"); }`,
    "lê error": `export async function f(db: any) { const { error } = await db.from("t").insert({ a: 1 }); if (error) throw error; }`,
    "guarda o resultado": `export async function f(db: any) { const r = await db.from("t").delete().eq("id", 1); return r.error; }`,
    "coluna chamada error no insert continua exigindo leitura": `export async function f(db: any) { const { error } = await db.from("t").insert({ error: "x" }); return error; }`,
    "leitura (select) não é gravação": `export async function f(db: any) { await db.from("t").select("id"); }`,
  };
  for (const [caso, codigo] of Object.entries(aceitos)) {
    it(`aceita: ${caso}`, async () => {
      expect(await regras(codigo, arquivo)).not.toContain("no-restricted-syntax");
    });
  }
});

describe("trava: variável de ambiente só pelo src/lib/env.ts (P27)", () => {
  const le = `export const x = process.env.TELEGRAM_BOT_TOKEN;\n`;

  it("recusa process.env fora do módulo, e a mensagem diz o que usar", async () => {
    const t = await textos(le, "src/lib/notify/qualquer.ts", "no-restricted-properties");
    expect(t).toHaveLength(1);
    expect(t[0]).toMatch(/serverEnv\(\)/);
    expect(t[0]).toMatch(/src\/lib\/env\.ts/);
  });

  it("recusa também em tela e rota", async () => {
    expect(await regras(le, "src/app/api/qualquer/route.ts")).toContain("no-restricted-properties");
  });

  it("aceita no próprio src/lib/env.ts", async () => {
    expect(await regras(le, "src/lib/env.ts")).not.toContain("no-restricted-properties");
  });

  it("aceita em teste", async () => {
    expect(await regras(le, "src/lib/notify/qualquer.test.ts")).not.toContain(
      "no-restricted-properties",
    );
  });
});

describe("trava: dado de fora validado, não convertido à força (P27)", () => {
  const arquivo = "src/lib/qualquer/cliente.ts";
  const recusados = {
    "resposta .json() convertida": `export async function f(res: Response) { return (await res.json()) as { a: string }; }`,
    ".json().catch() convertida": `export async function f(res: Response) { return (await res.json().catch(() => ({}))) as { a?: string }; }`,
    "JSON.parse convertido": `export function f(s: string) { return JSON.parse(s) as { a: string }; }`,
    "as unknown as": `type A = { a: string };\nexport function f(x: { b: number }) { return x as unknown as A; }`,
    // PR 2 do plano de 02/12 (M6): o parser recebia a resposta já lida e convertia.
    "parser de resposta que converte o json recebido": `export function parseX(json: unknown) { return (json as { data?: { price?: number }[] }).data ?? []; }`,
    "parser de resposta que converte um pedaço do json": `export function parseX(json: unknown) { const o = json as Record<string, unknown>; return o.data; }`,
  };
  for (const [caso, codigo] of Object.entries(recusados)) {
    it(`recusa: ${caso}`, async () => {
      const t = await textos(codigo, arquivo, "no-restricted-syntax");
      expect(t).toHaveLength(1);
      expect(t[0]).toMatch(/zod/);
    });
  }

  const aceitos = {
    "validado com zod": `import { z } from "zod";\nconst S = z.object({ a: z.string() });\nexport async function f(res: Response) { return S.parse(await res.json()); }`,
    "as const": `export const x = ["a", "b"] as const;`,
    "conversão comum de tipo conhecido": `export function f(x: string | number) { return x as string; }`,
    "parser de resposta validado com zod": `import { z } from "zod";\nconst S = z.object({ data: z.array(z.object({ price: z.number() })).default([]) });\nexport function parseX(json: unknown) { return S.parse(json).data; }`,
    "parser com as const": `export function parseX(json: unknown) { return [json, "a"] as const; }`,
  };
  for (const [caso, codigo] of Object.entries(aceitos)) {
    it(`aceita: ${caso}`, async () => {
      expect(await regras(codigo, arquivo)).not.toContain("no-restricted-syntax");
    });
  }

  it("aceita em teste e no apoio de teste", async () => {
    const c = recusados["as unknown as"];
    expect(await regras(c, "src/lib/qualquer/cliente.test.ts")).not.toContain(
      "no-restricted-syntax",
    );
    expect(await regras(c, "src/test/fake.ts")).not.toContain("no-restricted-syntax");
  });
});

describe("exceção: dublês do cliente da API na avaliação da extração (P27)", () => {
  // Arquivo protegido (só muda com a etiqueta do dono): monta clientes falsos do SDK,
  // não lê dado de fora. A conversão forçada é liberada só nele; a P23 continua.
  const arquivo = "src/lib/extract/avaliacao/rodada.ts";

  it("aceita as unknown as", async () => {
    const c = `type A = { a: string };\nexport function f(x: { b: number }) { return x as unknown as A; }`;
    expect(await regras(c, arquivo)).not.toContain("no-restricted-syntax");
  });

  it("continua recusando gravação com o erro ignorado", async () => {
    const c = `export async function f(db: any) { await db.from("t").insert({ a: 1 }); }`;
    expect(await regras(c, arquivo)).toContain("no-restricted-syntax");
  });
});

describe("trava: fronteiras entre camadas (P27)", () => {
  it("recusa src/lib importando de src/app, com mensagem do que fazer", async () => {
    const c = `import { algo } from "@/app/(app)/app/passagens/actions";\nexport const x = algo;\n`;
    const t = await textos(c, "src/lib/trips/qualquer.ts", "import/no-restricted-paths");
    expect(t).toHaveLength(1);
    expect(t[0]).toMatch(/src\/lib/);
  });

  it("recusa src/lib importando de src/components", async () => {
    const c = `import { ErrorView } from "@/components/error-view";\nexport const x = ErrorView;\n`;
    expect(await regras(c, "src/lib/trips/qualquer.ts")).toContain("import/no-restricted-paths");
  });

  it("aceita src/app importando de src/lib", async () => {
    const c = `import { parseMoney } from "@/lib/trips/money";\nexport const x = parseMoney;\n`;
    expect(await regras(c, "src/app/(app)/app/qualquer/page.tsx")).not.toContain(
      "import/no-restricted-paths",
    );
  });

  const cliente = (imp) => `"use client";\n${imp}\nexport const x = 1;\n`;

  it("recusa arquivo do navegador importando módulo do servidor", async () => {
    const c = cliente(`import { runTick } from "@/lib/jobs/tick";\nconsole.log(runTick);`);
    const t = await textos(c, "src/app/(app)/app/qualquer/form.tsx", "no-restricted-syntax");
    expect(t).toHaveLength(1);
    expect(t[0]).toMatch(/server-only|servidor/);
  });

  it("aceita arquivo do navegador importando só o tipo", async () => {
    const c = cliente(`import type { Profile } from "@/lib/profiles/repo";\nlet p: Profile;`);
    expect(await regras(c, "src/app/(app)/app/qualquer/form.tsx")).not.toContain(
      "no-restricted-syntax",
    );
  });

  it("aceita arquivo de servidor importando módulo do servidor", async () => {
    const c = `import { runTick } from "@/lib/jobs/tick";\nexport const x = runTick;\n`;
    expect(await regras(c, "src/app/api/qualquer/route.ts")).not.toContain("no-restricted-syntax");
  });
});

describe("trava: tamanho de função (P27)", () => {
  const funcao = (n) =>
    `export function f() {\n${Array.from({ length: n - 2 }, (_, i) => `  console.log(${i});`).join("\n")}\n}\n`;

  it(`recusa função nova com mais de ${TETO_DE_FUNCAO} linhas, dizendo o que fazer`, async () => {
    const t = await textos(
      funcao(TETO_DE_FUNCAO + 1),
      "src/lib/qualquer/x.ts",
      "travas/tamanho-de-funcao",
    );
    expect(t).toHaveLength(1);
    expect(t[0]).toMatch(/separe|Separe/);
  });

  it(`aceita função com ${TETO_DE_FUNCAO} linhas`, async () => {
    expect(await regras(funcao(TETO_DE_FUNCAO), "src/lib/qualquer/x.ts")).not.toContain(
      "travas/tamanho-de-funcao",
    );
  });

  // Catraca: o teto herdado de cada arquivo é exatamente o tamanho da maior função
  // de hoje. Se a função diminuir, o teste pede para baixar o teto; crescer, o lint recusa.
  it("cada teto herdado é igual ao tamanho atual da maior função do arquivo", async () => {
    const medidor = new ESLint({
      cwd: raiz,
      overrideConfig: {
        rules: {
          "max-lines-per-function": ["error", { max: 1, skipBlankLines: true, skipComments: true }],
        },
      },
    });
    const medido = {};
    for (const arquivo of Object.keys(TETOS_HERDADOS)) {
      const [r] = await medidor.lintFiles([arquivo]);
      const tamanhos = r.messages
        .filter((m) => m.ruleId === "max-lines-per-function")
        .map((m) => Number(/\((\d+)\)/.exec(m.message)?.[1]));
      medido[arquivo] = Math.max(...tamanhos);
    }
    expect(medido).toEqual(TETOS_HERDADOS);
    for (const teto of Object.values(TETOS_HERDADOS)) expect(teto).toBeGreaterThan(TETO_DE_FUNCAO);
  });
});
