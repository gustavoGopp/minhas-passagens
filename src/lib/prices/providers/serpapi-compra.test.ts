import { describe, expect, it } from "vitest";
import { emRecuperacaoJudicial } from "@/lib/comprar/risco";
import { lerAgencias, lerOpcoesDeCompra, numeroDoVoo, urlDaCompra } from "./serpapi-compra";

// "Abrir o voo" e "Preço mudou" (regras 11 e 12): https://claude.ai/artifact/7yhcxPn8TJS6xahchK5j6W
// Formato conferido em https://serpapi.com/google-flights-booking-options (25/12/2026).
const pedido = (url = "https://www.google.com/travel/clk/f", post_data = "u=AB-c_9%3D&v=1+2") => ({
  url,
  post_data,
});
const opcao = (over: Record<string, unknown> = {}) => ({
  together: { book_with: "Gol", airline: true, price: 240, booking_request: pedido(), ...over },
});

describe("número do voo", () => {
  it("junta companhia e número, com o código que o Google usa", () => {
    expect(numeroDoVoo("G3", "G3 1001")).toBe("G31001");
    expect(numeroDoVoo("G3", "1001")).toBe("G31001");
    expect(numeroDoVoo("JJ", "3901")).toBe("LA3901");
    expect(numeroDoVoo("LA", "LA3901")).toBe("LA3901");
  });
  it("sem número ou fora do formato, null", () => {
    expect(numeroDoVoo("G3", null)).toBeNull();
    expect(numeroDoVoo("G3", "abc")).toBeNull();
    expect(numeroDoVoo("", "1001")).toBeNull();
    expect(numeroDoVoo("G3", "12345")).toBeNull();
  });
});

it("a busca fixa o voo exato, só ida e em reais", () => {
  const u = new URL(
    urlDaCompra({ origin: "SDU", destination: "CGH", date: "2027-03-08", numero: "G31001" }, "K"),
  );
  expect(u.origin).toBe("https://serpapi.com");
  expect(u.searchParams.get("type")).toBe("2");
  expect(u.searchParams.get("currency")).toBe("BRL");
  expect(JSON.parse(u.searchParams.get("selected_flights_json") ?? "")).toEqual({
    outbound: [
      { flight_number: "G31001", departure_id: "SDU", arrival_id: "CGH", date: "2027-03-08" },
    ],
  });
});

describe("quem vende", () => {
  it("prefere a companhia, mesmo com agência mais barata", () => {
    const o = lerOpcoesDeCompra({
      booking_options: [opcao({ book_with: "Agência", airline: false, price: 200 }), opcao()],
    });
    expect(o).toEqual({
      vendedor: "Gol",
      companhia: true,
      cents: 24000,
      url: "https://www.google.com/travel/clk/f",
      campos: [
        ["u", "AB-c_9="],
        ["v", "1 2"], // o "+" é um espaço; o navegador volta a escrever "+" ao enviar
      ],
    });
  });
  it("entre as tarifas da companhia, a mais barata; sem a companhia, a agência mais barata", () => {
    expect(lerOpcoesDeCompra({ booking_options: [opcao({ price: 300 }), opcao()] })?.cents).toBe(
      24000,
    );
    const agencia = (price: number) => opcao({ book_with: `A${price}`, airline: false, price });
    expect(lerOpcoesDeCompra({ booking_options: [agencia(260), agencia(250)] })?.vendedor).toBe(
      "A250",
    );
  });
  it("só envia para o redirecionador do Google; o resto é recusado", () => {
    for (const url of [
      "http://www.google.com/travel/clk/f",
      "https://www.google.com.exemplo.com/travel/clk/f",
      "https://exemplo.com/travel/clk/f",
      "https://www.google.com/url",
      "javascript:alert(1)",
    ])
      expect(
        lerOpcoesDeCompra({ booking_options: [opcao({ booking_request: pedido(url) })] }),
      ).toBeNull();
  });
  it("sem preço, sem pedido, ou só por telefone, não serve; resposta torta é erro", () => {
    expect(lerOpcoesDeCompra({ booking_options: [opcao({ price: null })] })).toBeNull();
    expect(
      lerOpcoesDeCompra({
        booking_options: [opcao({ booking_request: null, booking_phone: "1" })],
      }),
    ).toBeNull();
    expect(lerOpcoesDeCompra({})).toBeNull();
    expect(() => lerOpcoesDeCompra("x")).toThrow();
    // Uma opção torta não derruba a boa.
    expect(lerOpcoesDeCompra({ booking_options: [opcao({ price: "x" }), opcao()] })?.cents).toBe(
      24000,
    );
  });
});

