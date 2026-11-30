import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { defineConfig, globalIgnores } from "eslint/config";
import { builtinRules } from "eslint/use-at-your-own-risk";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import { USOS_DA_CHAVE_DE_SERVICO } from "./scripts/chave-de-servico.mjs";

// As mensagens destas travas são lidas pelo agente: cada uma diz o que fazer no lugar.
// Testes de cada trava: scripts/lint-travas.test.mjs.

const TESTES = ["src/**/*.test.{ts,tsx}", "src/test/**"];

/** P27: limite de linhas por função (sem contar linhas em branco e comentários). */
export const TETO_DE_FUNCAO = 150;

/**
 * P27: funções que já passavam do limite quando a trava entrou (30/11/2026). O teto
 * de cada arquivo é o tamanho da maior função de hoje: ela pode diminuir, não crescer.
 * Quando diminuir, baixe o número (o teste da catraca avisa). Saia da lista ao ficar
 * abaixo de TETO_DE_FUNCAO. Medidos de novo depois do merge do PR 66 (ônibus), que
 * entrou antes da trava e fez crescer o detalhe do monitor, o formulário e o agendador.
 */
export const TETOS_HERDADOS = {
  "src/app/(app)/app/calendario/page.tsx": 257,
  "src/app/(app)/app/monitor/[id]/page.tsx": 215,
  "src/app/(app)/app/monitor/monitor-form.tsx": 437,
  "src/app/(app)/app/passagens/booking-form.tsx": 361,
  "src/lib/holidays/hebrew.ts": 157,
  "src/lib/jobs/tick.ts": 238,
  "src/lib/mail/scan.ts": 160,
  "src/lib/prices/repo.ts": 156,
  "src/lib/trips/rules.ts": 153,
};

const tamanhoDeFuncao = (max) => [
  "error",
  {
    max,
    skipBlankLines: true,
    skipComments: true,
  },
];

// A regra do ESLint não aceita mensagem própria; esta a reaproveita e diz o que fazer.
const regraOriginal = builtinRules.get("max-lines-per-function");
const travas = {
  rules: {
    "tamanho-de-funcao": {
      meta: {
        ...regraOriginal.meta,
        messages: {
          exceed: `${regraOriginal.meta.messages.exceed} Separe em funções menores, cada uma com nome que diga o que faz e com teste. Não aumente o teto em eslint.config.mjs.`,
        },
      },
      create: (context) => regraOriginal.create(context),
    },
  },
};

/**
 * P27: módulos marcados com `import "server-only"`. Lidos do disco, para a lista
 * acompanhar o código sem manutenção à mão.
 */
function modulosDoServidor() {
  const raiz = import.meta.dirname;
  const achados = [];
  const visitar = (pasta) => {
    for (const e of readdirSync(pasta, { withFileTypes: true })) {
      const p = path.join(pasta, e.name);
      if (e.isDirectory()) visitar(p);
      else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) {
        if (/^import "server-only";/m.test(readFileSync(p, "utf8")))
          achados.push(path.relative(path.join(raiz, "src"), p).replace(/\.tsx?$/, ""));
      }
    }
  };
  visitar(path.join(raiz, "src", "lib"));
  return achados.sort();
}

const escapar = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
const SERVIDOR = `/(^|\\/)(${modulosDoServidor().map(escapar).join("|")})$/`;

const MSG_GRAVACAO =
  "Gravação no banco com o erro ignorado: envolva em exigir(await …, 'contexto') (@/lib/supabase/exigir) ou leia `error` e trate.";
const MSG_CONVERSAO =
  "Conversão forçada de dado que vem de fora: valide com um esquema zod (.parse ou .safeParse; exemplos em src/lib/prices/schema.ts). Para linha do banco, use os tipos gerados (src/lib/supabase/database.types.ts) em vez de `as unknown as`.";
const MSG_CLIENTE =
  'Arquivo do navegador ("use client") importando módulo do servidor (marcado com server-only). Chame uma ação de servidor (actions.ts) ou importe só o tipo: `import type { … }`.';

// P23: o supabase-js devolve o erro em vez de lançar. Gravação (insert, update,
// upsert, delete) com o resultado descartado faz falha parecer sucesso.
const TRAVA_GRAVACAO = [
  "ExpressionStatement > AwaitExpression > CallExpression",
  "ExpressionStatement > CallExpression:not([callee.name='exigir'])",
  "VariableDeclarator[id.type='ObjectPattern']:not(:has(ObjectPattern > Property[key.name='error'])) > AwaitExpression > CallExpression",
].map((onde) => ({
  selector: `${onde}:has(MemberExpression[property.name='from']):has(MemberExpression[property.name=/^(insert|update|upsert|delete)$/])`,
  message: MSG_GRAVACAO,
}));

