import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { bodyDecision, classify, headerDecision } from "./prefilter";
import { cleanText } from "@/lib/extract/text";

// Issue 123 e linhas 6 a 9 da tabela da quarta entrega (aprovada em 23/12/2026).
const PASTA = path.join(process.cwd(), "tests/gabaritos/extracao/casos");
interface Caso {
  id: string;
  entrada: { assunto: string; remetente: string; corpo: string };
  esperado: { reservas: unknown[] };
}
const casos = readdirSync(PASTA).map(
  (nome) => JSON.parse(readFileSync(path.join(PASTA, nome), "utf8")) as Caso,
);
const comPassagem = casos.filter((c) => c.esperado.reservas.length);

const daCompanhia = (subject: string, listUnsubscribe = true) =>
  headerDecision({ from: "Gol <noreply@voegol.com.br>", subject, listUnsubscribe });

describe("pré-filtro: o que não pode ser descartado", () => {
  it("os e-mails com passagem do gabarito passam, mesmo com cabeçalho de lista", () => {
    expect(comPassagem.length).toBeGreaterThanOrEqual(22);
    // O gabarito troca o domínio da companhia por example.com: aqui vale o remetente real.
    const barrados = comPassagem.filter(
      (c) =>
        daCompanhia(c.entrada.assunto) === "skip" ||
        bodyDecision(cleanText(c.entrada.corpo)) === "skip",
    );
    expect(barrados.map((c) => c.id)).toEqual([]);
  });

  it.each([
    "Seu voo foi alterado",
    "Houve uma mudança no seu voo",
    "Mudança de horário",
    "Seu voo foi reprogramado",
    "Reacomodação do seu voo",
    "Importante: novo horário do seu voo",
    "Seu voo mudou",
    "Seu voo foi antecipado",
    "Aviso de atraso do voo LA3000",
    "Alterações na sua viagem",
    "Alteramos o horário do seu voo",
    "Your flight has changed",
    "Seu voo foi alterado: aproveite para escolher outro sem custo",
  ])("linha 6: %s → lido, e classificado como mudança", (assunto) => {
    expect(daCompanhia(assunto)).toBe("candidate");
    expect(classify(assunto, "")).toBe("change");
  });

  it.each([
    "Seu voo foi cancelado",
    "Seus voos foram cancelados",
    "Voos cancelados",
    "Cancelamos o seu voo",
    "Your flight has been cancelled",
  ])("linha 7: %s → lido, e classificado como cancelamento", (assunto) => {
    expect(daCompanhia(assunto)).toBe("candidate");
    expect(classify(assunto, "")).toBe("cancellation");
  });

  it("corpo curto de mudança, só com o localizador, também é lido", () => {
    const corpo = "Localizador: ABC123. Seu voo de 21/01 das 19h passou para 20h30.";
    expect(bodyDecision(corpo)).toBe("skip");
    expect(bodyDecision(corpo, "change")).toBe("candidate");
    expect(bodyDecision("Sem nenhum sinal de viagem.", "change")).toBe("skip");
  });

  it.each([
    "Mude seu voo com desconto",
    "Mudou! Ofertas a partir de R$ 99",
    "Novidades da semana",
    "Promoção: remarcado o fim da Black Friday",
  ])("linha 9: %s → propaganda", (assunto) => {
    expect(daCompanhia(assunto)).toBe("skip");
  });

  it("de quem não é companhia nem agência, só quando o assunto fala de voo ou viagem", () => {
    const de = (subject: string) =>
      headerDecision({ from: "alguem@escritorio.com.br", subject, listUnsubscribe: false });
    expect(de("Mudança de horário da reunião")).toBe("skip");
    expect(de("Presença confirmada")).toBe("skip");
    expect(de("Mudança no seu voo de quinta")).toBe("candidate");
  });
});