// Regra aprovada pelo dono em 25/12/2026 ("Mostrar todas, com aviso"). Os preços são os que o
// Google mostrou naquele dia, de Congonhas para o Santos Dumont.
describe("agência mais barata que a companhia", () => {
  const agencias = (companhia: number, outras: Record<string, number>) =>
    lerAgencias({
      booking_options: [
        opcao({ price: companhia }),
        ...Object.entries(outras).map(([book_with, price]) =>
          opcao({ book_with, airline: false, price }),
        ),
      ],
    }).map((a) => [a.vendedor, a.cents]);

  it("aparece só a mais barata, quando custa pelo menos R$ 30 a menos", () => {
    expect(agencias(617, { "Booking.com": 524, "Kiwi.com": 509, Decolar: 547 })).toEqual([
      ["Kiwi.com", 50900],
    ]);
    expect(agencias(300, { Zupper: 270 })).toEqual([["Zupper", 27000]]);
    expect(agencias(300, { Zupper: 270.01 })).toEqual([]);
  });
  it("diferença pequena ou agência mais cara: nada aparece", () => {
    expect(agencias(273, { maxmilhas: 254, Zupper: 271, Decolar: 313 })).toEqual([]);
    expect(agencias(312, { Zupper: 292, "123Milhas": 328 })).toEqual([]);
  });
  it("se a mais barata está em recuperação judicial, a próxima sem esse risco vem junto", () => {
    expect(agencias(617, { "123Milhas": 500, maxmilhas: 505, "Kiwi.com": 509 })).toEqual([
      ["123Milhas", 50000],
      ["Kiwi.com", 50900],
    ]);
    expect(agencias(617, { maxmilhas: 500, Zupper: 600 })).toEqual([["maxmilhas", 50000]]);
  });
  it("sem a companhia, a principal é a agência mais barata sem risco; a com risco fica embaixo", () => {
    const so = (outras: Record<string, number>) => ({
      booking_options: Object.entries(outras).map(([book_with, price]) =>
        opcao({ book_with, airline: false, price }),
      ),
    });
    const tres = so({ "123Milhas": 200, Zupper: 240, Decolar: 260 });
    expect(lerOpcoesDeCompra(tres)?.vendedor).toBe("Zupper");
    expect(lerAgencias(tres).map((x) => x.vendedor)).toEqual(["123Milhas"]);
    const quase = so({ "123Milhas": 230, Zupper: 240 });
    expect(lerOpcoesDeCompra(quase)?.vendedor).toBe("Zupper");
    expect(lerAgencias(quase)).toEqual([]);
    expect(lerOpcoesDeCompra(so({ maxmilhas: 200 }))?.vendedor).toBe("maxmilhas");
    expect(lerAgencias(so({ Zupper: 200, Decolar: 260 }))).toEqual([]);
  });
  it("agência sem nome não é oferecida ao lado da companhia", () => {
    const semNome = opcao({ book_with: " ", airline: false, price: 100 });
    expect(lerAgencias({ booking_options: [opcao(), semNome] })).toEqual([]);
  });
  it("reconhece a 123 Milhas e a MaxMilhas como quer que venham escritas", () => {
    for (const nome of ["123Milhas", "123 Milhas", "www.123milhas.com", "maxmilhas", "Max Milhas"])
      expect(emRecuperacaoJudicial(nome)).toBe(true);
    for (const nome of ["Decolar", "Zupper", "Kiwi.com", "Gol"])
      expect(emRecuperacaoJudicial(nome)).toBe(false);
  });
});
