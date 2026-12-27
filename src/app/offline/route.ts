import { cartaoValido, PREFIXO_DO_CARTAO } from "@/lib/cartao-de-embarque";
import { capaEm, textoGuardado } from "@/lib/dia-do-voo/capa";
import { CENAS, LUZES } from "@/lib/dia-do-voo/ceu";
import { OFFLINE_KEY } from "@/lib/offline";

/**
 * Página aberta pelo service worker quando não há internet. É autossuficiente
 * (sem React nem arquivos externos), porque offline nada mais pode ser baixado.
 * Lê do próprio aparelho os próximos voos guardados pelo app (localStorage) e
 * monta a tela com textContent (os dados nunca viram HTML; só o desenho do céu, que é
 * texto fixo do app). No dia do voo, mostra a mesma tela do Início
 * (src/app/(app)/app/_inicio/capa-do-dia.tsx), decidida pela mesma função. Mudou esta
 * página? Troque também o nome do cache em public/sw.js, para os aparelhos a baixarem.
 */
/** Valor do app escrito dentro do script, sem poder fechar a etiqueta. */
const noScript = (v: unknown) => JSON.stringify(v).replaceAll("<", "\\u003c");

const HTML = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#101b28">
<title>Sem conexão · Minhas Passagens</title>
<style>
  /* Visual "Janela" (docs/DESIGN.md), com as cores de src/app/globals.css repetidas aqui porque offline nada mais carrega. */
  :root { color-scheme:light; --bg:#edf2f7; --fg:#101b28; --muted:#4b596a; --medio:#2f3c4c; --card:#fff; --line:#dbe2ea; --forte:#7e8b99; --faixa:#e8ecf1; --botao:#101b28; --sobre:#fff; --foco:#101b28; }
  @media (prefers-color-scheme: dark) {
    :root { color-scheme:dark; --bg:#0e141b; --fg:#eaf0f5; --muted:#a7b4c1; --medio:#c9d3dd; --card:#172029; --line:#2c3945; --forte:#6b7a8a; --faixa:#1d2833; --botao:#eaf0f5; --sobre:#0e141b; --foco:#ffcb1f; }
  }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--fg); font:16px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; }
  main { max-width: 640px; margin: 0 auto; padding: 24px 16px 48px; display:flex; flex-direction:column; gap:16px; }
  .banner { background:var(--faixa); border-radius:12px; padding:12px 14px; margin:0; font-weight:600; }
  h1 { font-size:24px; margin:0; }
  #lista, #conteudo, #cartoes { display:flex; flex-direction:column; gap:16px; }
  .muted { color:var(--muted); font-size:14px; margin:0; }
  .medio { color:var(--medio); }
  .bloco { background:var(--card); border-radius:20px; padding:16px; display:flex; flex-direction:column; gap:6px; }
  .rotulo { color:var(--muted); font-weight:600; }
  .linha { display:flex; flex-wrap:wrap; align-items:baseline; column-gap:16px; }
  .hora { font-size:48px; font-weight:600; line-height:1.05; font-variant-numeric:tabular-nums; }
  .rota { font-size:24px; font-weight:600; }
  .loc { display:flex; align-items:baseline; gap:8px; color:var(--muted); font-size:14px; padding-top:6px; }
  .loc b { color:var(--fg); font-size:20px; letter-spacing:.12em; }
  h2 { font-size:20px; margin:8px 0 -6px; }
  ul { list-style:none; margin:0; padding:0 16px; background:var(--card); border-radius:20px; }
  li { padding:10px 0; border-top:1px solid var(--line); display:grid; grid-template-columns:6.5rem 4rem minmax(0,1fr); column-gap:12px; align-items:baseline; }
  li:first-child { border-top:0; }
  .dia { color:var(--muted); font-size:14px; }
  .hora-p { font-size:22px; font-weight:600; font-variant-numeric:tabular-nums; }
  .rota-p { font-weight:600; font-size:18px; }
  .apoio { grid-column:3; color:var(--muted); font-size:14px; }
  button { align-self:flex-start; min-height:44px; font:600 16px system-ui, sans-serif; color:var(--sobre); background:var(--botao); border:0; border-radius:14px; padding:0 16px; }
  button.discreto { color:var(--muted); background:transparent; border:1px solid var(--forte); }
  [hidden] { display:none !important; }
  .ceu { height:28vh; height:28svh; min-height:160px; margin:-24px -16px 0; overflow:hidden; }
  .capa { display:flex; flex-direction:column; gap:16px; }
  .capa h1 { font-size:18px; font-weight:400; color:var(--muted); }
  .capa p { margin:0; }
  .capa .diferente { font-size:34px; font-weight:700; line-height:1.15; padding-bottom:8px; text-wrap:balance; }
  .capa .enorme { font-size:104px; font-weight:700; line-height:1; letter-spacing:-.03em; font-variant-numeric:tabular-nums; margin-left:-4px; }
  .capa .diferente ~ .enorme { font-size:72px; }
  .capa .rota { font-size:28px; }
  .capa .codigo { font-size:34px; font-weight:600; letter-spacing:.12em; overflow-wrap:anywhere; }
  .capa .ponto { font-size:22px; font-weight:600; }
  .capa .aviso { background:var(--card); border:1px solid var(--forte); border-radius:12px; padding:12px; font-weight:600; }
  .capa .junto { display:flex; flex-wrap:wrap; align-items:center; gap:4px 12px; }
  .cartao { max-width:none; max-height:none; width:100vw; height:100vh; height:100dvh; margin:0; border:0; padding:16px; background:var(--card); color:var(--fg); }
  .cartao img { display:block; width:100%; max-width:512px; margin:16px auto; }
  button:focus-visible { outline:2px solid var(--foco); outline-offset:2px; }
