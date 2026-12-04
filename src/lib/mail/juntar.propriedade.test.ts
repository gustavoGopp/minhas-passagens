// Teste de propriedade da regra que junta e-mails da mesma passagem (issue 114), com
// sorteio de semente fixa: 4.000 conjuntos de 2 a 4 e-mails fictícios, cada um em todas as
// ordens de chegada. Nasceu das revisões em sessão limpa do PR 148, que acharam passagens
// diferentes juntadas por um e-mail "ponte". O que nunca pode acontecer:
// - o resultado (inclusive trechos, horários e avisos) mudar com a ordem dos e-mails;
// - um e-mail sumir sem estar numa passagem;
// - uma passagem juntar dois códigos de companhia, valores de códigos diferentes, ou
//   e-mails de códigos diferentes com nomes de passageiro ou companhias diferentes;
// - uma passagem cancelada sem nenhum e-mail de cancelamento;
// - dois trechos da mesma rota vindos de e-mails que só têm um trecho naquela rota;
// - um código cujo e-mail mais novo cancela todos os trechos aparecer numa linha ativa e
//   marcada para importar.
// - códigos diferentes juntados que não sejam um pedido (agência) e um código de companhia;
// - linha sem valor, ativa, com o mesmo voo de outra linha ativa compatível, ficar marcada;
// - havendo um cancelamento (total ou de um trecho), uma linha ativa parecida ficar
//   marcada: mesmo voo, ou mesma rota e dia quando é pedido × companhia ou quando o
//   cancelamento não tem código. Ficam de fora, de propósito: dois códigos de companhia
//   diferentes, e a compra (com valor ou código) feita depois do cancelamento.
// - uma linha ativa e marcada conter um cancelamento (com ou sem código) que cita todos os
//   trechos dela, sem um e-mail mais novo que ele com valor ou com código (7ª revisão).
//   Quem alcança esse caso é o sorteio estreito (um em cada quatro conjuntos: só e-mails
//   sem código, sem nome, quase sempre do mesmo voo).
// Não cobre: passagens já cadastradas, nem se o cancelamento sem código escolheu a
// passagem "certa" quando só uma serve.
import { expect, it } from "vitest";
import { emptyDraft } from "@/lib/trips/draft";
import { decideCandidates, type Candidate } from "./dedupe";

let semente = 12345;
const r = () => (semente = (semente * 1103515245 + 12345) % 2147483648) / 2147483648;
const um = <T>(xs: T[]): T => xs[Math.floor(r() * xs.length)];
const TRECHOS = [
  ["SDU", "CGH", "2026-12-14T07:00"],
  ["SDU", "CGH", "2026-12-14T18:30"],
  ["CGH", "SDU", "2026-12-17T19:00"],
  ["SDU", "CGH", "2026-12-15T09:00"],
];
function gerar(n: number): Candidate[] {
  return Array.from({ length: n }, (_, i) => {
    const legs = [...new Set([um(TRECHOS), ...(r() < 0.4 ? [um(TRECHOS)] : [])])];
    const agencia = r() < 0.2;
    return {
      id: `e${i}`,
      receivedAt: `2026-11-0${1 + Math.floor(r() * 5)}T1${Math.floor(r() * 3)}:00:00Z`,
      draft: (() => {
        const locator = agencia
          ? um(["PED998877", "PED111222"])
          : um(["", "", "", "AAA111", "BBB222", "AAA111", "LLL999"]);
        return {
          ...emptyDraft(),
          source: "email" as const,
          airline: locator === "LLL999" ? "LA" : locator === "" ? um(["G3", "G3", "LA"]) : "G3",
          locator,
          channel: agencia ? ("agency" as const) : ("airline" as const),
          amount: r() < 0.45 ? um(["400,00", "350,00"]) : "",
          status: r() < 0.2 ? ("cancelled" as const) : ("active" as const),
          legs: legs.map(([origin, destination, departure_local]) => ({
            airline: "G3",
            flight_number: "",
            origin,
            destination,
            departure_local,
            arrival_local: "",
            passenger: um(["", "", "ANA", "BRUNO"]),
          })),
        };
      })(),
    };
  });
}
/**
 * Sorteio estreito: só e-mails sem código, sem nome, da mesma companhia, quase sempre do
 * mesmo voo. É o que alcança o caso da 7ª revisão do PR 148 (compra sem código +
 * cancelamento sem código + e-mail sem código mais novo).
 */
