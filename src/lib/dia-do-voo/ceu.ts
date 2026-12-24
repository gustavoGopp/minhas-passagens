/**
 * O céu da tela do dia do voo: desenho próprio, sem imagem de fora. A cena vem da cidade de
 * onde se sai e a luz, da hora da saída. Não é previsão do tempo. As cores são variáveis de
 * CSS, para o mesmo desenho servir a todas as horas, no app e na página sem internet.
 */
import { cidadeDe } from "@/lib/prices/resolvidas";

/** O meio (x de 230 a 550) é o que o celular mostra; as pontas aparecem no computador. */
const CAIXA = "0 0 780 206";

const ESTRELAS =
  "M250 28h.01M282 70h.01M306 18h.01M372 40h.01M398 14h.01M424 52h.01M452 24h.01M486 66h.01M508 20h.01M536 44h.01M60 30h.01M112 62h.01M168 22h.01M206 54h.01M584 26h.01M634 58h.01M690 20h.01M736 48h.01";

const quadro = (dentro: string) =>
  `<svg viewBox="${CAIXA}" preserveAspectRatio="xMidYMax slice" width="100%" height="100%" aria-hidden="true" focusable="false"><defs><linearGradient id="ceu-fundo" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--c1)"/><stop offset=".55" style="stop-color:var(--c2)"/><stop offset=".9" style="stop-color:var(--c3)"/></linearGradient><linearGradient id="ceu-pedra" x1="0" y1="0" x2="1" y2="0"><stop offset="0" style="stop-color:var(--claro)"/><stop offset="1" style="stop-color:var(--escuro)"/></linearGradient><radialGradient id="ceu-halo"><stop offset="0" style="stop-color:var(--astro);stop-opacity:.55"/><stop offset="1" style="stop-color:var(--astro);stop-opacity:0"/></radialGradient></defs><rect width="780" height="206" fill="url(#ceu-fundo)"/><path d="${ESTRELAS}" stroke="#fff" stroke-width="1.6" stroke-linecap="round" style="opacity:var(--estrelas)"/><g style="transform:translate(var(--sol-x),var(--sol-y))"><circle r="52" fill="url(#ceu-halo)"/><circle r="16" style="fill:var(--astro)"/></g>${dentro}</svg>`;

const NUVENS =
  '<path d="M240 62h40M250 67h44M470 60h50M486 65h22M90 70h60M104 75h34M640 88h66M654 93h30" fill="none" stroke-width="3" stroke-linecap="round" style="stroke:var(--nuvem)"/>';

/** Baía de Guanabara: Corcovado ao fundo, Morro da Urca, Pão de Açúcar e o bondinho. */
const RIO = quadro(
  `${NUVENS}<path d="M0 158C40 132 84 150 120 140 160 128 196 150 232 146 252 142 266 124 279 118 292 124 306 146 330 150 380 154 420 150 460 146 500 140 540 152 590 142 640 132 700 152 780 138V206H0Z" style="fill:var(--longe)"/><path d="M279 119v-9M274.5 113h9" fill="none" stroke-width="1.8" style="stroke:var(--longe)"/><path d="M0 186C40 166 96 160 150 172 190 180 214 184 232 186ZM560 186C600 166 650 158 700 164 740 168 764 172 780 170V186Z" style="fill:var(--meio)"/><path d="M280 186C300 158 326 146 352 150 372 153 384 170 396 186Z" style="fill:var(--meio)"/><path d="M378 186C388 150 394 92 418 78 430 71 444 76 452 92 466 122 472 158 484 186Z" fill="url(#ceu-pedra)"/><path d="M418 78C430 71 444 76 452 92 438 88 430 110 420 186H378C388 150 394 92 418 78Z" opacity=".55" style="fill:var(--claro)"/><path d="M352 150 423 76" stroke-width="1" style="stroke:var(--cabo)"/><rect x="382" y="112" width="8" height="5" rx="1.5" style="fill:var(--cabo)"/><rect y="184" width="780" height="22" style="fill:var(--agua)"/><path d="M290 190h44M356 197h60M436 190h50M500 199h34M236 199h30M40 191h60M130 198h44M580 192h54M680 198h60" stroke-width="1.5" style="stroke:var(--brilho)"/><path d="M302 181h.01M318 181h.01M340 181h.01M362 181h.01M500 182h.01M520 182h.01M250 182h.01M268 182h.01M600 180h.01M640 180h.01M680 180h.01M60 181h.01M100 181h.01M140 181h.01" stroke-width="2.2" stroke-linecap="round" style="stroke:var(--janela);opacity:var(--acesas)"/>`,
);

