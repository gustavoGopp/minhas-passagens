/**
 * A tela do dia do voo (tabela de 13 linhas aprovada pelo dono em 24/12/2026): qual voo
 * ocupa o Início agora, e o que ele diz. Lógica pura e sem importar nada em tempo de
 * execução, porque a página sem internet (src/app/offline/route.ts) leva `capaEm` copiada
 * como texto: a mesma regra decide com e sem internet.
 */

export interface Ponta {
  codigo: string;
  /** "Santos Dumont"; aeroporto fora da lista repete o código. */
  nome: string;
}

/** Um voo (ou ônibus) já com os textos prontos e os instantes, em ms, em que a tela muda. */
export interface VooDoDia {
  id: string;
  bookingId: string;
  onibus: boolean;
  /** Meia-noite do dia da saída, no aeroporto; de madrugada, 6 horas antes da saída. */
  comeca: number;
  sai: number;
  /** Chegada prevista; sem ela, a duração que o calendário do celular usa. */
  chega: number;
  /** Uma hora depois da chegada prevista: o Início normal volta. */
  fim: number;
  /** O dia da saída no aeroporto, de meia-noite a meia-noite. */
  diaDe: number;
  diaAte: number;
  /** "segunda 11/01" */
  dia: string;
  hora: string;
  /** "08:05" ou "terça 01:20"; null quando a passagem não diz. */
  chegada: string | null;
  de: Ponta;
  para: Ponta;
  /** Só ônibus. */
  embarque: string | null;
  desembarque: string | null;
  /** "Gol G3 1234" ou a empresa do ônibus. */
  quem: string | null;
  localizador: string | null;
  /** Aeroportos fora do costume, sem o "Hoje" da frente: "é GALEÃO, não Santos Dumont". */
  diferente: string[];
  igual: string | null;
  /** O que um e-mail por conferir diz deste voo. */
  mudanca: string | null;
  /** O que pedir à companhia, quando um e-mail diz que ela cancelou. */
  ajuda?: string;
  checkin: { feito: boolean; abre: number; fecha: number } | null;
  ceu: { cena: string; luz: string; x: number; y: number };
}

type Situacao = "nenhum" | "feito" | "fechado" | "aberto" | "encerrado";

/** Outro voo que já tem tela, numa linha embaixo do principal. */
export interface OutroVoo extends VooDoDia {
  /** O check-in dele agora. */
  situacao: Situacao;
  /** O dia, quando não é o mesmo do voo principal. */
  outroDia: string | null;
}

export interface Capa {
  voo: VooDoDia;
  /** "Hoje, segunda 11/01" */
  dia: string;
  saiu: boolean;
  /** "Saída prevista 07:00, chegada prevista 08:05", depois da hora de sair. */
  previsto: string | null;
  diferente: string[];
  igual: string | null;
  checkin: Situacao;
  /** Os outros voos do dia, um por linha. */
  depois: OutroVoo[];
}

/**
 * A capa deste instante; null é o Início normal. Não pode usar nada de fora dela mesma
 * (ver o comentário do arquivo); o teste da linha 12 confere.
 */
export function capaEm(voos: VooDoDia[], agora: number): Capa | null {
  const naTela = voos
    .filter((v) => v.comeca <= agora && agora < v.fim)
    // Na mesma hora, sempre a mesma ordem: marcar o check-in não troca o voo da tela.
    .sort((a, b) => a.sai - b.sai || (a.id < b.id ? -1 : 1));
  // O voo seguinte toma o lugar na chegada prevista do primeiro.
  const pelaFrente = naTela.filter((v) => v.chega > agora);
  const voo = pelaFrente[0] || naTela[naTela.length - 1];
  if (!voo) return null;
  const quando = agora < voo.diaDe ? "Amanhã" : agora < voo.diaAte ? "Hoje" : null;
  const saiu = agora >= voo.sai;
  const situacao = (c: VooDoDia["checkin"]): Situacao =>
    !c
      ? "nenhum"
      : c.feito
        ? "feito"
        : agora < c.abre
          ? "fechado"
          : agora < c.fecha
            ? "aberto"
            : "encerrado";
  return {
    voo,
    dia: quando ? quando + ", " + voo.dia : voo.dia,
    saiu,
    previsto: saiu
      ? "Saída prevista " + voo.hora + (voo.chegada ? ", chegada prevista " + voo.chegada : "")
      : null,
    diferente: voo.diferente.map((d) => (quando || "Desta vez") + " " + d),
    igual: voo.igual,
    checkin: situacao(voo.checkin),
    depois: pelaFrente.slice(1).map((v) => ({
      ...v,
      situacao: situacao(v.checkin),
      outroDia: v.dia === voo.dia ? null : v.dia,
    })),
  };
}

/** O próximo instante em que a tela muda sozinha: o app se atualiza nele. */
export function proximaVirada(voos: VooDoDia[], agora: number): number | null {
  const instantes = voos.flatMap((v) =>
    [
      v.comeca,
      v.diaDe,
      v.diaAte,
      v.sai,
      v.chega,
      v.fim,
      ...(v.checkin && !v.checkin.feito ? [v.checkin.abre, v.checkin.fecha] : []),
    ].filter((t) => t > agora && t <= v.fim),
  );
  return instantes.length ? Math.min(...instantes) : null;
}

/**
 * "Sem internet. Guardado às 5h12", ou "em 27/12 às 22h40" quando foi em outro dia, na hora
 * do aparelho. Também vai copiada como texto para a página sem internet.
 */
export function textoGuardado(salvoEm: number, agora: number): string {
  const s = new Date(salvoEm);
  const doisDigitos = (n: number) => String(n).padStart(2, "0");
  const dia =
    s.toDateString() === new Date(agora).toDateString()
      ? ""
      : "em " + doisDigitos(s.getDate()) + "/" + doisDigitos(s.getMonth() + 1) + " ";
  return "Sem internet. Guardado " + dia + "às " + s.getHours() + "h" + doisDigitos(s.getMinutes());
}