function gerarEstreito(n: number): Candidate[] {
  return Array.from({ length: n }, (_, i) => {
    const [origin, destination, departure_local] = r() < 0.85 ? TRECHOS[0] : TRECHOS[1];
    return {
      id: `e${i}`,
      receivedAt: `2026-11-0${1 + Math.floor(r() * 5)}T1${Math.floor(r() * 3)}:00:00Z`,
      draft: {
        ...emptyDraft(),
        source: "email" as const,
        airline: "G3",
        locator: "",
        amount: r() < 0.35 ? um(["400,00", "350,00"]) : "",
        status: r() < 0.3 ? ("cancelled" as const) : ("active" as const),
        legs: [
          {
            airline: "G3",
            flight_number: "",
            origin,
            destination,
            departure_local,
            arrival_local: "",
            passenger: "",
          },
        ],
      },
    };
  });
}
const cia6 = (c: Candidate) =>
  c.draft.channel !== "agency" && /^[A-Z0-9]{6}$/.test(c.draft.locator);
function permutacoes<T>(xs: T[]): T[][] {
  return xs.length < 2
    ? [xs]
    : xs.flatMap((x, i) =>
        permutacoes([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p]),
      );
}
it("juntar e-mails: nenhuma das garantias quebra em 4.000 conjuntos sorteados", () => {
  // Até 2 exemplos por tipo de falha (um tipo não esconde os outros).
  const ruins: string[] = [];
  const porTipo = new Map<string, number>();
  for (let k = 0; k < 4000; k++) {
    // Um em cada quatro conjuntos vem do sorteio estreito.
    const tamanho = 2 + Math.floor(r() * 3);
    const emails = k % 4 === 3 ? gerarEstreito(tamanho) : gerar(tamanho);
    const ver = (lista: Candidate[]) => {
      const d = decideCandidates({ candidates: lista, bookings: [], flights: [] });
      return JSON.stringify(
        d
          .map((x) => [
            x.id,
            x.kind,
            x.coveredBy,
            x.junta?.de.slice().sort(),
            x.junta?.draft.status,
            x.junta?.draft.amount,
            x.junta?.draft.locator,
            x.junta?.draft.legs.map((l) => `${l.origin}${l.destination}${l.departure_local}`),
            x.junta?.aviso ?? null,
            x.aviso ?? null,
            x.desmarcada ?? false,
          ])
          .sort(),
      );
    };
    const base = ver(emails);
    const d = decideCandidates({ candidates: emails, bookings: [], flights: [] });
    const por = new Map(emails.map((e) => [e.id, e]));
    const problema = (m: string) => {
      porTipo.set(m, (porTipo.get(m) ?? 0) + 1);
      if ((porTipo.get(m) ?? 0) > 2) return;
      ruins.push(
        `${m}: ${JSON.stringify(emails.map((e) => [e.id, e.receivedAt.slice(8, 13), e.draft.locator, e.draft.channel[1], e.draft.amount, e.draft.status[0], e.draft.airline, e.draft.legs.map((l) => l.departure_local.slice(8) + l.origin[0] + l.passenger[0])]))} => ${base}`,
      );
    };
    if (permutacoes(emails).some((p) => ver(p) !== base)) problema("ORDEM");
    for (const x of d) {
      if (
        x.kind === "duplicate" &&
        (!x.coveredBy || !d.find((y) => y.id === x.coveredBy && y.junta?.de.includes(x.id)))
      )
        problema("SUMIU");
      if (!x.junta) continue;
      const m = x.junta.de.map((id) => por.get(id)!);
      if (new Set(m.filter(cia6).map((c) => c.draft.locator)).size > 1)
        problema("DOIS CODIGOS DE CIA");
      const pagos = m.filter((c) => c.draft.amount);
      if (new Set(pagos.map((c) => c.draft.locator)).size > 1)
        problema("DOIS VALORES DE CODIGOS DIFERENTES");
      const nomes = m.map((c) => new Set(c.draft.legs.map((l) => l.passenger).filter(Boolean)));
      // Só entre e-mails que não têm o mesmo código (o mesmo código sempre junta).
      const outroCodigo = (i: number, j: number) =>
        i < j && !(m[i].draft.locator && m[i].draft.locator === m[j].draft.locator);
      if (
        nomes.some((a, i) =>
          nomes.some(
            (b, j) => outroCodigo(i, j) && a.size && b.size && ![...a].some((n) => b.has(n)),
          ),
        )
      )
        problema("NOMES DIFERENTES");
      const comCodigo = m.filter((c) => c.draft.locator);
      if (
        m.some((a) => !comCodigo.some((b) => b.draft.airline === a.draft.airline)) &&
        comCodigo.length
      )
        problema("CIAS DIFERENTES");
      const rotas = (legs: { origin: string; destination: string }[]) =>
        legs.map((l) => `${l.origin}-${l.destination}`);
      const repetida = rotas(x.junta.draft.legs).find((r0, i, todas) => todas.indexOf(r0) !== i);
      if (
        repetida &&
        m.every((c) => rotas(c.draft.legs).filter((r0) => r0 === repetida).length < 2)
      )
        problema("TRECHO REPETIDO");
      if (!m.some((c) => c.draft.status === "cancelled") && x.junta.draft.status === "cancelled")
        problema("CANCELOU SEM CANCELAMENTO");
    }
    // Garantias do plano B, olhando as linhas que sobram para importar.
    const linhas = d
      .filter((x) => x.kind === "new")
      .map((x) => {
        const m = (x.junta?.de ?? [x.id]).map((id) => por.get(id)!);
        return {
          x,
          m,
          ativa: (x.junta?.draft ?? m[0].draft).status !== "cancelled",
          pago: m.some((c) => c.draft.amount),
          voos: new Set(
            m.flatMap((c) =>
              c.draft.legs.map((l) => `${l.origin}${l.destination}${l.departure_local}`),
            ),
          ),
          nomes: new Set(m.flatMap((c) => c.draft.legs.map((l) => l.passenger).filter(Boolean))),
          cias: new Set(m.map((c) => c.draft.airline)),
        };
      });
    const cruza = (a: Set<string>, b: Set<string>) => [...a].some((v) => b.has(v));
    for (const u of linhas) {
      const codigos = [...new Set(u.m.filter((c) => c.draft.locator).map((c) => c.draft.locator))];
      const deCia = codigos.filter((c) => u.m.some((e) => e.draft.locator === c && cia6(e)));
      if (codigos.length > 2 || (codigos.length === 2 && deCia.length !== 1))
        problema("JUNTOU CODIGOS QUE NAO SAO PEDIDO E COMPANHIA");
      for (const v of linhas) {
        const compativel =
          u !== v &&
          cruza(u.voos, v.voos) &&
          cruza(u.cias, v.cias) &&
          !(u.nomes.size && v.nomes.size && !cruza(u.nomes, v.nomes));
        if (!compativel || !u.ativa || u.x.desmarcada) continue;
        if (v.ativa && !u.pago) problema("SEM VALOR, PARECIDA E MARCADA");
      }
      // Cancelamento DENTRO da linha, citando todos os trechos dela: a linha só pode estar
      // ativa e marcada se depois dele veio um e-mail com valor ou com código.
      if (u.ativa && !u.x.desmarcada) {
        const dia = (l: { origin: string; destination: string; departure_local: string }) =>
          `${l.origin}${l.destination}${l.departure_local.slice(0, 10)}`;
        const daLinha = (u.x.junta?.draft ?? u.m[0].draft).legs.map(dia);
        for (const c of u.m.filter((e) => e.draft.status === "cancelled")) {
          const citados = new Set(c.draft.legs.map(dia));
          const depoisDele = u.m.filter(
            (e) => (e.receivedAt.localeCompare(c.receivedAt) || e.id.localeCompare(c.id)) > 0,
          );
          if (
            daLinha.every((t) => citados.has(t)) &&
            !depoisDele.some((e) => e.draft.amount || e.draft.locator)
          )
            problema("CANCELADA VOLTOU A ATIVA SEM COMPRA NEM CODIGO NOVO");
        }
      }
      // Cancelamentos: olha os trechos que os e-mails de cancelamento citam.
      for (const v of linhas) {
        const cancelamentos = v.m
          .filter((c) => c.draft.status === "cancelled")
          .sort((a, b) => a.receivedAt.localeCompare(b.receivedAt) || a.id.localeCompare(b.id));
        const ultimoCancelamento = cancelamentos[cancelamentos.length - 1];
        if (u === v || !ultimoCancelamento || !u.ativa || u.x.desmarcada) continue;
        const tipo = (l: (typeof linhas)[number]) =>
          new Set(l.m.filter((c) => c.draft.locator).map((c) => (cia6(c) ? "cia" : "pedido")));
        const [tu, tv] = [tipo(u), tipo(v)];
        if (tu.has("cia") && tv.has("cia")) continue;
        const maisVelha = u.m.some(
          (c) =>
            (c.receivedAt.localeCompare(ultimoCancelamento.receivedAt) ||
              c.id.localeCompare(ultimoCancelamento.id)) < 0,
        );
        if ((u.pago || tu.size > 0) && !maisVelha) continue;
        if (!cruza(u.cias, v.cias) || (u.nomes.size && v.nomes.size && !cruza(u.nomes, v.nomes)))
          continue;
        const citados = (comHora: boolean) =>
          new Set(
            cancelamentos.flatMap((c) =>
              c.draft.legs.map(
                (l) =>
                  `${l.origin}${l.destination}${l.departure_local.slice(0, comHora ? 16 : 10)}`,
              ),
            ),
          );
        const daLinha = (comHora: boolean) =>
          new Set(
            u.m.flatMap((c) =>
              c.draft.legs.map(
                (l) =>
                  `${l.origin}${l.destination}${l.departure_local.slice(0, comHora ? 16 : 10)}`,
              ),
            ),
          );
        const pedidoECia = tu.size === 1 && tv.size === 1 && !cruza(tu, tv);
        const parece =
          cruza(daLinha(true), citados(true)) ||
          ((pedidoECia || tv.size === 0) && cruza(daLinha(false), citados(false)));
        if (parece) problema("HA CANCELAMENTO PARECIDO E A LINHA ESTA MARCADA");
      }
    }
    // Código cujo e-mail mais novo cancela todos os trechos que os e-mails dele citam.
    for (const codigo of new Set(emails.map((e) => e.draft.locator).filter(Boolean))) {
      const doCodigo = emails
        .filter((e) => e.draft.locator === codigo)
        .sort((a, b) => a.receivedAt.localeCompare(b.receivedAt) || a.id.localeCompare(b.id));
      const ultimo = doCodigo[doCodigo.length - 1];
      const chave = (l: { origin: string; destination: string; departure_local: string }) =>
        `${l.origin}-${l.destination}-${l.departure_local.slice(0, 10)}`;
      const citados = new Set(ultimo.draft.legs.map(chave));
      const cancelaTudo =
        ultimo.draft.status === "cancelled" &&
        doCodigo.every((e) => e.draft.legs.every((l) => citados.has(chave(l))));
      if (!cancelaTudo) continue;
      // A linha que representa a passagem onde o cancelamento está (não a "duplicada").
      const linha =
        d.find((x) => x.junta?.de.includes(ultimo.id)) ?? d.find((x) => x.id === ultimo.id);
      const situacao = (linha?.junta?.draft ?? ultimo.draft).status;
      const soDoCodigo = (linha?.junta?.de ?? [ultimo.id]).every(
        (id) => por.get(id)!.draft.locator === codigo,
      );
      if (
        linha?.kind === "new" &&
        !linha.desmarcada &&
        (soDoCodigo ? situacao !== "cancelled" : true)
      )
        problema("CANCELADA ATIVA E MARCADA");
    }
  }
  expect(ruins).toEqual([]);
}, 120_000);