/** Marginal Pinheiros: a Ponte Estaiada na frente dos prédios. */
const PREDIOS_LONGE =
  "M-6 184v-87h14v87zM9 184v-76h17v76zM28 184v-78h19v78zM49 184v-74h23v74zM74 184v-48h27v48zM102 184v-74h25v74zM127 184v-61h25v61zM155 184v-41h27v41zM184 184v-74h29v74zM215 184v-87h23v87zM241 184v-53h20v53zM264 184v-43h19v43zM284 184v-51h21v51zM308 184v-76h23v76zM334 184v-50h15v50zM351 184v-58h22v58zM374 184v-37h29v37zM404 184v-73h20v73zM427 184v-44h22v44zM450 184v-55h19v55zM470 184v-65h19v65zM491 184v-87h18v87zM510 184v-71h28v71zM540 184v-63h22v63zM564 184v-57h29v57zM595 184v-68h18v68zM614 184v-57h19v57zM635 184v-40h28v40zM665 184v-58h15v58zM680 184v-92h15v92zM696 184v-42h24v42zM721 184v-42h23v42zM747 184v-86h28v86zM778 184v-78h29v78z";
const PREDIOS_PERTO =
  "M-4 184v-39h16v39zM17 184v-47h20v47zM43 184v-66h26v66zM72 184v-69h20v69zM98 184v-63h34v63zM138 184v-71h16v71zM157 184v-50h34v50zM192 184v-30h23v30zM221 184v-65h30v65zM253 184v-74h32v74zM287 184v-63h18v63zM307 184v-62h17v62zM329 184v-74h28v74zM358 184v-22h18v22zM381 184v-22h25v22zM411 184v-23h33v23zM446 184v-15h17v15zM465 184v-32h28v32zM495 184v-51h28v51zM527 184v-68h21v68zM551 184v-57h23v57zM576 184v-31h20v31zM599 184v-34h18v34zM620 184v-76h18v76zM643 184v-84h26v84zM674 184v-59h28v59zM705 184v-42h22v42zM733 184v-49h28v49zM762 184v-26h19v26z";
