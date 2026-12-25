import "server-only";
import { registrarFalha } from "@/lib/falhas";
import { diffDays } from "@/lib/holidays/dates";
import { reaisCurtos } from "@/lib/prices/lista";
import { listMonitors, mudarAlvo, saveMonitor, setMonitorActive } from "@/lib/prices/repo";
import { monitorInputSchema } from "@/lib/prices/schema";
import { apagarMarcas, gravarMarcas, lerMarcas } from "@/lib/semanas/sem-viagem-repo";
import { ddmm } from "@/lib/semanas/textos";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { rowsFromDraft } from "@/lib/trips/draft";
import { createTrip, setCheckin, setSemUso, setTripStatus } from "@/lib/trips/repo";
import { carregarContexto } from "./carregar";
import {
  conferirItem,
  conferirVolta,
  diasLivres,
  passagemIgual,
  type Lido,
  type Situacao,
} from "./conferir-item";
import type { Acao, ItemDoPlano, Linha, PlanoDoBotao, Volta } from "./plano-tipos";
import { jaVigiado, modeloDe } from "./vigiar";

type Monitorar = Extract<Acao, { tipo: "monitorar" }>;
/** Quantos dias cabem num monitor de datas (lib/prices/schema.ts). */
const DIAS_POR_MONITOR = 20;

async function ler(userId: string): Promise<Lido> {
  const [c, marcas] = await Promise.all([
    carregarContexto(userId, new Date().toISOString()),
    createSupabaseServerClient().then((client) => lerMarcas(client, userId)),
  ]);
  return { c, marcas };
}

/** O que se sabe de um item enquanto ele é feito. */
interface Andamento {
  item: ItemDoPlano;
  situacao: Situacao;
  volta?: Volta;
}

async function gravar(userId: string, faz: Exclude<Acao, Monitorar>, s: Situacao) {
  const { trechos = [], soltar = [] } = s.como === "fazer" ? s : {};
  switch (faz.tipo) {
    case "nao_viajo":
    case "volto": {
      const client = await createSupabaseServerClient();
      await apagarMarcas(client, userId, soltar);
      if (trechos.length) await gravarMarcas(client, userId, trechos);
      return;
    }
    case "uso":
      await setSemUso(userId, faz.flightId, faz.valor);
      return;
    case "alvo":
      await mudarAlvo(userId, [faz.id], faz.cents);
      return;
    case "checkin":
      return setCheckin(userId, faz.flightId, true);
    case "cancelamento":
      return setTripStatus(userId, faz.bookingId, "cancelled");
    case "compra":
      // Aqui só se cria: editar uma passagem é na tela dela.
      await createTrip(userId, rowsFromDraft({ ...faz.rascunho, id: undefined }));
  }
}

/** "Ida: 10/01, 24/01 e 31/01"; com muitas datas, quantas são. */
function nomeDoMonitor(qual: "ida" | "volta", dias: string[]): string {
  const [primeiro, ...resto] = [...new Set(dias)].sort().map(ddmm);
  const datas =
    resto.length > 3
      ? `${resto.length + 1} datas desde ${primeiro}`
      : [[primeiro, ...resto.slice(0, -1)].join(", "), ...resto.slice(-1)].join(" e ");
  return `${qual === "ida" ? "Ida" : "Volta"}: ${datas}`;
}

/**
 * Os dias de um sentido vão num monitor só, com o alvo, a margem e os filtros do de toda
 * semana. A fonte é sempre a grátis: um plano nunca gasta mais buscas do Google.
 */
