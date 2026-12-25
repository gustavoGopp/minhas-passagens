import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { escutar, SILENCIO_MS, type Fim, type Reconhecedor } from "./escuta";

/** Um navegador de mentira: o teste diz o que ele ouve e quando ele encerra sozinho. */
class Falso implements Reconhecedor {
  static todos: Falso[] = [];
  static recusaVoltar = false;
  lang = "";
  interimResults = false;
  continuous = false;
  onresult: Reconhecedor["onresult"] = null;
  onerror: Reconhecedor["onerror"] = null;
  onend: Reconhecedor["onend"] = null;
  paradas = 0;
  start() {
    if (Falso.recusaVoltar && Falso.todos.length > 1) throw new Error("recusado");
  }
  constructor() {
    Falso.todos.push(this);
  }
  stop() {
    this.paradas++;
    this.onend?.();
  }
  abort() {
    this.onend?.();
  }
  ouve(texto: string | string[], isFinal = true) {
    this.onresult?.({
      results: [texto].flat().map((t) => Object.assign([{ transcript: t }], { isFinal })),
    });
  }
}
const agora = () => Falso.todos.at(-1)!;

let textos: string[];
let fins: Fim[];
const comecar = (noCampo = "") =>
  escutar(
    Falso,
    noCampo,
    (t) => textos.push(t),
    (f) => fins.push(f),
  );

beforeEach(() => {
  vi.useFakeTimers();
  Falso.todos = [];
  Falso.recusaVoltar = false;
  textos = [];
  fins = [];
});
afterEach(() => vi.useRealTimers());

describe("esperar a pessoa terminar de falar", () => {
  it("pausa curta no meio da ideia não envia", () => {
    comecar();
    agora().ouve("Não viajo na semana");
    vi.advanceTimersByTime(SILENCIO_MS - 500);
    agora().ouve("Não viajo na semana do dia 14");
    vi.advanceTimersByTime(SILENCIO_MS - 500);
    expect(fins).toEqual([]);
    vi.advanceTimersByTime(500);
    expect(fins).toEqual([{ dito: "Não viajo na semana do dia 14", certo: true }]);
  });

  it("pede ao navegador para não parar na primeira pausa", () => {
    comecar();
    expect(agora().continuous).toBe(true);
  });

  it("navegador que encerra na pausa: volta a ouvir e soma o que veio antes", () => {
    comecar();
    agora().ouve("Comprei ônibus");
    agora().onend?.();
    expect(fins).toEqual([]);
    expect(Falso.todos).toHaveLength(2);
    agora().ouve("por 120 reais");
    expect(textos.at(-1)).toBe("Comprei ônibus por 120 reais");
    vi.advanceTimersByTime(SILENCIO_MS);
    expect(fins).toEqual([{ dito: "Comprei ônibus por 120 reais", certo: true }]);
  });

  it("voltou a ouvir e não veio mais nada: envia o que já tinha", () => {
    comecar();
    agora().ouve("Quando é meu próximo voo?");
    agora().onend?.();
    agora().onerror?.({ error: "no-speech" });
    agora().onend?.();
    vi.advanceTimersByTime(SILENCIO_MS);
    expect(fins).toEqual([{ dito: "Quando é meu próximo voo?", certo: true }]);
  });

  it.each([
    ["recusa na hora", () => (Falso.recusaVoltar = true), () => {}],
    ["avisa que não pode", () => {}, () => agora().onerror?.({ error: "not-allowed" })],
  ])("não deu para voltar a ouvir (%s): não envia pela metade", (_, antes, depois) => {
    antes();
    comecar();
    agora().ouve("Não viajo");
    agora().onend?.();
    depois();
    if (!fins.length) agora().onend?.();
    vi.advanceTimersByTime(SILENCIO_MS);
    expect(fins).toEqual([{ dito: "Não viajo", certo: false }]);
  });

  it("navegador que encerra sem parar não prende o app em um laço", () => {
    comecar();
    agora().ouve("Não viajo");
    for (let i = 0; i < 50 && !fins.length; i++) agora().onend?.();
    expect(Falso.todos.length).toBeLessThan(10);
    expect(fins).toEqual([{ dito: "Não viajo", certo: false }]);
  });

  it("tocou para terminar: vai na hora, uma vez só", () => {
    const escuta = comecar();
    agora().ouve("Cancelei o voo");
    escuta.parar();
    vi.advanceTimersByTime(20_000);
    expect(fins).toEqual([{ dito: "Cancelei o voo", certo: true }]);
    expect(Falso.todos).toHaveLength(1);
  });

  it("navegador que não avisa o fim: termina assim mesmo", () => {
    const escuta = comecar();
    agora().ouve("Cancelei o voo");
    agora().stop = () => {};
    escuta.parar();
    vi.advanceTimersByTime(3000);
    expect(fins).toEqual([{ dito: "Cancelei o voo", certo: true }]);
  });

  it("trecho que o navegador não deu por certo não é enviado", () => {
    comecar();
    agora().ouve("Não viajo", false);
    vi.advanceTimersByTime(SILENCIO_MS);
    expect(fins).toEqual([{ dito: "Não viajo", certo: false }]);
  });

  it("largou: nada mais acontece", () => {
    const escuta = comecar();
    agora().ouve("Não viajo");
    escuta.largar();
    vi.advanceTimersByTime(20_000);
    expect(fins).toEqual([]);
    expect(Falso.todos).toHaveLength(1);
  });

  it("silêncio desde o começo e erro do navegador são contados como são", () => {
    comecar();
    agora().onend?.();
    comecar();
    agora().onerror?.({ error: "network" });
    agora().onend?.();
    expect(fins).toEqual([
      { dito: "", certo: true, erro: "no-speech" },
      { dito: "", certo: true, erro: "network" },
    ]);
  });

  it("Android que repete tudo em cada trecho não duplica depois de voltar a ouvir", () => {
    comecar();
    agora().ouve("Comprei ônibus");
    agora().onend?.();
    agora().ouve(["por", "por 120", "por 120 reais"]);
    expect(textos.at(-1)).toBe("Comprei ônibus por 120 reais");
  });

  it("completa o que já estava no campo, em vez de apagar", () => {
    comecar("Não viajo");
    agora().ouve("na semana do dia 14");
    vi.advanceTimersByTime(SILENCIO_MS);
    expect(fins).toEqual([{ dito: "Não viajo na semana do dia 14", certo: true }]);
  });

  it("não ouviu nada: o que estava no campo não é enviado", () => {
    comecar("Não viajo");
    agora().onend?.();
    expect(fins).toEqual([{ dito: "Não viajo", certo: true, erro: "no-speech" }]);
  });

  it("ninguém falou e o navegador não encerra: o microfone fecha", () => {
    comecar();
    vi.advanceTimersByTime(15_000);
    expect(fins).toEqual([{ dito: "", certo: true, erro: "no-speech" }]);
  });

  it("caiu a conexão depois do toque: não envia pela metade", () => {
    const escuta = comecar();
    agora().ouve("Não viajo");
    agora().stop = () => {};
    escuta.parar();
    agora().onerror?.({ error: "network" });
    agora().onend?.();
    expect(fins).toEqual([{ dito: "Não viajo", certo: false, erro: "network" }]);
  });
});