const JANELAS =
  "M0 151h2.6v3.4h-2.6zM6 151h2.6v3.4h-2.6zM6 159h2.6v3.4h-2.6zM6 175h2.6v3.4h-2.6zM27 143h2.6v3.4h-2.6zM27 151h2.6v3.4h-2.6zM27 167h2.6v3.4h-2.6zM27 175h2.6v3.4h-2.6zM47 124h2.6v3.4h-2.6zM53 124h2.6v3.4h-2.6zM59 124h2.6v3.4h-2.6zM53 132h2.6v3.4h-2.6zM47 148h2.6v3.4h-2.6zM53 148h2.6v3.4h-2.6zM47 156h2.6v3.4h-2.6zM47 164h2.6v3.4h-2.6zM76 129h2.6v3.4h-2.6zM76 169h2.6v3.4h-2.6zM114 127h2.6v3.4h-2.6zM126 127h2.6v3.4h-2.6zM102 143h2.6v3.4h-2.6zM114 143h2.6v3.4h-2.6zM102 159h2.6v3.4h-2.6zM108 159h2.6v3.4h-2.6zM120 159h2.6v3.4h-2.6zM102 167h2.6v3.4h-2.6zM108 167h2.6v3.4h-2.6zM126 167h2.6v3.4h-2.6zM148 127h2.6v3.4h-2.6zM142 135h2.6v3.4h-2.6zM148 135h2.6v3.4h-2.6zM142 143h2.6v3.4h-2.6zM148 143h2.6v3.4h-2.6zM142 151h2.6v3.4h-2.6zM148 159h2.6v3.4h-2.6zM142 167h2.6v3.4h-2.6zM148 167h2.6v3.4h-2.6zM148 175h2.6v3.4h-2.6zM185 140h2.6v3.4h-2.6zM161 148h2.6v3.4h-2.6zM179 148h2.6v3.4h-2.6zM167 156h2.6v3.4h-2.6zM173 156h2.6v3.4h-2.6zM185 156h2.6v3.4h-2.6zM161 164h2.6v3.4h-2.6zM167 164h2.6v3.4h-2.6zM167 172h2.6v3.4h-2.6zM185 172h2.6v3.4h-2.6zM196 160h2.6v3.4h-2.6zM237 157h2.6v3.4h-2.6zM231 173h2.6v3.4h-2.6zM237 173h2.6v3.4h-2.6zM275 124h2.6v3.4h-2.6zM275 132h2.6v3.4h-2.6zM263 140h2.6v3.4h-2.6zM275 148h2.6v3.4h-2.6zM269 156h2.6v3.4h-2.6zM275 156h2.6v3.4h-2.6zM263 164h2.6v3.4h-2.6zM257 172h2.6v3.4h-2.6zM263 172h2.6v3.4h-2.6zM291 127h2.6v3.4h-2.6zM291 143h2.6v3.4h-2.6zM311 128h2.6v3.4h-2.6zM311 136h2.6v3.4h-2.6zM317 136h2.6v3.4h-2.6zM317 152h2.6v3.4h-2.6zM317 160h2.6v3.4h-2.6zM333 116h2.6v3.4h-2.6zM345 132h2.6v3.4h-2.6zM333 140h2.6v3.4h-2.6zM339 140h2.6v3.4h-2.6zM333 148h2.6v3.4h-2.6zM339 148h2.6v3.4h-2.6zM345 148h2.6v3.4h-2.6zM345 156h2.6v3.4h-2.6zM351 156h2.6v3.4h-2.6zM333 164h2.6v3.4h-2.6zM351 164h2.6v3.4h-2.6zM345 172h2.6v3.4h-2.6zM351 172h2.6v3.4h-2.6zM427 167h2.6v3.4h-2.6zM433 167h2.6v3.4h-2.6zM469 158h2.6v3.4h-2.6zM475 158h2.6v3.4h-2.6zM469 166h2.6v3.4h-2.6zM481 174h2.6v3.4h-2.6zM499 139h2.6v3.4h-2.6zM505 139h2.6v3.4h-2.6zM499 147h2.6v3.4h-2.6zM505 155h2.6v3.4h-2.6zM511 155h2.6v3.4h-2.6zM543 122h2.6v3.4h-2.6zM531 146h2.6v3.4h-2.6zM537 146h2.6v3.4h-2.6zM543 146h2.6v3.4h-2.6zM531 154h2.6v3.4h-2.6zM537 170h2.6v3.4h-2.6zM561 141h2.6v3.4h-2.6zM561 149h2.6v3.4h-2.6zM567 149h2.6v3.4h-2.6zM603 156h2.6v3.4h-2.6zM609 164h2.6v3.4h-2.6zM624 114h2.6v3.4h-2.6zM624 122h2.6v3.4h-2.6zM630 122h2.6v3.4h-2.6zM630 130h2.6v3.4h-2.6zM630 162h2.6v3.4h-2.6zM647 106h2.6v3.4h-2.6zM659 106h2.6v3.4h-2.6zM647 114h2.6v3.4h-2.6zM647 130h2.6v3.4h-2.6zM647 138h2.6v3.4h-2.6zM647 154h2.6v3.4h-2.6zM647 170h2.6v3.4h-2.6zM678 131h2.6v3.4h-2.6zM678 139h2.6v3.4h-2.6zM684 155h2.6v3.4h-2.6zM690 155h2.6v3.4h-2.6zM684 163h2.6v3.4h-2.6zM684 171h2.6v3.4h-2.6zM709 148h2.6v3.4h-2.6zM743 141h2.6v3.4h-2.6zM749 141h2.6v3.4h-2.6zM755 141h2.6v3.4h-2.6zM743 149h2.6v3.4h-2.6zM749 149h2.6v3.4h-2.6zM737 157h2.6v3.4h-2.6zM743 157h2.6v3.4h-2.6zM749 157h2.6v3.4h-2.6zM755 165h2.6v3.4h-2.6zM766 172h2.6v3.4h-2.6z";
