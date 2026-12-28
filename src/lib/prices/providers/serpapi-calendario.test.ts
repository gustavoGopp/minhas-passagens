import { describe, expect, it } from "vitest";
import {
  buscarCalendario,
  calendarioUrl,
  lerCalendario,
  type PedidoDeCalendario,
} from "./serpapi-calendario";

const pedido: PedidoDeCalendario = {
  origin: "SDU",
  destination: "CGH",
  inicio: "2027-04-30",
  fim: "2027-07-29",
  directOnly: true,
  horarios: null,
};

const resposta = (prices: unknown, extra: Record<string, unknown> = {}) => ({
  search_metadata: { status: "Success" },
  search_parameters: { engine: "google_flights_calendar", currency: "BRL" },
  prices,
  ...extra,
});

describe("endereço da busca de calendário", () => {
  it("pede só ida, em reais, no intervalo dado", () => {
    const u = new URL(calendarioUrl(pedido, "chave"));
    expect(u.origin + u.pathname).toBe("https://serpapi.com/search.json");
    expect(Object.fromEntries(u.searchParams)).toEqual({
      engine: "google_flights_calendar",
      departure_id: "SDU",
      arrival_id: "CGH",
      date_range_start: "2027-04-30",
      date_range_end: "2027-07-29",
      type: "2",
      currency: "BRL",
      hl: "pt",
      gl: "br",
      stops: "1",
      api_key: "chave",
    });
  });

  it("com conexão aceita, não manda o filtro de voo direto; com janela, manda o horário", () => {
    const u = new URL(calendarioUrl({ ...pedido, directOnly: false, horarios: "6,9" }, "chave"));
    expect(u.searchParams.has("stops")).toBe(false);
    expect(u.searchParams.get("outbound_times")).toBe("6,9");
    expect(u.searchParams.has("include_airlines")).toBe(false);
    const so = new URL(calendarioUrl({ ...pedido, companhias: ["G3", "LA"] }, "k"));
    expect(so.searchParams.get("include_airlines")).toBe("G3,LA");
  });
});

describe("leitura da resposta do calendário", () => {
  it("lê data e preço em reais (inteiro vira centavos)", () => {
    const lido = lerCalendario(
      resposta([
        { outbound_date: "2027-05-03", price: 312 },
        { outbound_date: "2027-05-04", price: 289.5, low_price: true },
      ]),
      pedido,
    );
    expect(lido).toMatchObject({
      tipo: "ok",
      precos: [
        { date: "2027-05-03", priceCents: 31200 },
        { date: "2027-05-04", priceCents: 28950 },
      ],
      devolvidas: 2,
      recusadas: 0,
    });
  });

  it("lista vazia é resposta válida, sem preço", () => {
    expect(lerCalendario(resposta([]), pedido)).toMatchObject({
      tipo: "ok",
      precos: [],
      devolvidas: 0,
      recusadas: 0,
    });
  });

  it.each([
    ["preço em texto", { outbound_date: "2027-05-03", price: "312" }],
    ["preço zero", { outbound_date: "2027-05-03", price: 0 }],
    ["preço negativo", { outbound_date: "2027-05-03", price: -5 }],
    ["sem preço", { outbound_date: "2027-05-03" }],
    ["data fora do intervalo pedido", { outbound_date: "2027-08-15", price: 300 }],
    ["data em outro formato", { outbound_date: "03/05/2027", price: 300 }],
    ["data que não existe", { outbound_date: "2027-06-31", price: 300 }],
    [
      "com data de volta (não é só ida)",
      { outbound_date: "2027-05-03", return_date: "2027-05-10", price: 300 },
    ],
  ])("recusa o item com %s, sem gravar outra coisa no lugar", (_nome, item) => {
    const lido = lerCalendario(
      resposta([item, { outbound_date: "2027-05-05", price: 300 }]),
      pedido,
    );
    expect(lido).toMatchObject({
      tipo: "ok",
      precos: [{ date: "2027-05-05", priceCents: 30000 }],
      devolvidas: 2,
      recusadas: 1,
    });
  });

  it("a mesma data duas vezes é ambígua: as duas são recusadas", () => {
    const lido = lerCalendario(
      resposta([
        { outbound_date: "2027-05-03", price: 300 },
        { outbound_date: "2027-05-03", price: 250 },
        { outbound_date: "2027-05-04", price: 280 },
      ]),
      pedido,
    );
    expect(lido).toMatchObject({
      tipo: "ok",
      precos: [{ date: "2027-05-04", priceCents: 28000 }],
      devolvidas: 3,
      recusadas: 2,
    });
  });

  it.each([
    [
      "sem a lista de preços",
      { search_parameters: { currency: "BRL" }, calendar: [] },
      "calendar, search_parameters",
    ],
    [
      "lista de preços que não é lista",
      { search_parameters: { currency: "BRL" }, prices: { a: 1 } },
      "prices, search_parameters",
    ],
    ["sem dizer a moeda", { prices: [{ outbound_date: "2027-05-03", price: 300 }] }, "prices"],
    [
      "em outra moeda",
      {
        search_parameters: { currency: "USD" },
        prices: [{ outbound_date: "2027-05-03", price: 60 }],
      },
      "prices, search_parameters",
    ],
  ])("resposta %s não vira preço: devolve só os nomes dos campos", (_nome, corpo, campos) => {
    expect(lerCalendario(corpo, pedido)).toEqual({ tipo: "formato", campos: campos.split(", ") });
  });

  it("resposta que não é objeto não vira preço", () => {
    expect(lerCalendario("oi", pedido)).toEqual({ tipo: "formato", campos: [] });
    expect(lerCalendario(null, pedido)).toEqual({ tipo: "formato", campos: [] });
  });

  it("erro informado pela SerpApi volta como erro, com o texto dela", () => {
    expect(
      lerCalendario({ search_metadata: { status: "Error" }, error: "Invalid date range." }, pedido),
    ).toEqual({ tipo: "erro", mensagem: "Invalid date range.", semResultado: true });
  });
});

