// Cartão de embarque no aparelho: exemplos 22 e 23 da tabela "Viagem ao vivo", aprovada
// pelo dono em 26/12/2026. Mudar um exemplo daqui pede aprovação dele.
import { describe, expect, it } from "vitest";
import {
  apagaCartaoEm,
  cartoesDe,
  cabeCartao,
  cartaoValido,
  chaveDoCartao,
  tamanhoDoCartao,
  vencidos,
} from "./cartao-de-embarque";
import { localToUtc } from "./trips/time";

const em = (local: string, tz = "America/Sao_Paulo") => localToUtc(local, tz);
const ms = (local: string) => Date.parse(em(local));
const voo = (sai: string, mais = {}) => ({
  airline: "G3",
  origin: "SDU",
  departs_at: em(sai),
  checkin_done: false,
  ...mais,
});
const IMAGEM = "data:image/jpeg;base64,AAAA";
const guardado = (apaga: number, imagem = IMAGEM) =>
  JSON.stringify({ imagem, apaga, rotulo: "SDU → CGH" });
const valido = { imagem: IMAGEM, apaga: 1000, rotulo: "SDU → CGH" };

describe("cartão de embarque guardado no aparelho", () => {
  it("23. apaga no dia seguinte ao voo, ao meio-dia do aeroporto", () => {
    expect(apagaCartaoEm(voo("2027-01-11T07:00"))).toBe(ms("2027-01-12T12:00"));
    // O voo das 23h50 que atrasa e sai depois da meia-noite ainda tem o cartão.
    expect(apagaCartaoEm(voo("2027-01-11T23:50"))).toBe(ms("2027-01-12T12:00"));
    expect(apagaCartaoEm(voo("2027-01-31T07:00"))).toBe(ms("2027-02-01T12:00"));
  });

  it("22. a imagem guardada vale até a hora de apagar", () => {
    const raw = guardado(1000);
    expect(cartaoValido(raw, 999)).toEqual(valido);
    expect(cartaoValido(raw, 1000)).toBeNull();
  });

  it("o que não é uma imagem guardada pelo app nunca abre", () => {
    for (const raw of [
      null,
      "",
      "{",
      "null",
      "3",
      JSON.stringify({ imagem: IMAGEM }),
      JSON.stringify({ imagem: IMAGEM, apaga: "9999" }),
      JSON.stringify({ apaga: 9999, rotulo: "x" }),
      JSON.stringify({ imagem: IMAGEM, apaga: 9999 }),
      guardado(9999, "https://exemplo.com/x.jpg"),
      guardado(9999, "data:image/svg+xml;base64,AAAA"),
      guardado(9999, "data:text/html;base64,AAAA"),
    ])
      expect(cartaoValido(raw, 0)).toBeNull();
  });

  it("a página sem internet leva a mesma função, copiada como texto", () => {
    const copia = new Function(`return ${cartaoValido.toString()}`)() as typeof cartaoValido;
    expect(copia(guardado(1000), 999)).toEqual(valido);
    expect(copia(guardado(1000), 1000)).toBeNull();
    expect(copia("{", 0)).toBeNull();
  });

  it("só apaga cartão, e só o vencido ou estragado", () => {
    const itens = {
      [chaveDoCartao("a")]: guardado(1000),
      [chaveDoCartao("b")]: guardado(3000),
      [chaveDoCartao("c")]: "{",
      mp_offline_v1: "{}",
    };
    expect(vencidos(Object.entries(itens), 2000)).toEqual([chaveDoCartao("a"), chaveDoCartao("c")]);
  });

  it("cabe desde a abertura do check-in, ou com ele feito, até a hora de apagar", () => {
    const f = voo("2027-01-11T07:00");
    expect(cabeCartao(f, em("2027-01-09T06:59"))).toBe(false);
    expect(cabeCartao(f, em("2027-01-09T07:00"))).toBe(true);
    expect(cabeCartao({ ...f, checkin_done: true }, em("2027-01-09T06:59"))).toBe(true);
    expect(cabeCartao(f, em("2027-01-11T06:30"))).toBe(true);
    expect(cabeCartao(f, em("2027-01-12T12:00"))).toBe(false);
  });

  it("um cartão por trecho, com nome só quando há mais de um", () => {
    const trecho = (id: string, sai: string, mais = {}) => ({
      ...voo(sai),
      id,
      destination: "CGH",
      passenger: null,
      sem_uso: null,
      ...mais,
    });
    const ida = trecho("ida", "2027-01-11T07:00");
    const volta = trecho("volta", "2027-01-11T19:00", { origin: "CGH", destination: "SDU" });
    const longe = trecho("longe", "2027-02-11T19:00");
    const now = em("2027-01-11T05:00");
    expect(cartoesDe([ida, longe], now)).toEqual([
      {
        flightId: "ida",
        apaga: ms("2027-01-12T12:00"),
        rotulo: "SDU → CGH",
        varios: false,
        checkinFeito: false,
      },
    ]);
    expect(cartoesDe([volta, ida], now).map((c) => [c.rotulo, c.varios])).toEqual([
      ["SDU → CGH", true],
      ["CGH → SDU", true],
    ]);
    // Duas pessoas no mesmo voo: o nome separa os cartões.
    const outra = { ...ida, id: "outra", passenger: "Bia Fictícia" };
    expect(
      cartoesDe([{ ...ida, passenger: "Ana Fictícia" }, outra], now).map((c) => c.rotulo),
    ).toEqual(["SDU → CGH, Ana Fictícia", "SDU → CGH, Bia Fictícia"]);
    expect(cartoesDe([{ ...ida, sem_uso: "outro_jeito" }], now)).toEqual([]);
  });

  it("20. ônibus fica como está: sem cartão", () => {
    const onibus = voo("2027-01-11T07:00", { airline: "BUS" });
    expect(cabeCartao(onibus, em("2027-01-11T06:00"))).toBe(false);
  });

  it("imagem grande encolhe sem mudar a proporção; pequena fica como veio", () => {
    expect(tamanhoDoCartao(1080, 2400)).toEqual({ largura: 900, altura: 2000 });
    expect(tamanhoDoCartao(4000, 3000)).toEqual({ largura: 2000, altura: 1500 });
    expect(tamanhoDoCartao(800, 600)).toEqual({ largura: 800, altura: 600 });
  });
});