async function criarMonitor(userId: string, itens: Andamento[], { c }: Lido) {
  const pedidos = itens.map((a) => ({ a, faz: a.item.faz as Monitorar }));
  const { qual } = pedidos[0].faz;
  const id = modeloDe(qual, c)?.id;
  const modelo = (await listMonitors(userId)).find((m) => m.id === id);
  if (!modelo) throw new Error("Monitor de toda semana não encontrado");
  const dias = pedidos.flatMap(({ faz }) => diasLivres(faz, c));
  const ultimo = dias
    .map((d) => d.dia)
    .sort()
    .at(-1)!;
  const input = monitorInputSchema.parse({
    name: nomeDoMonitor(
      qual,
      dias.map((d) => d.dia),
    ),
    kind: "dates",
    origin: modelo.origin,
    destination: modelo.destination,
    rule: {
      kind: "dates",
      ranges: dias.map((d) => ({ start: d.dia, end: d.dia, from: d.from, to: d.to })),
    },
    horizon_weeks: Math.min(52, Math.max(1, Math.ceil(diffDays(c.hoje, ultimo) / 7))),
    // O alvo é o do cartão: o de toda semana pode ter mudado neste mesmo plano.
    target_cents: pedidos[0].faz.cents,
    margin_cents: modelo.margin_cents,
    margin_pct: modelo.margin_pct,
    airlines: modelo.airlines,
    allow_connections: modelo.allow_connections,
    max_duration_min: modelo.max_duration_min,
    frequency: modelo.frequency,
    provider: "travelpayouts",
    active: true,
  });
  const novo = await saveMonitor(userId, input, c.timeZone);
  for (const { a } of pedidos) a.volta = { tipo: "desligar", id: novo };
}

/** Itens de um sentido, em grupos que cabem num monitor. */
function emGrupos(itens: Andamento[]): Andamento[][] {
  const grupos: Andamento[][] = [];
  for (const qual of ["ida", "volta"]) {
    let dias = Infinity;
    for (const a of itens) {
      if (a.item.faz.tipo !== "monitorar" || a.item.faz.qual !== qual) continue;
      dias += a.item.faz.dias.length;
      if (dias > DIAS_POR_MONITOR) {
        grupos.push([]);
        dias = a.item.faz.dias.length;
      }
      grupos.at(-1)!.push(a);
    }
  }
  return grupos;
}

const tentar = async (o_que: () => Promise<unknown>) => {
  try {
    await o_que();
  } catch (e) {
    // Quem diz se gravou é a leitura de volta; aqui a falha só fica registrada.
    await registrarFalha("tela:plano", e);
  }
};
const lerDeVolta = (userId: string): Promise<Lido | null> =>
  ler(userId).catch(async (e) => {
    await registrarFalha("tela:plano", e);
    return null;
  });

function linhaDe({ item, situacao }: Andamento, depois: Lido | null): Linha {
  const linha = (estado: Linha["estado"], detalhe = item.detalhe): Linha => ({
    titulo: item.titulo,
    detalhe,
    ...(estado === "feito" && item.valor ? { valor: item.valor } : {}),
    estado,
  });
  if (situacao.como === "pular") return linha("fora", situacao.por);
  if (situacao.como === "ja") return linha("feito", item.volta ? item.detalhe : "Já estava assim");
  if (!depois) return linha("incerto", "Não consegui ler de volta se gravou.");
  if (conferirItem(item.faz, depois).como === "ja") return linha("feito");
  const { faz } = item;
  const m = faz.tipo === "alvo" && depois.c.monitores.find((x) => x.id === faz.id);
  return linha(
    "falhou",
    m ? `Não gravou. Continua em ${reaisCurtos(m.target_cents)}.` : "Não gravou.",
  );
}

export interface FeitoDoPlano {
  /** `salva`: a passagem criada, que não sai com o Desfazer. */
  linhas: PlanoDoBotao["feitos"];
  /** Os que falharam ou ficaram sem confirmação, prontos para tentar de novo. */
  faltam: ItemDoPlano[];
}

