/**
 * Dos códigos que a IA escolheu aos cartões da resposta. Datas, preços e "comprada" saem
 * daqui, dos dados do app, nunca do texto da IA. Lógica pura.
 */
import { airportTimeZone } from "@/lib/airports";
import { nomeDoFeriado } from "@/lib/holidays/nome";
import { addDays } from "@/lib/holidays/dates";
import { diaEHora } from "@/lib/prices/detalhe";
import { reaisCurtos } from "@/lib/prices/lista";
import { describeRule } from "@/lib/prices/rule";
import { enderecoDoTrecho } from "@/lib/semanas/trecho";
import type { Perna, Semana } from "@/lib/semanas/semanas";
import { datasOu, ddmm, quandoFoiVisto, semConfirmar } from "@/lib/semanas/textos";
import { checkinState } from "@/lib/trips/checkin";
import { DEFAULT_TZ, type FlightRow } from "@/lib/trips/draft";
import { valorDa } from "@/lib/trips/reports";
import { formatBRL } from "@/lib/trips/summary";
import { formatInZone } from "@/lib/trips/time";
import { campo, nota, rota, viagem, type Bloco } from "./blocos";
import { doCodigo, partidaLocal, sentidoDe, SITUACAO, type Contexto } from "./contexto";
import { falaDePreco, falaEmChegar } from "./datas-da-frase";
import type { ContaDeGastos } from "./gastos";
import type { PedidoDeGastos } from "./schema";

/** Quantas peças cabem na resposta. */
const MAX_PECAS = 14;

export interface Mostrado {
  blocos: Bloco[];
  /** Dias (YYYY-MM-DD) que os cartões provam, com o começo e o fim das semanas mostradas. */
  dias: string[];
  compradas: number;
  faltam: number;
  /** Ida ou volta de cada comprada à mostra; null fora da rotina. */
  sentidos: ("ida" | "volta" | null)[];
  /** Os totais de gasto à mostra. */
  gastos: PedidoDeGastos[];
  /** Contagens do app que o texto pode dizer: avisos e compras somadas. */
  contagens: number[];
  monitores: number;
  /** Começo e fim das semanas das viagens mostradas: "semana que vem (27/12 a 02/01)". */
  periodos: string[];
  /** Tudo o que o app calculou nas somas mostradas, em texto. */
  somas: string;
  /** Passagens mostradas, para o atalho "Abrir passagem". */
  passagens: string[];
  /** Códigos que não existem. */
  desconhecidos: string[];
}

