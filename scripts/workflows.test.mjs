import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

// Regras dos workflows que antes eram só texto (auditoria A1.1, A1.2 e A2.17).
// Se um workflow novo quebrar uma delas, este teste falha antes do merge.

const dir = path.join(import.meta.dirname, "..", ".github", "workflows");
const workflows = readdirSync(dir)
  .filter((f) => f.endsWith(".yml"))
  .map((f) => {
    const texto = readFileSync(path.join(dir, f), "utf8");
    return { arquivo: f, texto, yaml: parse(texto) };
  });

// Os segredos de produção têm nomes que só existem nos ambientes do GitHub
// (PROD_...). Assim, sem o ambiente configurado o job falha em vez de rodar
// com um segredo geral do repositório, e nenhum branch consegue lê-los.
const SEGREDOS_DE_PRODUCAO = [
  "PROD_SUPABASE_ACCESS_TOKEN",
  "PROD_BACKUP_PASSPHRASE",
  "PROD_TELEGRAM_BOT_TOKEN",
  "PROD_VERCEL_DEPLOY_HOOK",
];
const SEGREDOS_GERAIS_ANTIGOS = [
  "SUPABASE_ACCESS_TOKEN",
  "BACKUP_PASSPHRASE",
  "TELEGRAM_BOT_TOKEN",
];
const AMBIENTES = ["producao-rotina", "producao-risco"];
// Tudo o que grava em produção fora do fluxo normal espera a aprovação do dono.
const SO_COM_APROVACAO = ["supabase-restore.yml", "supabase-setup-jobs.yml", "supabase-auth.yml"];

