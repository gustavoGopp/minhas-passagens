// A IA de mentira dos testes de ponta a ponta: responde no formato da API da Anthropic com
// uma resposta pronta por frase. Prova o caminho do app, não a leitura do modelo.
import { createServer } from "node:http";

const NADA = {
  acao: "nao_entendi",
  viagens: [],
  semana: "",
  trechos: "nao_dito",
  monitores: [],
  periodo: "",
  valor: null,
  milhas: null,
  companhia: "nao_dita",
  localizador: "",
  vendedor: "",
  comprados: [],
  tela: "nenhuma",
  pergunta: "",
};

/** "seg 11/01/2027" → "2027-01-11". */
const iso = (dia) => dia.slice(4).split("/").reverse().join("-");

function responder({ frase, contexto }) {
  if (/^Não viajo/.test(frase)) {
    // A primeira semana com os dois trechos por comprar.
    const s = contexto.semanas.find((x) => /^falta/.test(x.ida) && /^falta/.test(x.volta));
    return { ...NADA, acao: "nao_viajo", semana: s.codigo, trechos: "os_dois" };
  }
  if (/próximo voo/.test(frase)) return { ...NADA, acao: "ver_viagens", viagens: ["v1"] };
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
  return NADA;
}

createServer((req, res) => {
  let corpo = "";
  req.on("data", (p) => (corpo += p));
  req.on("end", () => {
    if (req.method !== "POST") return res.end("ok");
    const pedido = JSON.parse(corpo);
    const texto = JSON.stringify(responder(JSON.parse(pedido.messages[0].content)));
    res.setHeader("content-type", "application/json");
    res.end(
      JSON.stringify({
        id: "msg_teste",
        type: "message",
        role: "assistant",
        model: pedido.model,
        content: [{ type: "text", text: texto }],
        stop_reason: "end_turn",
        stop_sequence: null,
        usage: { input_tokens: 3000, output_tokens: 200 },
      }),
    );
  });
}).listen(Number(process.argv[2]), "127.0.0.1");