const cabos = [18, 34, 50, 66, 82, 98]
  .map((d, i) => {
    const topo = 62 + i * 9;
    const perna = 13 - (topo - 58) * 0.2;
    return `M${400 - perna} ${topo}L${400 - d * 1.25} 176M${400 + perna} ${topo}L${400 + d * 1.25} 176`;
  })
  .join("");
const SAO_PAULO = quadro(
  `${NUVENS}<path d="${PREDIOS_LONGE}" style="fill:var(--longe)"/><path d="M318 122V88M313 99h10M315 93h6" fill="none" stroke-width="1.6" style="stroke:var(--longe)"/><path d="${PREDIOS_PERTO}" style="fill:var(--meio)"/><path d="${JANELAS}" style="fill:var(--janela);opacity:var(--acesas)"/><path d="${cabos}" fill="none" stroke-width=".9" style="stroke:var(--fio-da-ponte)"/><path d="M382 184 390 118 383 58h7l10 52 10-52h7l-7 60 8 66h-7l-8-54h-6l-8 54Z" style="fill:var(--escuro)"/><path d="M0 173h780v5H0z" style="fill:var(--escuro)"/><path d="M130 178v8M210 178v8M290 178v8M510 178v8M590 178v8M670 178v8" stroke-width="4" style="stroke:var(--escuro)"/><rect y="184" width="780" height="22" style="fill:var(--agua)"/><path d="M270 191h50M344 198h40M416 191h56M490 198h40M40 192h60M150 198h50M580 191h48M680 198h50" stroke-width="1.5" style="stroke:var(--brilho)"/>`,
);

/** As outras cidades: morros, a torre de controle e a pista. */
const OUTRA = quadro(
  `${NUVENS}<path d="M0 150C60 126 120 146 180 136 250 122 300 150 370 142 440 130 500 118 560 138 630 152 700 126 780 140V206H0Z" style="fill:var(--longe)"/><path d="M0 172C80 150 170 168 260 162 350 154 430 174 520 164 610 154 700 172 780 160V206H0Z" style="fill:var(--meio)"/><path d="M428 184V106h14v78Z" fill="url(#ceu-pedra)"/><path d="M417 88h36l-5 18h-26Z" style="fill:var(--escuro)"/><path d="M421 92h28l-2 7h-24Z" style="fill:var(--janela)"/><path d="M414 84h42v4h-42zM434 84V70h2v14z" style="fill:var(--escuro)"/><path d="M448 184v-20h66v20Z" style="fill:var(--escuro)"/><path d="M455 170h52" stroke-width="4" stroke-dasharray="7 4" style="stroke:var(--janela)"/><rect y="184" width="780" height="22" style="fill:var(--agua)"/><path d="M0 195h780" stroke-width="2" stroke-dasharray="26 18" style="stroke:var(--brilho)"/>`,
);

export const CENAS: Record<string, string> = { rio: RIO, "sao-paulo": SAO_PAULO, outra: OUTRA };