</style>
</head>
<body>
<main>
  <div id="capa" class="capa" hidden></div>
  <div id="lista">
    <p class="banner" role="status">Sem conexão. Mostrando o que ficou guardado neste aparelho.</p>
    <h1>Seus próximos voos</h1>
    <div id="conteudo"></div>
  </div>
  <div id="cartoes" hidden></div>
  <button type="button" class="discreto" onclick="location.reload()">Tentar de novo</button>
</main>
<script>
(function () {
  var CENAS = ${noScript(CENAS)};
  var LUZES = ${noScript(LUZES)};
  var capaEm = ${capaEm.toString()};
  var cartaoValido = ${cartaoValido.toString()};
  var textoGuardado = ${textoGuardado.toString()};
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
  var todos = data && Array.isArray(data.flights) ? data.flights.filter(function (f) { return f && typeof f.when === "string"; }) : [];
  var salvoEm = data ? Date.parse(data.savedAt) : 0;

  /* Os cartões de embarque guardados neste aparelho: valem até o dia seguinte ao voo, mesmo
     que o voo atrase e já tenha saído da tela. O vencido sai do aparelho aqui também. */
  function porCartoes() {
    var alvo = document.getElementById("cartoes");
    var prefixo = ${JSON.stringify(PREFIXO_DO_CARTAO)};
    var cartoes = [];
    try {
      Object.keys(localStorage).forEach(function (k) {
        if (k.indexOf(prefixo) !== 0) return;
        var c = cartaoValido(localStorage.getItem(k), Date.now());
        if (c) cartoes.push(c); else localStorage.removeItem(k);
      });
    } catch (e) {}
    cartoes.sort(function (a, b) { return a.apaga - b.apaga || (a.rotulo < b.rotulo ? -1 : 1); });
    alvo.textContent = "";
    alvo.hidden = !cartoes.length;
    cartoes.forEach(function (c) {
      var qual = cartoes.length > 1 ? ": " + c.rotulo : "";
      var janela = el("dialog", "cartao");
      janela.setAttribute("aria-label", "Cartão de embarque" + qual);
      var fechar = el("button", null, "Fechar");
      fechar.type = "button";
      fechar.onclick = function () { janela.close(); };
      var img = el("img");
      img.alt = "Cartão de embarque que você guardou";
      img.src = c.imagem;
      janela.appendChild(fechar);
      janela.appendChild(img);
      var abrir = el("button", null, "Abrir cartão de embarque" + qual);
      abrir.type = "button";
      abrir.onclick = function () { janela.showModal(); };
      alvo.appendChild(abrir);
      alvo.appendChild(janela);
    });
  }

  /* A tela do dia do voo, na mesma ordem da do Início. */
  function desenharCapa(c) {
    var v = c.voo;
    var alvo = document.getElementById("capa");
    alvo.textContent = "";
    var ceu = el("div", "ceu");
    ceu.setAttribute("aria-hidden", "true");
    var cores = LUZES[v.ceu.luz] || {};
    for (var nome in cores) ceu.style.setProperty("--" + nome, cores[nome]);
    ceu.style.setProperty("--sol-x", Number(v.ceu.x) + "px");
    ceu.style.setProperty("--sol-y", Number(v.ceu.y) + "px");
    ceu.innerHTML = CENAS[v.ceu.cena] || "";
    alvo.appendChild(ceu);
    var aviso = el("p", "banner", textoGuardado(salvoEm, Date.now()));
    aviso.setAttribute("role", "status");
    alvo.appendChild(aviso);
    var bloco = el("section");
    bloco.setAttribute("aria-label", (v.onibus ? "Ônibus" : "Voo") + " do dia: " + v.de.codigo + " para " + v.para.codigo);
    bloco.appendChild(el("h1", null, c.dia));
    if (v.mudanca) bloco.appendChild(el("p", "aviso", v.mudanca + " Confira quando tiver internet."));
    c.diferente.forEach(function (d) { bloco.appendChild(el("p", "diferente", d)); });
    bloco.appendChild(el("p", "enorme", v.hora));
    var rota = el("p", "linha");
    rota.appendChild(el("span", "rota", v.de.codigo + " → " + v.para.codigo));
    if (v.quem) rota.appendChild(el("span", "medio", v.quem));
    bloco.appendChild(rota);
    var chega = v.chegada && !c.saiu ? "chega " + v.chegada : null;
    if (v.onibus) {
      bloco.appendChild(el("p", "muted", "Embarque"));
      bloco.appendChild(el("p", "ponto", v.embarque || v.de.codigo));
      bloco.appendChild(el("p", "medio", ["Desembarque: " + (v.desembarque || v.para.codigo), chega].filter(Boolean).join(", ")));
    } else {
      bloco.appendChild(el("p", "medio", [v.de.nome + " para " + v.para.nome, chega].filter(Boolean).join(", ")));
    }
    if (c.previsto) bloco.appendChild(el("p", "ponto", c.previsto));
    alvo.appendChild(bloco);
    if (v.localizador) {
      var loc = el("div");
      loc.appendChild(el("p", "muted", v.onibus ? "Reserva" : "Localizador"));
      var junto = el("p", "junto");
      junto.appendChild(el("b", "codigo", v.localizador));
      if (navigator.clipboard) {
        var copiar = el("button", "discreto", "Copiar");
        copiar.type = "button";
        copiar.onclick = function () {
          navigator.clipboard.writeText(v.localizador).then(function () { copiar.textContent = "Copiado"; }, function () {});
        };
        junto.appendChild(copiar);
      }
      loc.appendChild(junto);
      alvo.appendChild(loc);
    }
    var checkin = { feito: "Check-in feito.", aberto: "Check-in aberto. Precisa de internet.", encerrado: "Check-in encerrado." }[c.checkin];
    if (checkin && !c.saiu) alvo.appendChild(el("p", null, checkin));
    if (c.igual) alvo.appendChild(el("p", null, c.igual));
    alvo.appendChild(el("p", "muted", v.onibus ? "Horário da passagem. Confirme na rodoviária." : "Horário da passagem. Confirme no painel do aeroporto."));
    if (c.depois.length) {
      var ul = el("ul");
      ul.setAttribute("aria-label", "Também neste dia");
      c.depois.forEach(function (d) {
        var li = el("li");
        li.appendChild(el("span", "dia", d.outroDia || (d.sai === v.sai ? "Também" : "Depois")));
        li.appendChild(el("span", "hora-p", d.hora));
        li.appendChild(el("span", "rota-p", d.de.codigo + " → " + d.para.codigo));
        li.appendChild(el("span", "apoio", [d.quem, d.localizador ? "localizador " + d.localizador : null, d.situacao === "aberto" ? "check-in aberto" : null].filter(Boolean).join(", ")));
        ul.appendChild(li);
      });
      alvo.appendChild(ul);
    }
  }

  var desenhado = null;
  function mostrar() {
    /* Cartão aberto na fila: nada muda por baixo dele. */
    if (document.querySelector("dialog[open]")) return;
    var agora = Date.now();
    var capa = null;
    try { capa = capaEm(todos.map(function (f) { return f.voo; }).filter(Boolean), agora); } catch (e) {}
    /* Voo que já chegou sai da lista; o que foi guardado sem os instantes fica. */
    var voos = todos.filter(function (f) { return !f.voo || f.voo.chega > agora; });
    var agoraNaTela = JSON.stringify([capa, voos.length, new Date(agora).toDateString()]);
    if (agoraNaTela === desenhado) return;
    desenhado = agoraNaTela;
    porCartoes();
    document.getElementById("capa").hidden = !capa;
    document.getElementById("lista").hidden = Boolean(capa);
    if (!capa) return desenharLista(voos);
    /* Guardado por outra versão do app: se a tela do voo não der, a lista dá. */
    try { desenharCapa(capa); } catch (e) {
      document.getElementById("capa").hidden = true;
      document.getElementById("lista").hidden = false;
      desenharLista(voos);
    }
  }

  function desenharLista(voos) {
    box.textContent = "";
    if (!voos.length) {
      box.appendChild(el("p", "muted", todos.length
        ? "Os voos guardados neste aparelho já passaram. Abra o app com internet para ver os próximos."
        : "Nada guardado ainda. Abra o app com internet uma vez e os próximos voos ficam disponíveis aqui."));
      return;
    }
    var f = voos[0];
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
    if (voos.length > 1) {
      box.appendChild(el("h2", null, "Depois"));
      var ul = el("ul");
      ul.setAttribute("aria-label", "Depois");
      for (var i = 1; i < voos.length; i++) {
        var g = voos[i];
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
    var saved = new Date(salvoEm);
    box.appendChild(el("p", "muted", "Guardado em " + saved.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) + ". Confira mudanças de horário quando tiver conexão."));
  }

  mostrar();
  /* A tela vira sozinha (saída, chegada), também ao voltar para o app. */
  setInterval(mostrar, 30000);
  document.addEventListener("visibilitychange", mostrar);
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
