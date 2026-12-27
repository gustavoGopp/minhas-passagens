import { describe, expect, it } from "vitest";
import { ENDERECOS_ANTIGOS, nomeDaTela, TELAS } from "./enderecos";

const ID = "11111111-2222-4333-8444-555555555555";
/** O que o Next faz com a lista: o primeiro que casa manda. */
const destino = (caminho: string): string | null => {
  for (const { source, destination } of ENDERECOS_ANTIGOS) {
    const nomes: string[] = [];
    const re = source.replace(/:(\w+)(\([^)]*\))?/g, (_, nome, forma) => {
      nomes.push(nome);
      return forma ?? "([^/]+)";
    });
    const m = new RegExp(`^${re}$`).exec(caminho);
    if (m) return nomes.reduce((d, nome, i) => d.replace(`:${nome}`, m[i + 1]), destination);
  }
  return null;
};

describe("endereços antigos", () => {
  it.each([
    ["/app/semanas", "/app/viagens"],
    ["/app/compras", "/app/viagens"],
    ["/app/monitor", "/app/viagens"],
    ["/app/passagens", "/app/viagens"],
    ["/app/calendario", "/app/viagens?ver=mes"],
    ["/app/calendario/celular", "/app/ajustes?ver=calendario"],
    ["/app/avisos", "/app"],
    ["/app/gastos", "/app/dinheiro?ver=gastos"],
    ["/app/creditos", "/app/dinheiro?ver=creditos"],
    ["/app/conta", "/app/ajustes"],
    ["/app/perfil", "/app/ajustes?ver=voce"],
    ["/app/notificacoes", "/app/ajustes?ver=avisos"],
    ["/app/integracoes", "/app/ajustes?ver=chaves"],
    ["/app/passagens/nova", "/app/nova"],
    ["/app/passagens/importar", "/app/nova?jeito=gmail"],
    ["/app/passagens/onibus", "/app/nova?jeito=onibus"],
    ["/app/monitor/novo", "/app/nova?jeito=quero"],
    ["/app/monitor/piloto", "/app/viagens"],
    [`/app/monitor/${ID}`, `/app/trecho/${ID}`],
    [`/app/monitor/${ID}/editar`, `/app/trecho/${ID}?editar=1`],
    [`/app/passagens/${ID}/editar`, `/app/passagens/${ID}?editar=1`],
    [`/app/passagens/${ID}/ajuda`, `/app/passagens/${ID}?ajuda=1`],
  ])("%s leva a %s", (antigo, novo) => expect(destino(antigo)).toBe(novo));

  it("a passagem continua no mesmo endereço, e nenhum destino é um endereço antigo", () => {
    expect(destino(`/app/passagens/${ID}`)).toBeNull();
    for (const { destination } of ENDERECOS_ANTIGOS)
      expect(destino(destination.split("?")[0].replace(":id", ID))).toBeNull();
  });
});

describe("nome da tela para a contagem", () => {
  it("são dez, mais as duas de Pessoas, e o nome nunca leva o que havia nela", () => {
    expect(TELAS).toHaveLength(12);
    const vistas = [
      "/app",
      "/app/viagens",
      "/app/dinheiro",
      `/app/passagens/${ID}`,
      "/app/trecho/ida-2027-01-10",
      "/app/comprar",
      "/app/nova",
      "/app/ajustes",
      "/app/ajustes/rotina",
      "/app/conferir",
      "/app/pessoas",
      `/app/pessoas/${ID}`,
    ].map(nomeDaTela);
    expect(vistas).toEqual([...TELAS]);
    for (const nome of TELAS) expect(nome).toMatch(/^[a-z-]{2,30}$/);
  });
  it("fora do app ou endereço desconhecido não conta", () => {
    expect(["/", "/login", "/app/xyz", "/app/passagens"].map(nomeDaTela)).toEqual([
      null,
      null,
      null,
      null,
    ]);
  });
});
