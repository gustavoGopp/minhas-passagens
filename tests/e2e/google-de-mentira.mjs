// O Google Flights (SerpApi) de mentira dos testes de ponta a ponta, carregado dentro do app
// por NODE_OPTIONS (playwright.config.ts): nenhum teste gasta uma busca de verdade.
const deVerdade = globalThis.fetch;
const json = (corpo) =>
  new Response(JSON.stringify(corpo), { headers: { "content-type": "application/json" } });

globalThis.fetch = async (entrada, init) => {
  const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
  if (url.host !== "serpapi.com") return deVerdade(entrada, init);
  if (url.pathname === "/account.json") return json({ total_searches_left: 100 });
  const voo = JSON.parse(url.searchParams.get("selected_flights_json") ?? "{}").outbound?.[0];
  const vende = (book_with, airline, price, post_data = "u=pagina-ficticia") => ({
    together: {
      book_with,
      airline,
      price,
      booking_request: {
        url: "https://www.google.com/travel/clk/f",
        post_data,
      },
    },
  });
  const deAgencia = [
    vende("Kiwi.com", false, 235, "u=agencia-ficticia"),
    vende("123Milhas", false, 200),
  ];
  if (voo?.flight_number === "G32002") return json({ booking_options: deAgencia });
  if (voo?.flight_number !== "G31001") return json({ booking_options: [] });
  return json({
    booking_options: [
      vende("Agência Teste", false, 260),
      vende("Gol", true, 275),
      vende("Kiwi.com", false, 235, "u=agencia-ficticia"),
      vende("123Milhas", false, 230),
    ],
  });
};
