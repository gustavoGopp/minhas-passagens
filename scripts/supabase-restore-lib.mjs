// Lógica da restauração, separada do script para ser testada com um banco falso.
// Só imprime nomes de tabela e contagens: os registros do GitHub são públicos.
import { randomBytes } from "node:crypto";
import { restoreSql, safeError } from "./supabase-backup-lib.mjs";

const LOTE = 500;

/** SQL de todos os lotes de uma tabela, já com as colunas e a chave lidas do banco. */
function sqlDaTabela(t) {
  const lotes = [];
  for (let i = 0; i < t.rows.length; i += LOTE)
    lotes.push(
      restoreSql(
        { schema: t.schema, name: t.name, ...t.info },
        t.rows.slice(i, i + LOTE),
        `r${randomBytes(6).toString("hex")}`,
      ),
    );
  return lotes;
}

/**
 * Restaura as tabelas na ordem dada (pais antes dos filhos).
 *
 * 1. Simula tudo numa transação só, desfeita no fim: os filhos enxergam os pais que a
 *    própria simulação inseriu, como na restauração de verdade.
 * 2. Na de verdade, só se a simulação passou: grava tabela por tabela. Na primeira
 *    falha, para e diz quais tabelas foram restauradas e quais faltaram.
 */
export async function restaurar({ tabelas, query, simular, log, erro }) {
  const comLinhas = tabelas.filter((t) => t.rows.length);
  for (const t of tabelas) if (!t.rows.length) log(`${t.label}: vazio`);
  const todas = comLinhas.map((t) => t.label);
  if (!comLinhas.length) return { ok: true, restauradas: [], faltaram: [] };

  const sqls = comLinhas.map(sqlDaTabela);
  const simulacao = `begin;\n${sqls.flat().join("\n")}\nrollback;`;
  log(`Simulação num pedido só: ${Math.ceil(Buffer.byteLength(simulacao) / 1024)} KB.`);
  try {
    await query(simulacao);
  } catch (e) {
    erro(`Simulação falhou: ${safeError(e)}`);
    erro("Nada foi gravado.");
    return { ok: false, restauradas: [], faltaram: todas };
  }
  for (const t of comLinhas) log(`${t.label}: ${t.rows.length} linhas validadas`);
  if (simular) return { ok: true, restauradas: [], faltaram: [] };

  const restauradas = [];
  for (const [i, t] of comLinhas.entries()) {
    try {
      for (const sql of sqls[i]) await query(sql);
    } catch (e) {
      const faltaram = todas.slice(i);
      erro(`${t.label}: falhou: ${safeError(e)}`);
      erro(`Restauração parada. Restauradas: ${restauradas.join(", ") || "nenhuma"}.`);
      erro(`Faltaram: ${faltaram.join(", ")}.`);
      return { ok: false, restauradas, faltaram };
    }
    restauradas.push(t.label);
    log(`${t.label}: ${t.rows.length} linhas restauradas`);
  }
  return { ok: true, restauradas, faltaram: [] };
}