/** Faz os itens escolhidos, um a um; um que falha não segura os outros. */
export async function fazerPlano(
  userId: string,
  plano: PlanoDoBotao,
  escolhidos: ItemDoPlano[],
  semEscolha: string[],
): Promise<FeitoDoPlano> {
  let antes = await ler(userId);
  const conferir = (item: ItemDoPlano): Andamento => {
    const situacao = conferirItem(item.faz, antes);
    return {
      item,
      situacao,
      volta: situacao.como === "fazer" ? (situacao.volta ?? item.volta) : item.volta,
    };
  };
  const gravarTodos = async (lista: Andamento[]) => {
    for (const { item, situacao } of lista) {
      const { faz } = item;
      if (situacao.como === "fazer" && faz.tipo !== "monitorar")
        await tentar(() => gravar(userId, faz, situacao));
    }
  };
  // O cancelamento vem primeiro: o trecho cancelado volta a faltar, e aí cabe o "não viajo".
  const eCancelar = (i: ItemDoPlano) => i.faz.tipo === "cancelamento";
  const cancelados = escolhidos.filter(eCancelar).map(conferir);
  await gravarTodos(cancelados);
  const resto = escolhidos.filter((i) => !eCancelar(i));
  if (resto.length && cancelados.some((a) => a.situacao.como === "fazer"))
    antes = (await lerDeVolta(userId)) ?? antes;
  const andamentos = [...cancelados, ...resto.map(conferir)];
  await gravarTodos(andamentos.slice(cancelados.length));
  const aFazer = andamentos.filter((a) => a.situacao.como === "fazer");
  for (const grupo of emGrupos(aFazer)) await tentar(() => criarMonitor(userId, grupo, antes));

  const depois = aFazer.length ? await lerDeVolta(userId) : antes;
  const lidas = andamentos.map((a) => ({ a, linha: linhaDe(a, depois) }));
  // O monitor nasceu, mas a resposta se perdeu: o Desfazer ainda precisa saber qual é.
  for (const { a, linha } of lidas) {
    const { faz } = a.item;
    if (faz.tipo !== "monitorar" || a.volta || linha.estado !== "feito" || !depois) continue;
    const m = jaVigiado(faz.qual, faz.dias[0].dia, depois.c);
    // Numa nova tentativa, o que já vigia o dia nasceu na tentativa anterior.
    if (m && (plano.deNovo || !antes.c.monitores.some((x) => x.id === m.id)))
      a.volta = { tipo: "desligar", id: m.id };
  }
  const ordem: Linha["estado"][] = ["falhou", "incerto", "fora", "feito"];
  const linhas = [
    ...plano.feitos,
    ...semEscolha.map((titulo) => ({
      linha: { titulo, detalhe: "Você não escolheu.", estado: "fora" as const },
    })),
    ...lidas.map(({ a, linha }) => ({
      linha,
      ...(linha.estado === "feito" && a.volta ? { volta: a.volta } : {}),
      ...(linha.estado === "feito" && a.item.faz.tipo === "compra" && depois
        ? { salva: passagemIgual(a.item.faz, depois.c) }
        : {}),
    })),
  ].sort((x, y) => ordem.indexOf(x.linha.estado) - ordem.indexOf(y.linha.estado));
  return {
    linhas,
    faltam: lidas.flatMap(({ a, linha }) =>
      linha.estado === "falhou"
        ? [{ ...a.item, volta: undefined }]
        : linha.estado === "incerto"
          ? [{ ...a.item, volta: a.volta }]
          : [],
    ),
  };
}

async function voltar(userId: string, v: Volta, s: Situacao) {
  const { trechos = [], soltar = [] } = s.como === "fazer" ? s : {};
  switch (v.tipo) {
    case "marcas":
      return apagarMarcas(await createSupabaseServerClient(), userId, soltar);
    case "desmarcadas":
      return gravarMarcas(await createSupabaseServerClient(), userId, trechos);
    case "uso":
      return setSemUso(userId, v.flightId, v.antes);
    case "alvo":
      return mudarAlvo(userId, [v.id], v.antes);
    case "desligar":
      return setMonitorActive(userId, v.id, false);
    case "checkin":
      return setCheckin(userId, v.flightId, false);
    case "cancelamento":
      return setTripStatus(userId, v.bookingId, "active");
  }
}

/** Desfaz o que o plano fez; o que a pessoa mudou depois fica como está (exemplos 13 e 14). */
export async function desfazerPlano(
  userId: string,
  feitos: { titulo: string; volta: Volta }[],
): Promise<Linha[]> {
  const antes = await ler(userId);
  const andamentos = feitos.map((x) => ({ ...x, situacao: conferirVolta(x.volta, antes) }));
  for (const { volta, situacao } of andamentos)
    if (situacao.como === "fazer") await tentar(() => voltar(userId, volta, situacao));
  const depois = await lerDeVolta(userId);
  return andamentos.map(({ titulo, volta, situacao }): Linha => {
    if (situacao.como === "pular") return { titulo, detalhe: situacao.por, estado: "fora" };
    if (situacao.como === "ja") return { titulo, detalhe: "", estado: "feito" };
    if (!depois) return { titulo, detalhe: "Não consegui ler de volta.", estado: "incerto" };
    return conferirVolta(volta, depois).como === "ja"
      ? { titulo, detalhe: "", estado: "feito" }
      : { titulo, detalhe: "Não consegui desfazer. Continua feito.", estado: "falhou" };
  });
}
