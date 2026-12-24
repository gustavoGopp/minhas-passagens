/** Os trechos marcados com "Não viajo" também não geram aviso de preço. Lógica pura. */
import { datasDaPerna, mesmasCidades, type Trajeto } from "@/lib/prices/resolvidas";
import { leitorDasMarcas, marcasPorSemana, type SemViagem } from "./sem-viagem";
import { voosDoSentido, type Rotina } from "./semanas";

/** Os dias em que a pessoa disse que não viaja nesta rota: sem aviso de preço. */
export function datasSemViagem(input: {
  rotina: Rotina | null;
  /** Só os de passagens ativas. */
  voos: Trajeto[];
  marcas: SemViagem[];
  rota: { origin: string; destination: string };
}): Set<string> {
  const { rotina, marcas, rota } = input;
  const datas = new Set<string>();
  if (!rotina || !marcas.length) return datas;
  const voos = {
    ida: voosDoSentido(rotina.ida, input.voos),
    volta: voosDoSentido(rotina.volta, input.voos),
  };
  const marcado = leitorDasMarcas(rotina, marcas, voos);
  for (const qual of ["ida", "volta"] as const) {
    const s = rotina[qual];
    if (!s || !mesmasCidades(s, rota)) continue;
    for (const dia of marcasPorSemana(s, marcas).keys())
      if (marcado(qual, dia).marcas.length) for (const d of datasDaPerna(s.dias, dia)) datas.add(d);
  }
  return datas;
}
