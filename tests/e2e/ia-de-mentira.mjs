// A IA de mentira dos testes de ponta a ponta: responde no formato da API da Anthropic com
// uma resposta pronta por frase: um registro (ferramenta) ou um texto com os cartões a
// mostrar. Prova o caminho do app, não a leitura do modelo.
import { createServer } from "node:http";

const NADA = {
  palavras: "",
  viagens: [],
  semanas: [],
  monitores: [],
  valor: null,
  milhas: null,
  companhia: "nao_dita",
  localizador: "",
  vendedor: "",
  comprados: [],
  de_outro_jeito: false,
  proibido: "nenhum",
};

/** "seg 11/01/2027" → "2027-01-11". */
const iso = (dia) => dia.slice(4).split("/").reverse().join("-");

/** Os pedidos de um plano, cada um com as palavras que o pedem. */
function plano(frase, contexto) {
  const [semanas, uso, resto] = frase.split(", ");
  const livres = contexto.semanas.filter((s) => /^falta/.test(s.ida) && /^falta/.test(s.volta));
  const voltas = contexto.viagens.filter((v) => v.rota === "CGH para SDU").map((v) => v.codigo);
  return [
    {
      ...NADA,
      acao: "nao_viajo",
      palavras: semanas,
      semanas: livres.slice(0, 2).map((s) => s.codigo),
    },
    { ...NADA, acao: "nao_vou_usar", palavras: uso, viagens: voltas },
    /compra/.test(resto)
      ? {
          ...NADA,
          acao: "nao_faco",
          palavras: resto,
          proibido: "comprar",
          semanas: [`${livres[2].codigo}.volta`],
        }
      : { ...NADA, acao: "preco_alvo", palavras: resto, monitores: ["m1", "m2"], valor: 250 },
  ];
}

const diz = (texto, mostrar = []) => ({ texto, mostrar, tela: "nenhuma" });

function responder({ frase, conversa, contexto }) {
  if (/^Não viajo em duas semanas/.test(frase)) return plano(frase, contexto);
  if (/^Não viajo/.test(frase)) {
    // A primeira semana com os dois trechos por comprar.
    const s = contexto.semanas.find((x) => /^falta/.test(x.ida) && /^falta/.test(x.volta));
    return { ...NADA, acao: "nao_viajo", semanas: [s.codigo] };
  }
  if (/próximo voo/.test(frase)) return diz("Este:", ["v1"]);
  const falta = (s) => /^falta/.test(s.ida) && /^falta/.test(s.volta);
  if (/^O que falta/.test(frase))
    return diz("Faltam a ida e a volta.", [contexto.semanas.find(falta).codigo]);
  // Só a conversa diz do que ela fala.
  if (/^E a outra/.test(frase) && /O que falta/.test(conversa.at(-1)?.pessoa))
    return diz("Também faltam as duas.", [contexto.semanas.filter(falta)[1].codigo]);
  if (/^Cancelei/.test(frase)) return { ...NADA, acao: "cancelei", viagens: ["v1"] };
  if (/^Cancelaram/.test(frase)) return { ...NADA, acao: "cancelaram_voo", viagens: ["v1"] };
  if (/^Comprei ônibus/.test(frase))
    return {
      ...NADA,
      acao: "comprei",
      companhia: "BUS",
      vendedor: "Buser",
      valor: 120,
      comprados: [
        {
          origem: "SDU",
          destino: "CGH",
          partida: `${iso(contexto.calendario[10])}T18:00`,
          chegada: "",
          numero: "",
        },
      ],
    };
  if (/^Avisa/.test(frase)) return { ...NADA, acao: "preco_alvo", monitores: ["m2"], valor: 250 };
  return diz("Não entendi. Pode dizer de outro jeito?");
}

createServer((req, res) => {
  let corpo = "";
  req.on("data", (p) => (corpo += p));
  req.on("end", () => {
    if (req.method !== "POST") return res.end("ok");
    const pedido = JSON.parse(corpo);
    const [contexto, fala] = pedido.messages[0].content.map((b) => JSON.parse(b.text));
    const r = responder({ ...contexto, ...fala });
    const registro = Array.isArray(r) || "acao" in r;
    res.setHeader("content-type", "application/json");
    res.end(
      JSON.stringify({
        id: "msg_teste",
        type: "message",
        role: "assistant",
        model: pedido.model,
        content: [
          registro
            ? { type: "tool_use", id: "uso", name: "registrar", input: { pedidos: [r].flat() } }
            : { type: "text", text: JSON.stringify(r) },
        ],
        stop_reason: registro ? "tool_use" : "end_turn",
        stop_sequence: null,
        usage: { input_tokens: 3000, output_tokens: 200 },
      }),
    );
  });
}).listen(Number(process.argv[2]), "127.0.0.1");