export function mostrar(
  codigos: string[],
  c: Contexto,
  contas: ContaDeGastos[],
  frase: string,
): Mostrado {
  const m: Mostrado = {
    blocos: [],
    dias: [],
    compradas: 0,
    faltam: 0,
    sentidos: [],
    gastos: [],
    contagens: [c.avisos.length],
    monitores: 0,
    periodos: [],
    somas: "",
    passagens: [],
    desconhecidos: [],
  };
  const feitos = new Set<string>();
  /** Uma vez cada peça: a mesma viagem pode vir por dois códigos. */
  const pecas: Bloco[] = [];
  const por = (chave: string, ...blocos: Bloco[]) => {
    if (feitos.has(chave)) return;
    feitos.add(chave);
    pecas.push(...blocos);
  };

  const trecho = (f: FlightRow) => {
    if (feitos.has(f.id)) return;
    const passagem = c.passagens.get(f.booking_id);
    if ((passagem?.status ?? "active") === "active") {
      m.compradas += 1;
      m.sentidos.push(sentidoDe(f, c));
    }
    const dia = partidaLocal(f).slice(0, 10);
    m.dias.push(dia);
    const s = c.semanas?.find((x) => x.inicio <= dia && dia <= x.fim);
    if (s) m.periodos.push(s.inicio, s.fim);
    m.passagens.push(f.booking_id);
    por(f.id, viagemDaResposta(f, c, frase));
  };
  const perna = (s: Semana, qual: "ida" | "volta") => {
    const p: Perna | null = s[qual];
    const nome = qual === "ida" ? "Ida" : "Volta";
    m.dias.push(s.inicio, s.fim);
    if (p?.tipo === "comprada") return trecho(p.voo);
    if (p?.tipo !== "falta")
      return por(
        `${s.inicio}.${qual}`,
        campo(
          `${nome}, semana de ${ddmm(s.inicio)} a ${ddmm(s.fim)}`,
          p ? SITUACAO[p.tipo] : "fora da rotina",
        ),
      );
    m.faltam += 1;
    m.dias.push(...p.datas);
    const sentido = c.rotina?.[qual];
    por(`${s.inicio}.${qual}`, {
      tipo: "falta",
      nome,
      datas: datasOu(p.datas),
      rota: sentido ? rota(sentido) : "",
      ...(p.preco
        ? {
            preco: {
              valor: reaisCurtos(p.preco.cents),
              quando: [
                diaEHora(p.preco.date, p.preco.time),
                quandoFoiVisto(p.preco.vistoEm, c.now, c.timeZone) ?? "visto hoje",
                semConfirmar(p.preco),
              ]
                .filter(Boolean)
                .join(", "),
            },
          }
        : {}),
      href: p.preco?.comprar ?? enderecoDoTrecho(qual, p.trecho.dia),
    });
  };

  for (const codigo of codigos.map((x) => x.trim().toLowerCase())) {
    const conta = contas.find((x) => x.blocos.has(codigo));
    const [base, qual] = codigo.split(".");
    const f = doCodigo("v", codigo, c.viagens) ?? doCodigo("h", codigo, c.historico);
    const s = doCodigo("s", base, c.semanas ?? []);
    const feriado = doCodigo("f", codigo, c.feriados);
    const monitor = doCodigo("m", codigo, c.monitores);
    const aviso = doCodigo("a", codigo, c.avisos);
    if (conta) {
      m.contagens.push(conta.compras);
      m.somas += JSON.stringify(conta.paraAIA);
    }
    if (conta?.codigo === codigo) m.gastos.push(conta.pedido);
    if (conta && codigo === `${conta.codigo}.cara`) m.dias.push(...conta.diasDaCara);
    if (monitor) m.monitores += 1;
    if (conta) por(codigo, ...(conta.blocos.get(codigo) ?? []));
    else if (f) trecho(f);
    else if (s && (qual === undefined || qual === "ida" || qual === "volta")) {
      if (qual !== "volta") perna(s, "ida");
      if (qual !== "ida") perna(s, "volta");
    } else if (feriado) {
      const { date, endDate } = feriado;
      for (let d = date; d <= endDate; d = addDays(d, 1)) m.dias.push(d);
      por(
        codigo,
        campo(
          nomeDoFeriado(feriado),
          date === endDate ? diaEHora(date) : `${diaEHora(date)} a ${diaEHora(endDate)}`,
        ),
      );
    } else if (monitor)
      por(
        codigo,
        campo(`${rota(monitor)}, ${describeRule(monitor.rule)}`, reaisCurtos(monitor.target_cents)),
      );
    else if (aviso) por(codigo, nota(`${aviso.title}. ${aviso.detail}`));
    else m.desconhecidos.push(codigo);
  }
  m.blocos = pecas.slice(0, MAX_PECAS);
  if (pecas.length > MAX_PECAS) m.blocos.push(nota(`E mais ${pecas.length - MAX_PECAS}.`));
  return m;
}

function viagemDaResposta(f: FlightRow, c: Contexto, frase: string): Bloco {
  const passagem = c.passagens.get(f.booking_id);
  const pago = passagem && valorDa(passagem);
  const estado = checkinState(f, c.now).state;
  const futura = c.viagens.includes(f);
  const notas = [
    passagem?.status === "cancelled" ? "Cancelada" : "",
    passagem?.status === "rebooked" ? "Remarcada" : "",
    f.sem_uso ? "Você não vai usar" : "",
    falaEmChegar(frase)
      ? f.arrives_at
        ? `Chega ${formatInZone(f.arrives_at, airportTimeZone(f.destination) ?? DEFAULT_TZ, c.now)}`
        : "Essa é a hora de saída; a de chegada não está cadastrada"
      : "",
    falaDePreco(frase) && passagem
      ? pago != null && passagem.currency === "BRL"
        ? `A passagem custou ${formatBRL(pago)}`
        : "Sem valor em reais cadastrado"
      : "",
  ].filter(Boolean);
  return viagem(f, c.now, {
    codigo: passagem?.locator || undefined,
    checkin:
      !futura || f.sem_uso
        ? undefined
        : estado === "open"
          ? "aberto"
          : estado === "done"
            ? "feito"
            : undefined,
    nota: notas.length ? `${notas.join(". ")}.` : undefined,
  });
}
