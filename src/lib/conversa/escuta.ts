import { juntarOuvido } from "./ouvido";

/** O pedaço da Web Speech API que o app usa. */
export interface Reconhecedor {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult:
    | ((e: {
        results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
      }) => void)
    | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

/** `certo`: o navegador confirmou tudo e ouviu até o fim. Sem isso, a pessoa confere e envia. */
export interface Fim {
  dito: string;
  certo: boolean;
  /** Código de erro do navegador; `recusado` quando ele nem começou. */
  erro?: string;
}

/** Quanto silêncio, depois da última palavra, quer dizer "terminei". */
export const SILENCIO_MS = 4000;
/** Quanto esperar pela primeira palavra. */
const ESPERA_DA_FALA_MS = 10_000;
/** Há navegador que não avisa o fim: sem isto, ficaria "Ouvindo…" para sempre. */
const ESPERA_DO_FIM_MS = 3000;
/** Quantas vezes voltar a ouvir sem vir palavra nova. */
const MAX_VOLTAS = 5;

/**
 * Ouve até a pessoa ficar `SILENCIO_MS` sem falar, ou tocar para terminar. Quem decide a hora
 * de terminar é o app: o navegador encerra na primeira pausa e cortava a ideia no meio. Se ele
 * encerra mesmo assim (Android), o app volta a ouvir e soma. `noCampo`: o que já estava
 * escrito, que a fala completa.
 */
export function escutar(
  Reconhecer: new () => Reconhecedor,
  noCampo: string,
  aoOuvir: (texto: string) => void,
  aoFim: (fim: Fim) => void,
) {
  let atual: Reconhecedor | null = null;
  let acabou = false;
  let parando = false;
  let dito = noCampo.trim();
  /** Já veio alguma palavra: sem isso, o que estava no campo não é enviado. */
  let ouviu = false;
  let certo = true;
  let voltas = 0;
  let silencio: ReturnType<typeof setTimeout> | undefined;
  let garantia: ReturnType<typeof setTimeout> | undefined;

  function fechar() {
    acabou = true;
    clearTimeout(silencio);
    clearTimeout(garantia);
    const r = atual;
    atual = null;
    r?.abort();
  }
  function terminar(erro?: string) {
    if (acabou) return;
    fechar();
    aoFim(erro ? { dito, certo, erro } : { dito, certo });
  }
  function parar() {
    if (acabou || parando) return;
    parando = true;
    clearTimeout(silencio);
    garantia = setTimeout(() => terminar(ouviu ? undefined : "no-speech"), ESPERA_DO_FIM_MS);
    atual?.stop();
  }

  function ouvir() {
    const r = new Reconhecer();
    const antes = dito;
    const certoAntes = certo;
    let erro = "";
    r.lang = "pt-BR";
    r.interimResults = true;
    r.continuous = true;
    r.onresult = (e) => {
      if (atual !== r) return;
      const trechos = Array.from(e.results);
      const novo = juntarOuvido([antes, juntarOuvido(trechos.map((x) => x[0]?.transcript ?? ""))]);
      certo = certoAntes && trechos.every((x) => x.isFinal);
      if (novo === dito) return;
      dito = novo;
      ouviu = true;
      voltas = 0;
      aoOuvir(dito);
      if (parando) return;
      clearTimeout(silencio);
      silencio = setTimeout(parar, SILENCIO_MS);
    };
    r.onerror = (e) => {
      erro = e.error;
    };
    r.onend = () => {
      if (atual !== r) return;
      atual = null;
      if (!ouviu) return terminar(erro || "no-speech");
      if (parando) {
        if (!erro || erro === "no-speech") return terminar();
        certo = false;
        return terminar(erro);
      }
      // Encerrou sozinho com a pessoa talvez no meio da ideia.
      if ((!erro || erro === "no-speech") && voltas < MAX_VOLTAS) {
        voltas++;
        return ouvir();
      }
      certo = false;
      terminar(erro === "network" ? erro : undefined);
    };
    atual = r;
    try {
      r.start();
    } catch {
      atual = null;
      certo = false;
      terminar(ouviu ? undefined : "recusado");
    }
  }

  silencio = setTimeout(parar, ESPERA_DA_FALA_MS);
  ouvir();
  return { parar, largar: fechar };
}