describe("campos da resposta (para saber se vem link do Google Flights)", () => {
  it("devolve os nomes dos campos de primeiro nível e os de endereço em search_metadata, sem valores", () => {
    const lido = lerCalendario(
      resposta([{ outbound_date: "2027-05-03", price: 300 }], {
        search_metadata: {
          status: "Success",
          google_flights_url: "https://www.google.com/travel/flights?tfs=abc",
          json_endpoint: "https://serpapi.com/searches/1.json",
        },
      }),
      pedido,
    );
    expect(lido).toMatchObject({
      tipo: "ok",
      campos: [
        "prices",
        "search_metadata",
        "search_metadata.google_flights_url",
        "search_parameters",
      ],
    });
  });
});

describe("busca do calendário", () => {
  const responde =
    (corpo: unknown, status = 200) =>
    async () =>
      new Response(JSON.stringify(corpo), { status });

  it("devolve a leitura da resposta", async () => {
    const lido = await buscarCalendario(
      pedido,
      "chave",
      responde(resposta([{ outbound_date: "2027-05-03", price: 300 }])),
    );
    expect(lido).toMatchObject({ tipo: "ok", devolvidas: 1 });
  });

  it("chave recusada, erro com texto e erro sem texto viram erro, nunca preço", async () => {
    expect(await buscarCalendario(pedido, "chave", responde({ error: "x" }, 401))).toEqual({
      tipo: "erro",
      mensagem: "chave recusada",
      semResultado: false,
    });
    expect(
      await buscarCalendario(pedido, "chave", responde({ error: "Unsupported range." }, 400)),
    ).toEqual({ tipo: "erro", mensagem: "Unsupported range.", semResultado: true });
    expect(await buscarCalendario(pedido, "chave", responde("<html>", 502))).toEqual({
      tipo: "erro",
      mensagem: "SerpApi respondeu 502",
      semResultado: false,
    });
  });

  it("linha 9: 'sem resultado' é só a resposta da própria SerpApi; limite de uso, pane e rede não são", async () => {
    const semResultado = async (corpo: unknown, status: number) => {
      const lido = await buscarCalendario(pedido, "chave", responde(corpo, status));
      return lido.tipo === "erro" && lido.semResultado;
    };
    const texto = "Google Flights Calendar hasn't returned any results for this query.";
    expect(await semResultado({ error: texto }, 200)).toBe(true);
    expect(await semResultado({ error: texto }, 400)).toBe(true);
    expect(await semResultado({ error: "Too many requests" }, 429)).toBe(false);
    expect(await semResultado({ error: "Internal error" }, 500)).toBe(false);
  });

  it("falha de rede vira erro, sem lançar", async () => {
    const lido = await buscarCalendario(pedido, "chave", async () => {
      throw new Error("timeout");
    });
    expect(lido).toEqual({ tipo: "erro", mensagem: "sem resposta", semResultado: false });
  });

  it("resposta 200 que não é JSON vira formato inesperado", async () => {
    const lido = await buscarCalendario(
      pedido,
      "chave",
      async () => new Response("<html>", { status: 200 }),
    );
    expect(lido).toEqual({ tipo: "formato", campos: [] });
  });
});
