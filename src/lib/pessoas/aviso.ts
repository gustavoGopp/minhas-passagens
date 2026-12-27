/** A mensagem de preço das buscas para outras pessoas (exemplos 4 e 6). Lógica pura. */
import { alertMessage, type PrecosDoMonitor } from "@/lib/prices/alerts";
import { emLista } from "@/lib/prices/formulario";
import { reaisCurtos } from "@/lib/prices/lista";
import { rotaDaBusca } from "./busca";

export interface PrecosDaPessoa extends PrecosDoMonitor {
  para: string;
}

/** Uma busca: o nome, a rota e o preço no título. Várias: uma mensagem só, da mais barata em diante. */
export function avisoDasPessoas(precos: PrecosDaPessoa[]) {
  const itens = precos
    .map((p) => ({
      ...p,
      menor: Math.min(...p.items.map((i) => i.offer.priceCents)),
      titulo: `${p.para}: ${rotaDaBusca(p.rota)}`,
      msg: alertMessage(p.rota, p.items),
    }))
    .sort((a, b) => a.menor - b.menor);
  const [primeiro] = itens;
  if (itens.length === 1)
    return {
      ...primeiro.msg,
      title: `${primeiro.titulo} por ${reaisCurtos(primeiro.menor)}`,
      path: `/app/pessoas/${primeiro.rota.id}`,
      botoes: [],
    };
  const quantos = itens.reduce((n, p) => n + p.items.length, 0);
  const nomes = emLista([...new Set(itens.map((p) => p.para))]);
  return {
    ...primeiro.msg,
    title: `${quantos} preços para ${nomes}, a partir de ${reaisCurtos(primeiro.menor)}`,
    body: itens.map((p) => `${p.titulo}\n${p.msg.body}`).join("\n"),
    path: "/app/pessoas",
    botoes: [{ rotulo: "Ver todos", href: "/app/pessoas" }],
  };
}