describe("workflows do GitHub", () => {
  it("existe pelo menos a CI e os workflows do Supabase", () => {
    expect(workflows.length).toBeGreaterThanOrEqual(6);
  });

  it("nenhum workflow lê os segredos gerais antigos do repositório", () => {
    const usos = [];
    for (const w of workflows) {
      for (const s of SEGREDOS_GERAIS_ANTIGOS) {
        if (new RegExp(`secrets\\.${s}\\b`).test(w.texto)) usos.push(`${w.arquivo}: ${s}`);
      }
    }
    expect(usos).toEqual([]);
  });

  it("todo job que usa credencial de produção declara um dos dois ambientes", () => {
    const semAmbiente = [];
    for (const w of workflows) {
      for (const [nome, job] of Object.entries(w.yaml.jobs)) {
        const usaSegredo = SEGREDOS_DE_PRODUCAO.some((s) =>
          JSON.stringify(job).includes(`secrets.${s}`),
        );
        if (usaSegredo && !AMBIENTES.includes(job.environment)) {
          semAmbiente.push(`${w.arquivo}: ${nome}`);
        }
      }
    }
    expect(semAmbiente).toEqual([]);
  });

  it("restauração, agendador e ajustes de login esperam a aprovação do dono", () => {
    for (const arquivo of SO_COM_APROVACAO) {
      const w = workflows.find((x) => x.arquivo === arquivo);
      expect(w, `${arquivo} deveria existir`).toBeTruthy();
      for (const job of Object.values(w.yaml.jobs)) {
        expect(job.environment, arquivo).toBe("producao-risco");
      }
    }
  });

  // P28: o piloto passou no critério (docs/piloto-mutacao.md). Roda por semana, nunca
  // em todo PR, sem credencial e só lendo o repositório.
  it("a mutação roda por semana ou à mão, só lendo o repositório e sem segredo", () => {
    const w = workflows.find((x) => x.arquivo === "mutacao.yml");
    expect(w, "falta .github/workflows/mutacao.yml").toBeTruthy();
    expect(Object.keys(w.yaml.on).sort()).toEqual(["schedule", "workflow_dispatch"]);
    expect(w.yaml.permissions).toEqual({ contents: "read" });
    expect(w.texto).not.toMatch(/secrets\./);
    expect(w.texto).toContain("npm run mutacao");
    for (const job of Object.values(w.yaml.jobs)) expect(job.environment).toBeUndefined();
  });

  it("o vigia mantém ligados ele mesmo e o backup, sem religar o que o dono desligou", () => {
    const { jobs, permissions } = workflows.find((w) => w.arquivo === "vigia.yml").yaml;
    expect(permissions).toEqual({});
    // Só o job que renova pode mexer nos workflows; o que confere o app segue sem permissão.
    expect(jobs.saude.permissions).toBeUndefined();
    expect(jobs.manter.permissions).toEqual({ actions: "write" });
    const passo = jobs.manter.steps[0];
    const agendadosDeProducao = ["vigia.yml", "supabase-backup.yml"];
    expect(passo.env.WORKFLOWS.split(" ")).toEqual(agendadosDeProducao);
    for (const arquivo of agendadosDeProducao)
      expect(workflows.find((w) => w.arquivo === arquivo).yaml.on.schedule).toBeTruthy();
    expect(passo.run).toContain("active | disabled_inactivity)");
    // O ramo do desligado à mão só avisa: nada de "enable" nele.
    expect(passo.run).toMatch(/disabled_manually\) echo "::warning::[^"\n]*" ;;/);
  });

  it("o vigia renova de verdade: tenta de novo, e respeita o desligado à mão", () => {
    const { run, env } = workflows.find((w) => w.arquivo === "vigia.yml").yaml.jobs.manter.steps[0];
    const pasta = mkdtempSync(path.join(tmpdir(), "vigia-"));
    // Um gh de mentira: falha nas primeiras $FALHAS chamadas, com o erro na saída normal.
    writeFileSync(
      path.join(pasta, "gh"),
      `#!/bin/bash
echo "$*" >> "$PASTA/chamadas"
[ "$(wc -l < "$PASTA/chamadas")" -le "$FALHAS" ] && { echo '{"message":"502"}'; exit 1; }
[ "$2" = -X ] || echo "$ESTADO"
exit 0
`,
      { mode: 0o755 },
    );
    const rodar = (ESTADO, FALHAS = 0) => {
      writeFileSync(path.join(pasta, "chamadas"), "");
      const r = spawnSync("bash", ["-e", "-c", run], {
        env: {
          ...{ PATH: `${pasta}:${process.env.PATH}`, PASTA: pasta, ESPERA: "0" },
          ...{ ESTADO, FALHAS: String(FALHAS), WORKFLOWS: env.WORKFLOWS, GITHUB_REPOSITORY: "a/b" },
        },
      });
      const chamadas = readFileSync(path.join(pasta, "chamadas"), "utf8");
      return { saida: r.status, renovados: chamadas.match(/-X PUT \S+\/enable/g)?.length ?? 0 };
    };
    expect(rodar("active")).toEqual({ saida: 0, renovados: 2 });
    expect(rodar("disabled_inactivity")).toEqual({ saida: 0, renovados: 2 });
    expect(rodar("active", 1)).toEqual({ saida: 0, renovados: 2 });
    expect(rodar("disabled_manually")).toEqual({ saida: 0, renovados: 0 });
    expect(rodar("outro").saida).toBe(1);
    expect(rodar("active", 99).saida).toBe(1);
    rmSync(pasta, { recursive: true });
  });

  it("o diagnóstico não altera a configuração de login", () => {
    const w = workflows.find((x) => x.arquivo === "supabase-diagnostico.yml");
    expect(w.texto).not.toMatch(/supabase-auth-(urls|signup)\.mjs/);
  });

  it("todo workflow declara as permissões do token do GitHub", () => {
    const semPermissao = workflows.filter((w) => !w.yaml.permissions).map((w) => w.arquivo);
    expect(semPermissao).toEqual([]);
  });

  it("toda ação de terceiros é fixada por SHA, não por etiqueta que pode mudar", () => {
    const soltas = [];
    for (const w of workflows) {
      for (const m of w.texto.matchAll(/uses:\s*([^\s#]+)/g)) {
        if (!/@[0-9a-f]{40}$/.test(m[1])) soltas.push(`${w.arquivo}: ${m[1]}`);
      }
    }
    expect(soltas).toEqual([]);
  });

  it("a CI roda o banco de teste e os testes de ponta a ponta, sem credencial de produção", () => {
    const ci = workflows.find((x) => x.arquivo === "ci.yml");
    expect(Object.keys(ci.yaml.jobs)).toEqual(
      expect.arrayContaining(["verify", "banco", "ponta-a-ponta", "gate"]),
    );
    expect(ci.texto).not.toMatch(/secrets\.PROD_/);
    for (const [nome, job] of Object.entries(ci.yaml.jobs)) {
      expect(job.environment, `ci.yml: ${nome}`).toBeUndefined();
    }
  });

  it("o job do banco reaplica as migrações, confere os tipos, prova as regras quebrando-as e sonda com a chave pública", () => {
    const passos = JSON.stringify(workflows.find((x) => x.arquivo === "ci.yml").yaml.jobs.banco);
    for (const script of [
      "reaplicar-migracoes.mjs",
      "quebrar-regras.mjs",
      "sonda-chave-publica.mjs --como-producao",
      "tipos:banco",
      "test:banco",
    ]) {
      expect(passos).toContain(script);
    }
  });

  it("a aprovação do dono roda a versão da main e nunca executa o código do PR", () => {
    const w = workflows.find((x) => x.arquivo === "aprovacao.yml");
    expect(w, "falta .github/workflows/aprovacao.yml").toBeTruthy();
    expect(Object.keys(w.yaml.on)).toEqual(["pull_request_target"]);
    expect(w.texto).not.toMatch(/github\.event\.pull_request\.head/);
    expect(w.texto).not.toMatch(/\bref:/);
    expect(w.texto).not.toMatch(/secrets\./);
    expect(w.texto).not.toMatch(/npm (ci|install)/);
    expect(w.yaml.permissions).toEqual({ contents: "read", "pull-requests": "write" });
  });

  // P24: a avaliação de verdade gasta a chave da Anthropic do dono.
  it("a chave da Anthropic só aparece no ambiente avaliacao-ia, que espera o dono", () => {
    const fora = [];
    for (const w of workflows) {
      for (const [nome, job] of Object.entries(w.yaml.jobs)) {
        if (/secrets\.ANTHROPIC/.test(JSON.stringify(job)) && job.environment !== "avaliacao-ia")
          fora.push(`${w.arquivo}: ${nome}`);
      }
      // Fora de um job (env do workflow inteiro), o segredo chegaria a todos os jobs.
      const { jobs: _jobs, ...resto } = w.yaml;
      if (/secrets\.ANTHROPIC/.test(JSON.stringify(resto))) fora.push(`${w.arquivo}: (topo)`);
    }
    expect(fora).toEqual([]);
  });

  it.each([
    ["avaliacao-extracao.yml", "avaliar-extracao"],
    ["avaliacao-conversa.yml", "avaliar-conversa"],
  ])("%s roda só pela etiqueta, num PR deste repositório", (arquivo, etiqueta) => {
    const w = workflows.find((x) => x.arquivo === arquivo);
    expect(w, `falta .github/workflows/${arquivo}`).toBeTruthy();
    expect(w.yaml.on).toEqual({ pull_request: { types: ["labeled"] } });
    expect(w.yaml.permissions).toEqual({});
    const jobs = Object.values(w.yaml.jobs);
    expect(jobs).toHaveLength(1);
    const [job] = jobs;
    expect(job.environment).toBe("avaliacao-ia");
    expect(job.if).toContain(`github.event.label.name == '${etiqueta}'`);
    expect(job.if).toContain("github.event.pull_request.head.repo.full_name == github.repository");
    expect(job.permissions).toEqual({ contents: "write", "pull-requests": "write" });
    // Entradas vindas do PR só por variável de ambiente, nunca coladas no comando.
    for (const passo of job.steps) {
      expect(String(passo.run ?? "")).not.toMatch(/\$\{\{/);
    }
    // Achado da revisão limpa: roda o commit em que o dono pôs a etiqueta, não a ponta do
    // branch na hora da aprovação. Se o branch andou, o teste de repetição recusa a nota.
    const checkout = job.steps.find((p) => String(p.uses ?? "").startsWith("actions/checkout"));
    expect(checkout.with.ref).toBe("${{ github.event.pull_request.head.sha }}");
  });

  it("a CI tem um job final 'gate' que sempre roda e depende de todos os outros", () => {
    const ci = workflows.find((x) => x.arquivo === "ci.yml").yaml;
    const outros = Object.keys(ci.jobs).filter((j) => j !== "gate");
    expect(ci.jobs.gate, "falta o job gate").toBeTruthy();
    expect(String(ci.jobs.gate.if)).toContain("always()");
    expect([ci.jobs.gate.needs].flat().sort()).toEqual(outros.sort());
  });

  // P18: migração com aprovação e na ordem certa.
  describe("migração e publicação (P18)", () => {
    const w = workflows.find((x) => x.arquivo === "supabase-migrate.yml");
    const jobs = w.yaml.jobs;

    it("só começa depois da CI verde de um push na main; não roda direto no push", () => {
      expect(Object.keys(w.yaml.on).sort()).toEqual(["workflow_dispatch", "workflow_run"]);
      expect(w.yaml.on.workflow_run).toMatchObject({
        workflows: ["CI"],
        types: ["completed"],
        branches: ["main"],
      });
      for (const trecho of [
        "workflow_run.conclusion == 'success'",
        "workflow_run.event == 'push'",
        "workflow_run.head_branch == 'main'",
        "head_repository.full_name == github.repository",
      ]) {
        expect(String(jobs.pendentes.if)).toContain(trecho);
      }
    });

    it("aplicar migração espera o clique do dono, em qualquer workflow", () => {
      const aplicam = [];
      for (const x of workflows) {
        for (const [nome, job] of Object.entries(x.yaml.jobs)) {
          const passos = JSON.stringify(job.steps ?? []);
          if (/supabase-migrate\.mjs(?! --pendentes)/.test(passos)) {
            aplicam.push(`${x.arquivo}: ${nome}: ${job.environment}`);
          }
        }
      }
      expect(aplicam.length).toBeGreaterThan(0);
      for (const a of aplicam) expect(a).toMatch(/: producao-risco$/);
      expect(jobs.migrar.environment).toBe("producao-risco");
      expect(JSON.stringify(jobs.pendentes.steps)).toContain("supabase-migrate.mjs --pendentes");
    });

    it("o app só é publicado depois da migração (ou sem migração), e só o último commit da main", () => {
      expect([jobs.publicar.needs].flat()).toEqual(expect.arrayContaining(["pendentes", "migrar"]));
      const condicao = String(jobs.publicar.if);
      expect(condicao).toContain("needs.migrar.result == 'success'");
      expect(condicao).toContain("needs.migrar.result == 'skipped'");
      expect(condicao).not.toMatch(/failure|cancelled/);
      const passos = JSON.stringify(jobs.publicar.steps);
      expect(passos).toContain("refs/heads/main");
      expect(passos).toContain("PROD_VERCEL_DEPLOY_HOOK");
    });

    it("a Vercel não publica a main sozinha: quem publica é este workflow", () => {
      const vercel = JSON.parse(
        readFileSync(path.join(import.meta.dirname, "..", "vercel.json"), "utf8"),
      );
      expect(vercel.git.deploymentEnabled).toEqual({ main: false, "**": false });
    });
  });
});
