// Restaura um backup já decifrado (diretório com manifest.json).
// Uso: node scripts/supabase-restore.mjs <diretório> [--simular] [--tabelas=a,b]
// Sempre simula tudo antes, numa transação desfeita no fim. --simular para aí.
// Sem --simular, grava tabela por tabela só se a simulação passou; se uma falhar,
// para e lista as que faltaram.
// Em conflito de chave primária, a versão do backup sobrescreve; nada é apagado.
// Só imprime nomes de tabela e contagens.
import { readFileSync } from "node:fs";
import path from "node:path";
import { safeError, tableInfo } from "./supabase-backup-lib.mjs";
import { query } from "./supabase-api.mjs";
import { restaurar } from "./supabase-restore-lib.mjs";

const dir = process.argv[2];
const simular = process.argv.includes("--simular");
const only = process.argv
  .find((a) => a.startsWith("--tabelas="))
  ?.slice(10)
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
if (!dir) throw new Error("Informe o diretório do backup decifrado.");

const manifest = JSON.parse(readFileSync(path.join(dir, "manifest.json"), "utf8"));
console.log(`Backup de ${manifest.created_at}${simular ? " (simulação, nada é gravado)" : ""}`);

// Lê tudo e confere cada tabela no banco antes de qualquer gravação.
const tabelas = [];
let semTabela = 0;
for (const t of manifest.tables) {
  const label = `${t.schema}.${t.name}`;
  if (only?.length && !only.includes(t.name) && !only.includes(label)) continue;
  const rows = JSON.parse(readFileSync(path.join(dir, t.file), "utf8"));
  try {
    const info = rows.length ? await tableInfo(t.schema, t.name) : { columns: [], pk: [] };
    if (rows.length && !info.columns.length) throw new Error("tabela não existe neste banco");
    tabelas.push({ label, schema: t.schema, name: t.name, rows, info });
  } catch (e) {
    semTabela++;
    console.error(`${label}: falhou: ${safeError(e)}`);
  }
}
if (semTabela) {
  console.error(`${semTabela} tabela(s) com falha antes de começar. Nada foi gravado.`);
  process.exit(1);
}

const r = await restaurar({
  tabelas,
  query,
  simular,
  log: (m) => console.log(m),
  erro: (m) => console.error(m),
});
if (!r.ok) process.exit(1);
console.log(simular ? "Simulação concluída sem erros." : "Restauração concluída.");
