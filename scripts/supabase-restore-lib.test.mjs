import { describe, expect, it } from "vitest";
import { restaurar } from "./supabase-restore-lib.mjs";

const tabela = (name, rows) => ({
  label: `public.${name}`,
  schema: "public",
  name,
  rows,
  info: { columns: ["id"], pk: ["id"] },
});

const TABELAS = [
  tabela("profiles", [{ id: 1 }]),
  tabela("bookings", [{ id: 2 }]),
  tabela("flights", [{ id: 3 }]),
];

// Banco falso: guarda cada consulta e falha quando `falhar` disser.
function bancoFalso(falhar = () => false) {
  const consultas = [];
  const query = async (sql) => {
    consultas.push(sql);
    if (falhar(sql, consultas.length)) throw new Error("ERROR: falhou de propósito");
    return [];
  };
  return { query, consultas };
}

const mudo = { log: () => {}, erro: () => {} };

describe("restauração do backup", () => {
  it("simula tudo numa transação só, pais antes dos filhos, e desfaz no fim", async () => {
    const banco = bancoFalso();
    const r = await restaurar({ tabelas: TABELAS, query: banco.query, simular: true, ...mudo });
    expect(r.ok).toBe(true);
    expect(banco.consultas).toHaveLength(1);
    const sql = banco.consultas[0];
    expect(sql.startsWith("begin;")).toBe(true);
    expect(sql.trimEnd().endsWith("rollback;")).toBe(true);
    expect(sql.indexOf('"profiles"')).toBeLessThan(sql.indexOf('"bookings"'));
    expect(sql.indexOf('"bookings"')).toBeLessThan(sql.indexOf('"flights"'));
  });

  it("de verdade: simula antes; se a simulação falha, nada é gravado", async () => {
    const banco = bancoFalso((sql) => sql.startsWith("begin;"));
    const r = await restaurar({ tabelas: TABELAS, query: banco.query, simular: false, ...mudo });
    expect(r.ok).toBe(false);
    expect(r.restauradas).toEqual([]);
    expect(r.faltaram).toEqual(["public.profiles", "public.bookings", "public.flights"]);
    expect(banco.consultas).toHaveLength(1);
  });

  it("de verdade: se uma tabela falha no meio, para e lista as que faltaram", async () => {
    const banco = bancoFalso((sql) => !sql.startsWith("begin;") && sql.includes('"bookings"'));
    const r = await restaurar({ tabelas: TABELAS, query: banco.query, simular: false, ...mudo });
    expect(r.ok).toBe(false);
    expect(r.restauradas).toEqual(["public.profiles"]);
    expect(r.faltaram).toEqual(["public.bookings", "public.flights"]);
    // simulação + profiles + bookings (que falhou); flights nem é tentada
    expect(banco.consultas).toHaveLength(3);
    expect(banco.consultas.some((s) => !s.startsWith("begin;") && s.includes('"flights"'))).toBe(
      false,
    );
  });

  it("de verdade e sem erro: grava cada tabela depois da simulação", async () => {
    const banco = bancoFalso();
    const r = await restaurar({ tabelas: TABELAS, query: banco.query, simular: false, ...mudo });
    expect(r).toMatchObject({ ok: true, faltaram: [] });
    expect(r.restauradas).toHaveLength(3);
    expect(banco.consultas).toHaveLength(4);
  });

  it("tabela vazia não gera consulta", async () => {
    const banco = bancoFalso();
    const r = await restaurar({
      tabelas: [tabela("profiles", [])],
      query: banco.query,
      simular: false,
      ...mudo,
    });
    expect(r.ok).toBe(true);
    expect(banco.consultas).toHaveLength(0);
  });
});
