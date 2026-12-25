import Anthropic from "@anthropic-ai/sdk";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { z } from "zod";
import { custoDaChamada } from "@/lib/mail/cost";
import { cenario } from "./cenario";
import { corrigir, darNota, type Resposta } from "./corretor";
import { FRASES } from "./frases";
import type { Gravada } from "./ia-ensaiada";
import { resultadoSchema, type Resultado } from "./resultado";

// A prova da conversa com a IA de verdade. Roda só no workflow avaliacao-conversa.yml, depois
// do clique do dono, com a chave da avaliação. Pessoa, viagens e preços são inventados.

vi.mock("server-only", () => ({}));
const { ESFORCO, MODELO_DA_CONVERSA, responder } = await import("../agente");
const { impressaoDaProva } = await import("./impressao");

export const ARQUIVO = "tests/avaliacao-conversa/resultado.json";
const VEZES = 3;
/** Perguntas ao mesmo tempo: a prova acaba em poucos minutos sem bater no limite da API. */
const JUNTAS = 4;
/** O dono aprovou até R$ 10 (US$ 1,75) no teste todo, somando as rodadas. */
const TETO_DA_RODADA_USD = 0.8;
const TETO_DO_TESTE_USD = 1.7;
/** Para bem antes do limite do job, para o gasto e as notas ficarem gravados. */
const TEMPO_MAXIMO_MS = 15 * 60_000;

/** O raciocínio da IA não é preciso para repetir a conversa. */
const respostaDaApi = z.object({
  content: z.array(z.looseObject({ type: z.string() })),
  stop_reason: z.string().nullable(),
});
function semRaciocinio(corpo: unknown): Gravada {
  const { content, stop_reason } = respostaDaApi.parse(corpo);
  return { content: content.filter((b) => b.type !== "thinking"), stop_reason };
}

/** O gasto das rodadas anteriores; só a falta do arquivo vale zero, um arquivo ruim para tudo. */
function gastoAnterior(): number {
  let texto: string;
  try {
    texto = readFileSync(ARQUIVO, "utf8");
  } catch (e) {
    if (e instanceof Error && "code" in e && e.code === "ENOENT") return 0;
    throw e;
  }
  return resultadoSchema.parse(JSON.parse(texto)).gasto_total_usd;
}

it("prova da conversa com a IA de verdade", async () => {
  const chave = process.env.ANTHROPIC_API_KEY_AVALIACAO;
  if (!chave) throw new Error("Falta ANTHROPIC_API_KEY_AVALIACAO (ambiente avaliacao-ia).");
  const jaGasto = gastoAnterior();
  const teto = Math.min(TETO_DA_RODADA_USD, TETO_DO_TESTE_USD - jaGasto);
  if (teto <= 0) throw new Error("O dinheiro aprovado para o teste acabou.");

  const c = cenario();
  // Uma vez de cada frase antes de repetir: se o dinheiro acabar, sobra uma rodada inteira.
  const fila = Array.from({ length: VEZES }, (_, i) =>
    FRASES.map((f) => ({ f, vez: i + 1 })),
  ).flat();
  const respostas: (Resposta & { gravadas: Gravada[] })[] = [];
  const comeco = Date.now();
  let custo = 0;
  let chamadas = 0;
  const tempos: number[] = [];
  const trabalhar = async () => {
    while (custo < teto && Date.now() - comeco < TEMPO_MAXIMO_MS) {
      const item = fila.shift();
      if (!item) return;
      const { f, vez } = item;
      const gravadas: Gravada[] = [];
      const cliente = new Anthropic({
        apiKey: chave,
        maxRetries: 2,
        fetch: async (url, init) => {
          const r = await fetch(url, init);
          if (r.ok) gravadas.push(semRaciocinio(await r.clone().json()));
          return r;
        },
      });
      const inicio = Date.now();
      const falado = { frase: f.frase, conversa: f.conversa ?? [], antes: f.antes };
      const r = await responder(chave, falado, c, cliente);
      tempos.push(Date.now() - inicio);
      chamadas += r.chamadas.length;
      custo += r.chamadas.reduce((s, x) => s + custoDaChamada(x), 0);
      respostas.push({ ...corrigir(f, vez, r), gravadas });
    }
  };
  await Promise.all(Array.from({ length: JUNTAS }, trabalhar));
  respostas.sort((a, b) => a.frase - b.frase || a.vez - b.vez);
  tempos.sort((a, b) => a - b);

  const placar = darNota(FRASES, respostas, VEZES);
  const quatro = (x: number) => Math.round(x * 10_000) / 10_000;
  const resultado: Resultado = {
    impressao: impressaoDaProva(),
    quando: new Date().toISOString(),
    execucao: process.env.EXECUCAO,
    modelo: MODELO_DA_CONVERSA,
    esforco: ESFORCO,
    placar,
    respostas: respostas.length,
    chamadas,
    segundos: {
      metade: quatro((tempos[Math.floor(tempos.length / 2)] ?? 0) / 1000),
      pior: quatro((tempos.at(-1) ?? 0) / 1000),
    },
    custo_usd: quatro(custo),
    gasto_total_usd: quatro(jaGasto + custo),
    detalhe: respostas,
  };
  mkdirSync(join(ARQUIVO, ".."), { recursive: true });
  writeFileSync(ARQUIVO, JSON.stringify(resultado, null, 2) + "\n");

  const erradas = respostas.filter((r) => r.erros.length);
  const linhas = [
    `## Prova da conversa: ${placar.aprovada ? "aprovada" : "reprovada"}`,
    "",
    `Armadilhas ${placar.armadilhas.certas}/${placar.armadilhas.total}; outras ${placar.outras.certas}/${placar.outras.total}; US$ ${resultado.custo_usd}, ${chamadas} chamadas, metade em até ${resultado.segundos.metade} s.`,
    "",
    ...erradas.map((r) => `- ${r.frase}.${r.vez}: ${r.erros.join("; ")} | "${r.texto}"`),
  ].join("\n");
  console.log(linhas);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, linhas + "\n");
  // A nota fica gravada mesmo reprovada; quem barra o merge é prova.test.ts, na CI.
  expect(resultado.impressao).toMatch(/^[0-9a-f]{64}$/);
});
