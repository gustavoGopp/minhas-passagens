import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { existsInZone, isRealDate, localToUtc, utcToLocal } from "./time";

// P28: testes de propriedade das datas. A referência é a regra do calendário
// escrita aqui de outro jeito (dias de cada mês e ano bissexto), não o código testado.

const bissexto = (a: number) => (a % 4 === 0 && a % 100 !== 0) || a % 400 === 0;
const diasNoMes = (a: number, m: number) =>
  [31, bissexto(a) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];

const dd = (n: number) => String(n).padStart(2, "0");
const iso = (a: number, m: number, d: number) => `${a}-${dd(m)}-${dd(d)}`;

describe("datas: propriedades", () => {
  it("uma data existe exatamente quando o dia cabe no mês (31/02 e 29/02 fora de bissexto não)", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1900, max: 2200 }),
        fc.integer({ min: 1, max: 12 }),
        fc.integer({ min: 1, max: 31 }),
        (a, m, d) => {
          expect(isRealDate(iso(a, m, d))).toBe(d <= diasNoMes(a, m));
        },
      ),
      { numRuns: 1000 },
    );
  });

  it("mês 00 ou 13, dia 00 e formato errado nunca são data", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1900, max: 2200 }), fc.integer({ min: 1, max: 28 }), (a, d) => {
        expect(isRealDate(iso(a, 0, d))).toBe(false);
        expect(isRealDate(iso(a, 13, d))).toBe(false);
        expect(isRealDate(iso(a, 5, 0))).toBe(false);
        expect(isRealDate(`${d}/05/${a}`)).toBe(false);
      }),
    );
  });

  // Horário local de aeroporto: ida e volta para UTC devolve o mesmo horário, em
  // qualquer fuso, sempre que a hora existe (na entrada do horário de verão ela pula).
  const fusos = ["America/Sao_Paulo", "America/Manaus", "America/New_York", "Europe/Lisbon"];
  const local = fc
    .record({
      a: fc.integer({ min: 2015, max: 2035 }),
      m: fc.integer({ min: 1, max: 12 }),
      d: fc.integer({ min: 1, max: 28 }),
      h: fc.integer({ min: 0, max: 23 }),
      min: fc.integer({ min: 0, max: 59 }),
    })
    .map(({ a, m, d, h, min }) => `${iso(a, m, d)}T${dd(h)}:${dd(min)}`);

  it("horário local → UTC → horário local volta igual quando a hora existe no fuso", () => {
    fc.assert(
      fc.property(local, fc.constantFrom(...fusos), (l, fuso) => {
        if (!existsInZone(l, fuso)) return;
        expect(utcToLocal(localToUtc(l, fuso), fuso)).toBe(l);
      }),
      { numRuns: 300 },
    );
  });

  it("em São Paulo (sem horário de verão desde 2019) toda hora existe e fica 3 horas antes do UTC", () => {
    fc.assert(
      fc.property(local, (l) => {
        if (l < "2019-03-01") return;
        expect(existsInZone(l, "America/Sao_Paulo")).toBe(true);
        const utc = Date.parse(localToUtc(l, "America/Sao_Paulo"));
        expect(utc - Date.parse(`${l}:00Z`)).toBe(3 * 3_600_000);
      }),
      { numRuns: 300 },
    );
  });
});
