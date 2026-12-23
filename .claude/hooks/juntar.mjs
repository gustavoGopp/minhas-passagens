#!/usr/bin/env node
// Quando o agente pode juntar um pull request (decisão do dono de 23/12/2026: "Claude, com
// tudo verde"). Continuam com o dono: banco, workflows, travas do agente e tudo que pede a
// etiqueta dele. Usado pela trava bloquear-comando.mjs e à mão, antes de juntar:
//   node .claude/hooks/juntar.mjs dono/repositorio 170
import { execFileSync } from "node:child_process";
import { chamadoDireto } from "./lib.mjs";

/** Mudou algo aqui: quem junta é o dono. */
const SO_O_DONO = [
  [/^supabase\//, "banco"],
  [/^\.github\//, "workflows"],
  [/^(\.claude\/|CLAUDE\.md$|AGENTS\.md$)/, "travas e regras do agente"],
  [/^(scripts\/|vercel\.json$)/, "roteiros de produção e de verificação"],
  [/^src\/(lib\/auth|app\/auth|app\/login)\//, "login"],
  [/^\.npmrc$/, "regras de instalação de pacotes"],
];
/** Checagens que a regra da main exige: sem elas no commit, não dá para dizer que está verde. */
const EXIGIDAS = ["gate", "aprovacao"];
const VERDE = new Set(["success", "skipped", "neutral"]);

/**
 * pr: resposta do GitHub (state, draft, base, head); arquivos: nomes mudados (o antigo e o
 * novo, se renomeado); checagens: name, status e conclusion do último commit.
 * Devolve o motivo para não juntar, ou null.
 */
export function motivoParaNaoJuntar({ pr, sha, arquivos, checagens }) {
  if (pr.state !== "open" || pr.draft) return "o pull request não está aberto e pronto.";
  if (pr.base?.ref !== "main") return "o destino do pull request não é a main.";
  if (sha !== pr.head?.sha) return "o commit informado em sha não é o último do pull request.";
  // Lista vazia ou cortada: não dá para saber o que mudou.
  if (!arquivos.length || arquivos.length < pr.changed_files)
    return "a lista de arquivos do pull request não veio inteira.";
  for (const [regra, assunto] of SO_O_DONO)
    if (arquivos.some((a) => regra.test(a))) return `ele muda ${assunto}: quem junta é o dono.`;
  const faltam = EXIGIDAS.filter((n) => !checagens.some((c) => c.name === n));
  if (faltam.length) return `falta a checagem ${faltam.join(" e ")}.`;
  // As exigidas têm de ter rodado: pulada não prova nada.
  const puladas = checagens.filter((c) => EXIGIDAS.includes(c.name) && VERDE.has(c.conclusion));
  if (puladas.some((c) => c.conclusion !== "success"))
    return `${puladas.map((c) => c.name).join(" ou ")} não rodou.`;
  const ruins = checagens.filter((c) => c.status !== "completed" || !VERDE.has(c.conclusion));
  if (ruins.length) return `a CI não está toda verde (${ruins.map((c) => c.name).join(", ")}).`;
  return null;
}

/** Consulta o GitHub e decide. Na dúvida (rede, resposta estranha), não junta. */
export function conferirNoGitHub(repo, numero, sha) {
  try {
    const ler = (caminho) =>
      JSON.parse(execFileSync("gh", ["api", caminho], { encoding: "utf8", timeout: 20_000 }));
    const base = `repos/${repo}`;
    const pr = ler(`${base}/pulls/${numero}`);
    const arquivos = [];
    for (let pagina = 1, lidos = 100; lidos === 100 && pagina <= 30; pagina++) {
      const parte = ler(`${base}/pulls/${numero}/files?per_page=100&page=${pagina}`);
      lidos = parte.length;
      arquivos.push(...parte.flatMap((a) => [a.filename, a.previous_filename].filter(Boolean)));
    }
    const { check_runs, total_count } = ler(
      `${base}/commits/${pr.head.sha}/check-runs?per_page=100`,
    );
    if (total_count > check_runs.length) return "há checagens demais para conferir de uma vez.";
    // Quem avisa por "status", e não por checagem (a publicação da Vercel), conta igual.
    const { statuses } = ler(`${base}/commits/${pr.head.sha}/status?per_page=100`);
    const avisos = statuses.map((s) => ({
      name: s.context,
      status: "completed",
      conclusion: s.state,
    }));
    return motivoParaNaoJuntar({
      pr,
      sha: sha ?? pr.head.sha,
      arquivos,
      checagens: [...check_runs, ...avisos],
    });
  } catch {
    return "não deu para conferir o pull request no GitHub.";
  }
}

if (chamadoDireto(import.meta.url)) {
  const [repo, numero] = process.argv.slice(2);
  const motivo = /^\d+$/.test(numero ?? "")
    ? conferirNoGitHub(repo, numero)
    : "informe o repositório e o número do pull request.";
  console.log(motivo ? `Não junte: ${motivo}` : "Pode juntar: tudo verde.");
  process.exit(motivo ? 1 : 0);
}
