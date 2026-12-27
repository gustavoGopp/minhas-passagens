// Service worker do Minhas Passagens: recebe push, abre o app ao tocar e, sem
// internet, mostra a página /offline (os próximos voos guardados no aparelho).
// Não guarda páginas com dados no cache: só a página offline e os ícones.
const CACHE = "mp-offline-v5";
const OFFLINE_URL = "/offline";
const PRECACHE = [OFFLINE_URL, "/icons/icon-192.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Navegação: sempre a rede primeiro; se falhar (sem internet), a página offline.
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || req.mode !== "navigate") return;
  event.respondWith(
    fetch(req).catch(() =>
      caches.match(OFFLINE_URL).then((r) => r || new Response("Sem conexão.", { status: 503 })),
    ),
  );
});
/** Tela do app ("/app/…", sem "//" nem "/\\", que levam a outro site) ou endereço https. */
const enderecoCerto = (href) => typeof href === "string" && /^(https:\/\/|\/(?![/\\]))/.test(href);

self.addEventListener("push", (event) => {
  let data = { title: "Minhas Passagens", body: "", url: "/app" };
  try {
    data = { ...data, ...event.data.json() };
  } catch {
    if (event.data) data.body = event.data.text();
  }
  // Os botões do aviso (no Android; no iPhone, o toque abre a tela que tem os mesmos). Só abrem
  // telas do app ou endereços https.
  const botoes = (Array.isArray(data.botoes) ? data.botoes : [])
    .filter((b) => enderecoCerto(b?.href))
    .slice(0, 2);
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      data: { url: enderecoCerto(data.url) ? data.url : "/app", botoes: botoes.map((b) => b.href) },
      actions: botoes.map((b, i) => ({ action: `botao-${i}`, title: b.rotulo })),
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const { url: tela = "/app", botoes = [] } = event.notification.data ?? {};
  const doBotao = botoes[Number(/^botao-(\d)$/.exec(event.action)?.[1])];
  const url = new URL(doBotao ?? tela, self.location.origin);
  // Site de fora abre em outra aba; tela do app usa a que já estiver aberta.
  if (url.origin !== self.location.origin) {
    event.waitUntil(self.clients.openWindow(url.href));
    return;
  }
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if ("focus" in c) {
          c.navigate(url.href);
          return c.focus();
        }
      }
      return self.clients.openWindow(url.href);
    }),
  );
});