/** As cores de cada luz. O texto da tela nunca fica em cima do céu. */
export const LUZES: Record<string, Record<string, string>> = {
  amanhecer: {
    c1: "#5d7fae",
    c2: "#d9a9a8",
    c3: "#fbd3a4",
    astro: "#fff0cf",
    nuvem: "#f3c9b8",
    longe: "#a992a8",
    meio: "#6f7391",
    claro: "#6b7593",
    escuro: "#2f3b57",
    cabo: "#2f3b57",
    "fio-da-ponte": "#fbe3bd",
    agua: "#8a86a3",
    brilho: "#f6d3b6",
    janela: "#ffdf9e",
    acesas: ".8",
    estrelas: "0",
  },
  manha: {
    c1: "#8fb8d8",
    c2: "#c3d0d3",
    c3: "#f3e6d2",
    astro: "#fff6df",
    nuvem: "#e4eaea",
    longe: "#a9c0cb",
    meio: "#7394a3",
    claro: "#6f909f",
    escuro: "#2f4a5c",
    cabo: "#2f4a5c",
    "fio-da-ponte": "#f7edd3",
    agua: "#6d95a8",
    brilho: "#cfe0e6",
    janela: "#dbe6ea",
    acesas: ".45",
    estrelas: "0",
  },
  dia: {
    c1: "#5f9fd2",
    c2: "#9cc7e2",
    c3: "#dcebf0",
    astro: "#fffbe9",
    nuvem: "#f2f8fa",
    longe: "#9dbccb",
    meio: "#5f8c93",
    claro: "#6a8f98",
    escuro: "#2b4d5c",
    cabo: "#2b4d5c",
    "fio-da-ponte": "#fdf6dc",
    agua: "#4f8dab",
    brilho: "#bfe0ea",
    janela: "#d6eaf0",
    acesas: ".45",
    estrelas: "0",
  },
  "por-do-sol": {
    c1: "#5b7fa8",
    c2: "#c79aa6",
    c3: "#f2bd98",
    astro: "#ffe3b0",
    nuvem: "#e9b3a4",
    longe: "#a5849a",
    meio: "#4d4c6b",
    claro: "#6a6484",
    escuro: "#26344a",
    cabo: "#26344a",
    "fio-da-ponte": "#f9d3ac",
    agua: "#6d6a8a",
    brilho: "#f2bd98",
    janela: "#ffd59a",
    acesas: ".9",
    estrelas: "0",
  },
  noite: {
    c1: "#0b1730",
    c2: "#1b2d50",
    c3: "#3a4a70",
    astro: "#eef1e6",
    nuvem: "#2a3d63",
    longe: "#2b3b5e",
    meio: "#182643",
    claro: "#2a3a59",
    escuro: "#0a1325",
    cabo: "#8391b0",
    "fio-da-ponte": "#8f9cb8",
    agua: "#13203a",
    brilho: "#4f6188",
    janela: "#ffd98a",
    acesas: "1",
    estrelas: ".85",
  },
};

function luzDe(minutos: number): string {
  const h = minutos / 60;
  if (h < 5 || h >= 20) return "noite";
  if (h < 6.5) return "amanhecer";
  if (h < 10) return "manha";
  return h < 17 ? "dia" : "por-do-sol";
}

/** O sol sobe e desce com a hora da saída; à noite, a lua fica parada no alto. */
function posicaoDoAstro(minutos: number, luz: string): { x: number; y: number } {
  if (luz === "noite") return { x: 336, y: 48 };
  const t = (minutos / 60 - 5) / 15;
  return {
    x: Math.round(292 + t * 76),
    y: Math.round(128 - Math.sin(Math.PI * t) ** 0.6 * 88),
  };
}

export interface Ceu {
  cena: string;
  luz: string;
  x: number;
  y: number;
}

export function ceuDe(origem: string, hora: string): Ceu {
  const minutos = Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3, 5));
  const luz = luzDe(minutos);
  const cidade = cidadeDe(origem);
  const cena = cidade === "Rio de Janeiro" ? "rio" : cidade === "São Paulo" ? "sao-paulo" : "outra";
  return { cena, luz, ...posicaoDoAstro(minutos, luz) };
}
