import { describe, expect, it } from "vitest";
import { authErrorFromParams, friendlyAuthError, parseAuthHash } from "./parse-auth-hash";

describe("parseAuthHash", () => {
  it("extrai a descrição do erro", () => {
    expect(
      parseAuthHash(
        "#error=server_error&error_code=unexpected_failure&error_description=Database+error+saving+new+user",
      ),
    ).toEqual({ type: "error", message: "Database error saving new user" });
  });

  it("usa o código quando não há descrição", () => {
    expect(parseAuthHash("#error=access_denied")).toEqual({
      type: "error",
      message: "access_denied",
    });
  });

  it("reconhece tokens do fluxo implícito", () => {
    expect(parseAuthHash("#access_token=a&refresh_token=b&token_type=bearer")).toEqual({
      type: "session",
      accessToken: "a",
      refreshToken: "b",
    });
  });

  it("devolve none para fragmento vazio", () => {
    expect(parseAuthHash("")).toEqual({ type: "none" });
    expect(parseAuthHash("#")).toEqual({ type: "none" });
  });

  it("decodifica mensagens duplamente codificadas", () => {
    expect(
      parseAuthHash("#error_description=Unable+to+exchange+external+code%253A+4%252F0A"),
    ).toEqual({
      type: "error",
      message: "Unable to exchange external code: 4/0A",
    });
  });

  it("traduz erros conhecidos", () => {
    expect(friendlyAuthError("Unable to exchange external code: 4/0A")).toMatch(/Client Secret/);
    expect(friendlyAuthError("outra coisa")).toBe("outra coisa");
  });
});

describe("friendlyAuthError", () => {
  it("explica o cadastro fechado (conta Google nova)", () => {
    const msg = parseAuthHash(
      "#error=access_denied&error_code=signup_disabled&error_description=Signups+not+allowed+for+this+instance",
    );
    expect(msg.type).toBe("error");
    expect(friendlyAuthError(msg.type === "error" ? msg.message : "")).toMatch(/^Cadastro fechado/);
  });
});

// B14: o erro de login aparecia cru ("Não foi possível entrar: access_denied").
describe("erros de login em português", () => {
  const CANCELOU =
    "Você cancelou a entrada ou não deu permissão no Google. Toque em “Entrar com Google” para tentar de novo.";

  it("access_denied vira frase em português", () => {
    expect(friendlyAuthError("access_denied")).toBe(CANCELOU);
    expect(friendlyAuthError(" Access_Denied ")).toBe(CANCELOU);
  });

  it("access_denied que chega no fragmento (#) também vira a frase", () => {
    const erro = parseAuthHash("#error=access_denied");
    expect(erro.type).toBe("error");
    expect(friendlyAuthError(erro.type === "error" ? erro.message : "")).toBe(CANCELOU);
  });

  it("descrição vazia não esconde o código do erro", () => {
    expect(parseAuthHash("#error=access_denied&error_description=")).toEqual({
      type: "error",
      message: "access_denied",
    });
  });

  it("cadastro fechado também chega como access_denied, mas a descrição manda", () => {
    const erro = parseAuthHash(
      "#error=access_denied&error_code=signup_disabled&error_description=Signups+not+allowed+for+this+instance",
    );
    expect(friendlyAuthError(erro.type === "error" ? erro.message : "")).toMatch(
      /^Cadastro fechado/,
    );
  });

  it("erro que o app não conhece continua como veio, para dar para investigar", () => {
    expect(friendlyAuthError("redirect_uri_mismatch")).toBe("redirect_uri_mismatch");
    expect(friendlyAuthError("User is banned")).toBe("User is banned");
    expect(friendlyAuthError("acesso access_denied no meio")).toBe("acesso access_denied no meio");
  });
});

describe("authErrorFromParams: o erro que o Supabase devolve no endereço", () => {
  const de = (texto: string) => authErrorFromParams(new URLSearchParams(texto));

  it("usa a descrição quando ela existe", () => {
    expect(de("error=server_error&error_description=Database+error+saving+new+user")).toBe(
      "Database error saving new user",
    );
  });

  it("sem descrição, ou com descrição vazia, usa o código", () => {
    expect(de("error=access_denied")).toBe("access_denied");
    expect(de("error=access_denied&error_description=")).toBe("access_denied");
    expect(de("error=access_denied&error_description=+")).toBe("access_denied");
  });

  it("sem erro devolve null", () => {
    expect(de("code=abc&next=%2Fapp")).toBeNull();
    expect(de("error=&error_description=")).toBeNull();
  });
});
