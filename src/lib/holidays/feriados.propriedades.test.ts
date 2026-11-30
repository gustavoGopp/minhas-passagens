import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isRealDate } from "@/lib/trips/time";
import { brazilNationalHolidays } from "./brazil";
import { addDays, diffDays, weekday } from "./dates";
import { easterSunday } from "./easter";

// P28: testes de propriedade dos feriados, para qualquer ano de 1900 a 2199.

const ano = fc.integer({ min: 1900, max: 2199 });

describe("feriados: propriedades", () => {
  it("a Páscoa cai sempre num domingo entre 22/03 e 25/04", () => {
    fc.assert(
      fc.property(ano, (a) => {
        const p = easterSunday(a);
        expect(weekday(p)).toBe(0);
        expect(p >= `${a}-03-22` && p <= `${a}-04-25`).toBe(true);
      }),
      { numRuns: 300 },
    );
  });

  it("todo feriado nacional cai no ano pedido, numa data que existe, sem repetir", () => {
    fc.assert(
      fc.property(ano, (a) => {
        const lista = brazilNationalHolidays(a);
        for (const f of lista) {
          expect(f.date.startsWith(`${a}-`)).toBe(true);
          expect(isRealDate(f.date)).toBe(true);
          expect(f.endDate >= f.date).toBe(true);
        }
        expect(new Set(lista.map((f) => f.key)).size).toBe(lista.length);
      }),
      { numRuns: 300 },
    );
  });

  it("Carnaval na segunda e terça, Paixão na sexta e Corpus Christi na quinta", () => {
    fc.assert(
      fc.property(ano, (a) => {
        const dia = (k: string) => brazilNationalHolidays(a).find((f) => f.key === k)!.date;
        expect(weekday(dia("br:carnaval-segunda"))).toBe(1);
        expect(weekday(dia("br:carnaval-terca"))).toBe(2);
        expect(weekday(dia("br:cinzas"))).toBe(3);
        expect(weekday(dia("br:paixao"))).toBe(5);
        expect(weekday(dia("br:corpus-christi"))).toBe(4);
      }),
      { numRuns: 300 },
    );
  });

  it("somar dias e medir a distância são operações inversas", () => {
    fc.assert(
      fc.property(ano, fc.integer({ min: -800, max: 800 }), (a, n) => {
        const base = easterSunday(a);
        expect(diffDays(base, addDays(base, n))).toBe(n);
      }),
    );
  });
});
