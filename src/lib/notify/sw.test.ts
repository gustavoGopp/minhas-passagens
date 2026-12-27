// O service worker de verdade (public/sw.js) com um navegador de mentira: os botões do aviso.
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

type Ouvinte = (e: Record<string, unknown>) => void;

function navegador(abertas: { focus: () => void; navigate: (url: string) => void }[] = []) {
  const ouvintes = new Map<string, Ouvinte>();
  const showNotification = vi.fn();
  const openWindow = vi.fn();
  runInNewContext(readFileSync("public/sw.js", "utf8"), {
    URL,
    self: {
      addEventListener: (nome: string, f: Ouvinte) => ouvintes.set(nome, f),
      location: { origin: "https://app.exemplo" },
      registration: { showNotification },
      clients: { openWindow, matchAll: async () => abertas },
    },
  });
  const receber = (dados: object) => {
    ouvintes.get("push")!({ data: { json: () => dados }, waitUntil: () => undefined });
    const [titulo, opcoes] = showNotification.mock.lastCall!;
    return { titulo, ...opcoes };
  };
  const tocar = async (data: unknown, action = "") => {
    const esperas: unknown[] = [];
    ouvintes.get("notificationclick")!({
      action,
      notification: { close: () => undefined, data },
      waitUntil: (p: unknown) => esperas.push(p),
    });
    await Promise.all(esperas);
  };
  return { receber, tocar, openWindow };
}

const AVISO = {
  title: "Falta a ida",
  body: "Faltam 7 dias.",
  url: "/app/semanas?dia=2027-02-14",
  botoes: [
    { rotulo: "Ver o voo", href: "https://app.exemplo/app/comprar?dia=1" },
    { rotulo: "Não viajo", href: "/app/semanas?dia=2027-02-14" },
    { rotulo: "Terceiro", href: "/app" },
  ],
};

describe("botões do aviso no celular", () => {
  it("mostra até dois botões, com o texto de cada um", () => {
    const n = navegador().receber(AVISO);
    expect(n.titulo).toBe("Falta a ida");
    expect(n.actions.map((a: { title: string }) => a.title)).toEqual(["Ver o voo", "Não viajo"]);
  });

  it("cada botão abre a sua tela, e o toque no aviso abre a do aviso", async () => {
    const sw = navegador();
    const { data } = sw.receber(AVISO);
    await sw.tocar(data, "botao-1");
    await sw.tocar(data, "botao-0");
    await sw.tocar(data);
    expect(sw.openWindow.mock.calls.flat()).toEqual([
      "https://app.exemplo/app/semanas?dia=2027-02-14",
      "https://app.exemplo/app/comprar?dia=1",
      "https://app.exemplo/app/semanas?dia=2027-02-14",
    ]);
  });

  it("site de fora abre em outra aba, sem trocar a do app que já está aberta", async () => {
    const aba = { focus: vi.fn(), navigate: vi.fn() };
    const sw = navegador([aba]);
    const { data } = sw.receber({
      ...AVISO,
      botoes: [{ rotulo: "Fazer check-in", href: "https://www.voegol.com.br/check-in" }],
    });
    await sw.tocar(data, "botao-0");
    expect(sw.openWindow).toHaveBeenCalledWith("https://www.voegol.com.br/check-in");
    expect(aba.navigate).not.toHaveBeenCalled();
    await sw.tocar(data);
    expect(aba.navigate).toHaveBeenCalledOnce();
  });

  it("endereço estranho não vira botão, e aviso sem botão funciona", () => {
    const { receber } = navegador();
    const ruins = [
      "javascript:alert(1)",
      "http://exemplo.com",
      "//exemplo.com",
      "/\\exemplo.com",
      3,
      null,
    ];
    const n = receber({ ...AVISO, botoes: ruins.map((href) => ({ rotulo: "x", href })) });
    expect(n.actions).toEqual([]);
    expect(receber({ ...AVISO, url: "/\\exemplo.com" }).data.url).toBe("/app");
    expect(receber({ title: "t", body: "b", url: "/app" }).actions).toEqual([]);
  });
});