// P27: resposta de API, JSON e linha do banco não viram tipo por decreto.
const TRAVA_CONVERSAO = [
  "TSAsExpression > AwaitExpression > CallExpression[callee.property.name='json']",
  "TSAsExpression > AwaitExpression > CallExpression[callee.property.name='catch'] > MemberExpression > CallExpression[callee.property.name='json']",
  "TSAsExpression > CallExpression[callee.object.name='JSON'][callee.property.name='parse']",
  "TSAsExpression > TSAsExpression[typeAnnotation.type='TSUnknownKeyword']",
].map((selector) => ({ selector, message: MSG_CONVERSAO }));

// P27: o navegador não importa código do servidor (só o tipo).
const TRAVA_CLIENTE = {
  selector: `Program:has(> ExpressionStatement[directive='use client']) ImportDeclaration[importKind='value'][source.value=${SERVIDOR}]:has(ImportSpecifier[importKind='value'], ImportDefaultSpecifier, ImportNamespaceSpecifier)`,
  message: MSG_CLIENTE,
};

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // P20: a chave de serviço do Supabase ignora as regras de acesso. Só os arquivos
  // da lista curta (scripts/chave-de-servico.mjs) podem importá-la.
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: Object.keys(USOS_DA_CHAVE_DE_SERVICO),
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/lib/supabase/admin", "**/supabase/admin"],
              message:
                "A chave de serviço ignora as regras de acesso. Use o cliente da pessoa (@/lib/supabase/server) ou uma função de um arquivo da lista curta (scripts/chave-de-servico.mjs) que filtre pelo id da sessão.",
            },
          ],
        },
      ],
    },
  },
  // Um só bloco para no-restricted-syntax: num config plano, o último bloco que
  // define a regra substitui as opções dos anteriores.
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: TESTES,
    rules: {
      "no-restricted-syntax": ["error", ...TRAVA_GRAVACAO, ...TRAVA_CONVERSAO, TRAVA_CLIENTE],
    },
  },
  // Exceção: arquivo protegido da avaliação da extração (só muda com a etiqueta do
  // dono). Monta dublês do cliente da API, não lê dado de fora: a conversão forçada
  // é liberada só nele; as outras travas continuam.
  {
    files: ["src/lib/extract/avaliacao/rodada.ts"],
    rules: {
      "no-restricted-syntax": ["error", ...TRAVA_GRAVACAO, TRAVA_CLIENTE],
    },
  },
  // P27: variáveis de ambiente lidas e validadas num só lugar. Exceções: o próprio
  // módulo; instrumentation.ts, onde o Next troca NEXT_RUNTIME na compilação; e o
  // roteiro da avaliação da extração, que roda fora do app.
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: [...TESTES, "src/lib/env.ts", "src/instrumentation.ts", "src/**/*.avaliacao.ts"],
    rules: {
      "no-restricted-properties": [
        "error",
        {
          object: "process",
          property: "env",
          message:
            "Leia variáveis de ambiente por serverEnv(), publicEnv() ou envOpcional() de src/lib/env.ts. Variável nova entra no esquema de lá, com validação.",
        },
      ],
    },
  },
  // P27: camadas. src/lib é a base: não depende de telas nem de componentes.
  {
    files: ["src/lib/**/*.{ts,tsx}"],
    rules: {
      "import/no-restricted-paths": [
        "error",
        {
          basePath: import.meta.dirname,
          zones: [
            {
              target: "./src/lib",
              from: ["./src/app", "./src/components"],
              message:
                "src/lib não importa de src/app nem de src/components. Mova o que for compartilhado para src/lib e importe de lá nas telas.",
            },
          ],
        },
      ],
    },
  },
  // P27: tamanho de função, com teto herdado para as que já passavam do limite.
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: TESTES,
    plugins: { travas },
    rules: { "travas/tamanho-de-funcao": tamanhoDeFuncao(TETO_DE_FUNCAO) },
  },
  ...Object.entries(TETOS_HERDADOS).map(([arquivo, teto]) => ({
    // Colchetes de rota ([id]) são literais, não classe de caracteres do glob.
    files: [arquivo.replace(/[[\]\\]/g, "\\$&")],
    rules: { "travas/tamanho-de-funcao": tamanhoDeFuncao(teto) },
  })),
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts"]),
]);

export default eslintConfig;
