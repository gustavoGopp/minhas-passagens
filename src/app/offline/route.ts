import { OFFLINE_KEY } from "@/lib/offline";

/**
 * Página aberta pelo service worker quando não há internet. É autossuficiente
 * (sem React nem arquivos externos), porque offline nada mais pode ser baixado.
 * Lê do próprio aparelho os próximos voos guardados pelo app (localStorage) e
 * monta a tela com textContent (os dados nunca viram HTML).
 */
const HTML = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#101b28">
<title>Sem conexão · Minhas Passagens</title>
<style>
  /* Visual A3 (docs/DESIGN.md), com as cores de src/app/globals.css repetidas aqui porque offline nada mais carrega. */
  :root { color-scheme:light; --bg:#f4f6f8; --fg:#101b28; --muted:#4b596a; --medio:#2f3c4c; --card:#fff; --line:#d4dae1; --faixa:#e8ecf1; --botao:#101b28; --sobre:#fff; --foco:#101b28; }
  @media (prefers-color-scheme: dark) {
    :root { color-scheme:dark; --bg:#0e141b; --fg:#eaf0f5; --muted:#a7b4c1; --medio:#c9d3dd; --card:#172029; --line:#2c3945; --faixa:#1d2833; --botao:#eaf0f5; --sobre:#0e141b; --foco:#ffcb1f; }
  }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--fg); font:16px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; }
  main { max-width: 640px; margin: 0 auto; padding: 24px 16px 48px; display:flex; flex-direction:column; gap:16px; }
  .banner { background:var(--faixa); border-radius:6px; padding:12px 14px; margin:0; font-weight:600; }
  h1 { font-size:24px; margin:0; }
  .muted { color:var(--muted); font-size:14px; margin:0; }
  .medio { color:var(--medio); }
  .bloco { background:var(--card); border:1px solid var(--line); border-radius:6px; padding:16px; display:flex; flex-direction:column; gap:6px; }
  .rotulo { color:var(--muted); font-weight:600; }
  .linha { display:flex; flex-wrap:wrap; align-items:baseline; column-gap:16px; }
  .hora { font-size:48px; font-weight:600; line-height:1.05; font-variant-numeric:tabular-nums; }
  .rota { font-size:24px; font-weight:600; }
  .loc { display:flex; align-items:baseline; gap:8px; color:var(--muted); font-size:14px; padding-top:6px; }
  .loc b { color:var(--fg); font-size:20px; letter-spacing:.12em; }
  h2 { font-size:18px; margin:8px 0 0; }
  ul { list-style:none; margin:0; padding:0; border-top:1px solid var(--line); border-bottom:1px solid var(--line); }
  li { padding:10px 0; border-top:1px solid var(--line); display:grid; grid-template-columns:6.5rem 4rem minmax(0,1fr); column-gap:12px; align-items:baseline; }
  li:first-child { border-top:0; }
  .dia { color:var(--muted); font-size:14px; }
  .hora-p { font-size:22px; font-weight:600; font-variant-numeric:tabular-nums; }
  .rota-p { font-weight:600; font-size:18px; }
  .apoio { grid-column:3; color:var(--muted); font-size:14px; }
  button { align-self:flex-start; min-height:44px; font:600 16px system-ui, sans-serif; color:var(--sobre); background:var(--botao); border:0; border-radius:6px; padding:0 16px; }
  button:focus-visible { outline:2px solid var(--foco); outline-offset:2px; }
</style>
</head>
<body>
<main>
  <p class="banner" role="status">Sem conexão. Mostrando o que ficou guardado neste aparelho.</p>
  <h1>Seus próximos voos</h1>
  <div id="conteudo"></div>
  <button type="button" onclick="location.reload()">Tentar de novo</button>
</main>
<script>
(function () {
  var box = document.getElementById("conteudo");
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  /* "qua., 02/12 às 07:00" vira o dia e a hora, para a hora ser o maior elemento. */
  function partes(when) {
    var i = when.lastIndexOf(" às ");
    return i < 0 ? { dia: when, hora: "" } : { dia: when.slice(0, i), hora: when.slice(i + 4) };
  }
  var data = null;
  try { data = JSON.parse(localStorage.getItem(${JSON.stringify(OFFLINE_KEY)}) || "null"); } catch (e) {}
  if (!data || !data.flights || !data.flights.length) {
    box.appendChild(el("p", "muted", "Nada guardado ainda. Abra o app com internet uma vez e os próximos voos ficam disponíveis aqui."));
    return;
  }
  var f = data.flights[0];
  var p = partes(f.when);
  var bloco = el("section", "bloco");
  bloco.setAttribute("aria-label", "Próximo voo");
  bloco.appendChild(el("span", "rotulo", "Próximo voo"));
  var linha = el("div", "linha");
  linha.appendChild(el("span", "hora", p.hora));
  linha.appendChild(el("span", "rota", f.origin + " → " + f.destination));
  bloco.appendChild(linha);
  bloco.appendChild(el("span", "medio", p.dia + (f.arrives ? ", chega " + f.arrives : "")));
  bloco.appendChild(el("span", "muted", [f.airline, f.flightNumber, f.airport].filter(Boolean).join(", ")));
  if (f.locator) {
    var loc = el("div", "loc");
    loc.appendChild(el("span", null, "Localizador"));
    loc.appendChild(el("b", null, f.locator));
    bloco.appendChild(loc);
  }
  box.appendChild(bloco);
  if (data.flights.length > 1) {
    box.appendChild(el("h2", null, "Depois"));
    var ul = el("ul");
    ul.setAttribute("aria-label", "Depois");
    for (var i = 1; i < data.flights.length; i++) {
      var g = data.flights[i];
      var q = partes(g.when);
      var li = el("li");
      li.appendChild(el("span", "dia", q.dia));
      li.appendChild(el("span", "hora-p", q.hora));
      li.appendChild(el("span", "rota-p", g.origin + " → " + g.destination));
      li.appendChild(el("span", "apoio", [g.airline, g.flightNumber, g.locator ? "localizador " + g.locator : null].filter(Boolean).join(", ")));
      ul.appendChild(li);
    }
    box.appendChild(ul);
  }
  var saved = new Date(data.savedAt);
  box.appendChild(el("p", "muted", "Guardado em " + saved.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) + ". Confira mudanças de horário quando tiver conexão."));
})();
</script>
</body>
</html>`;

export function GET() {
  return new Response(HTML, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      // O service worker guarda esta página; o navegador sempre busca a versão nova online.
      "cache-control": "no-cache",
    },
  });
}
