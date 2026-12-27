# Design

Leia antes de criar ou mudar uma tela. Visual **"Janela"** (24/12/2026, pedido do dono): o equilíbrio entre a tela do dia do voo e o "Painel de embarque" (A3, de 01/12). Cada viagem é uma janela de avião com o céu da hora da saída e a cidade de onde se sai. O que se via em texto vira desenho, número grande ou gráfico; a explicação longa fica recolhida.

## Regras

1. **A hora é o herói, a viagem é a janela.** Hora grande na letra de placa; as cidades por extenso ("Rio → São Paulo") e os códigos pequenos embaixo (`SDU → CGH`), sempre com o caractere "→" escrito no texto: testes procuram o caractere. `Janela` (`src/components/ceu.tsx`) mostra a cena; é enfeite para o leitor de tela, que lê a rota e a hora.
2. **Blocos claros sobre o piso azulado.** Listas dentro de um bloco branco de canto redondo, sem borda e sem sombra (`bloco` e `lista` em `ui.tsx`), com um fio fino entre itens. Bloco dentro de bloco não. Tracejado é só para o que falta comprar.
3. **Uma coisa por linha.** Cada linha tem uma coisa principal em `texto-forte`; o resto, se existir, em `apagado`. Nota extra só quando muda o que a pessoa faz (ônibus, compra repetida, véspera de feriado). Antes de escrever um rótulo, veja se o lugar e o tamanho já dizem.
4. **Um botão cheio por tela.** Em tinta (`button.primary`), ou em amarelo (`button.sinal`) quando há prazo: "Fazer check-in". O amarelo não aparece em mais nada, além do dia escolhido no calendário. Os outros botões são azul-claro (`button.secondary`); onde este texto diz "de contorno", é esse.
5. **Ação discreta.** A linha inteira é o toque; a palavra da ação fica à direita, na letra de placa, em azul (`ceu`), sem sublinhado, com uma setinha quando leva a outra tela (`acaoDeLinha`; `acaoDePerigo`, em vermelho, para apagar ou desligar). Vale também para a ação solta embaixo de uma lista. Sublinhado é só para link no meio de uma frase e para a resposta que a pessoa dá ao app ("Já fiz o check-in", "Cheguei por outro meio": `acaoDeResposta`), que sem ele parece uma nota. O que abre um bloco na própria tela usa `Abridor`, com a setinha que gira.
6. **Azul tem sentido:** ação, item ativo, gráfico e o que está comprado. Estado nunca só por cor: ícone e palavra. Verde (`sucesso`) só para aberto, feito, no alvo. Vermelho (`erro`) só para problema de verdade.
7. **Caminho de volta** (`Voltar` de `src/components/ui.tsx`) em toda tela de segundo nível, antes do título.
8. **Texto curto e direto, em português, sem jargão;** datas e horas no horário local do aeroporto. Erro diz o que houve e como resolver; tela vazia convida a agir. Explicação de método (como conta, quando checa) fica recolhida.
9. **Movimento:** nenhum, ou um só em resposta a uma ação, desligado em `prefers-reduced-motion`.

## Cores com nome

Definidas em `src/app/globals.css`, em hexadecimal, com um valor para cada tema (o tema segue o do aparelho). Use `text-apagado`, `bg-superficie`, `border-linha`: nunca o par `text-zinc-600 dark:text-zinc-400`. Duas travas: `scripts/cores.test.mjs` recusa qualquer `dark:` (as exceções chegaram a zero em 02/12) e classe âmbar; `scripts/contraste.test.mjs` confere o contraste AA de cada par em uso, nos dois temas.

| Nome                       | Para quê                                      | Claro                | Escuro               |
| -------------------------- | --------------------------------------------- | -------------------- | -------------------- |
| `background`               | piso da página                                | `#edf2f7`            | `#0e141b`            |
| `superficie`               | bloco principal, campo, menu, o que flutua    | `#ffffff`            | `#172029`            |
| `fundo-sutil`              | faixa de apoio, passar o mouse                | `#e8ecf1`            | `#1d2833`            |
| `marcado`                  | item ativo do menu                            | `#e1e6ec`            | `#2b3744`            |
| `linha`                    | fio entre itens                               | `#dbe2ea`            | `#2c3945`            |
| `linha-forte`              | borda de campo e de botão de contorno (3:1)   | `#7e8b99`            | `#6b7a8a`            |
| `texto-forte`              | tinta: texto principal, horas, códigos        | `#101b28`            | `#eaf0f5`            |
| `texto-medio`              | texto de apoio com mais peso                  | `#2f3c4c`            | `#c9d3dd`            |
| `apagado`                  | texto de apoio, legenda                       | `#4b596a`            | `#a7b4c1`            |
| `marca`                    | botão principal e link (é a tinta)            | `#101b28`            | `#eaf0f5`            |
| `marca-forte`              | botão principal ao passar o mouse             | `#2a3747`            | `#c9d3dd`            |
| `sobre-marca`              | texto sobre `marca`                           | `#ffffff`            | `#0e141b`            |
| `sobre-marca-apagado`      | texto de apoio sobre a tinta                  | `#b6c2ce`            | `#c3ccd6`            |
| `ceu`                      | ação discreta, item ativo, ponto do gráfico   | `#1b5f92`            | `#8ec7ee`            |
| `ceu-medio`                | coluna, barra e linha de gráfico              | `#4a90c2`            | `#5a9fce`            |
| `ceu-fundo`                | botão azul-claro, menu ativo, trecho comprado | `#dbe9f5`            | `#1b3247`            |
| `sinal`                    | amarelo de placa: só o que tem prazo          | `#ffc800`            | `#ffcb1f`            |
| `sobre-sinal`              | texto sobre o amarelo                         | `#17130a`            | `#17130a`            |
| `foco`                     | contorno do foco                              | `#101b28`            | `#ffcb1f`            |
| `erro`, `erro-forte`       | problema; problema em destaque                | `#b3261e`, `#8f1d17` | `#ff9b8f`, `#ffc2ba` |
| `erro-linha`, `erro-fundo` | borda e fundo de bloco de problema            | `#ffa2a2`, `#fef2f2` | `#82181a`, `#460809` |
| `sucesso`                  | aberto, feito, no alvo                        | `#0b6b3f`            | `#6dd49a`            |
| `sucesso-fundo`            | fundo verde com texto claro (check-in aberto) | `#0a5232`            | `#0b4428`            |

Não há âmbar: o amarelo é só o `sinal` do que tem prazo. O que pede conferência usa `Estado` com o tom `confira` (triângulo em tinta). A família `alerta` saiu em 02/12; `scripts/cores.test.mjs` recusa classe âmbar nova.

Os nomes crus do azul antigo (`brand`, `brand-strong`, `brand-soft`) ainda aparecem nas telas e agora seguem a tinta e o tema; não use em código novo. A escala `zinc` continua redefinida com neutros frios para os usos crus que restam.

Cor nova: primeiro tente um nome da tabela. Se nenhum servir, acrescente o nome em `globals.css` (claro e escuro, em hexadecimal), os pares em que ele aparece em `scripts/contraste.test.mjs` e uma linha aqui.

## Letras

- **Barlow Semi Condensed** (`font-placa`, 500 a 700): horas, códigos de aeroporto, localizador, número de voo, títulos e botões. É parente das letras de placa de aeroporto; estreita, cabe hora grande ao lado da rota no celular.
- **Barlow** (`font-sans`, 400 a 600): todo o resto.
- Nenhuma letra de largura fixa: `font-mono` aponta para a letra de placa. Números que se comparam em coluna usam `tabular-nums`.
- Pelo `next/font` (`src/app/layout.tsx`): baixadas no build, servidas pelo próprio app.
- Campo de formulário com letra de 16 px ou mais (abaixo disso o iPhone dá zoom ao tocar).

## Espaço, cantos e toque

- Espaço em múltiplos de 4 px (4, 8, 12, 16, 24, 32, 48). Margem lateral de 16 px no celular.
- Cantos redondos, pela escala do Tailwind redefinida: `rounded-sm` 4 px, `rounded-md` 8, `rounded-lg` 12, `rounded-xl` 14 (botão e campo), `rounded-2xl` 20 (bloco) e `rounded-3xl` 24 (folha inferior). O canto de dentro nunca é maior que o de fora.
- Todo controle com 44 × 44 px ou mais no celular (os botões de `ui.tsx` já têm `min-h-11`).
- **Topo igual em toda tela de segundo nível:** `Voltar` colado ao título (com `solto`, quando é item direto de uma tela com `gap-6`).
- Caixa de marcar na tinta (`accent-color` em `globals.css`), nunca no azul do navegador.
- Conteúdo que ainda carrega mostra `Esperando` (linhas com fio), não a palavra "Carregando…" (exceção: a moldura, em `layout.tsx`).
- Foco sempre visível: contorno de 2 px na cor `foco`.

## Peças

Use as de `src/components/ui.tsx` antes de criar outra: `button` (`primary`, `sinal`, `secondary`, `danger`, `link`), `Voltar`, `colunaLeitura` (largura de leitura de lista e formulário no computador), `SectionTitle`, `campo` e `rotulo` (campo de 16 px e 44 px de altura, com o rótulo em cima), `Marcar` (caixa de marcar numa linha de 44 px, para escolher itens), `Chave` (a mesma caixa com cara de chave liga e desliga à direita, para o que fica ligado), `acaoDeLinha` (ação discreta com 44 px de toque), `Estado` (ícone e palavra: `ok`, `neutro`, `pendente`, `problema` e `confira`, o triângulo em tinta para o que pede conferência, sem vermelho nem âmbar), `Marca` (avião e nome, nas páginas fora do app), `Badge`, `Card`, `bloco` e `lista` (classes do bloco branco e da lista dentro dele). Fora de `ui.tsx`: `Ceu` e `Janela` (`ceu.tsx`; que desenho e que nome curto de cidade usar, em `src/lib/dia-do-voo/janela.ts`), `LinhaDeViagem`, `MiniHistorico` (os últimos preços e o alvo, sem eixo), `Icone` e `Redondo` (`icones.tsx`; o ícone no círculo azul-claro das linhas de Ajustes), `BarraDoDia` (as 24 horas, com o silêncio em azul) e `.bilhete` em `globals.css` (o recorte de bilhete, só em Créditos).

## Menu e moldura

O menu mora só em `src/components/app-nav.tsx`; a moldura, em `src/app/(app)/app/layout.tsx`.

- **Celular (até 1023 px):** barra fixa embaixo, com 4 abas: Início, Viagens, Pessoas e Dinheiro. Ajustes é um botão no alto do Início.
- **Computador (1024 px ou mais):** menu lateral fixo de 224 px, com o nome do app, as 4 abas e, no pé, Ajustes. O conteúdo fica à direita, com até 896 px.
- **Item atual:** `aria-current="page"`, pílula `ceu-fundo` com `ceu`. Nunca amarelo.
- **As doze telas** (dez aprovadas pelo dono em 26/12, as duas de Pessoas em 27/12): Início, Viagens, Dinheiro, a viagem, o trecho que falta, Comprar, Nova, Ajustes, Sua rotina, Conferir, Pessoas e a busca de uma pessoa. Tela nova só se nenhuma delas servir. Os endereços antigos continuam abrindo e levam à tela nova (`src/lib/telas/enderecos.ts`).
- **Abrir na própria tela:** o que é detalhe fica atrás de um toque, com endereço (`?ver=`, `?editar=1`, `?jeito=`), para o voltar do navegador fechar. Duas vistas da mesma tela usam `Abas` (`src/components/abas.tsx`).
- **Busca na lista** (`?q=`, formulário comum, sem JavaScript): localizador, aeroporto (código ou cidade), companhia ou ponto do ônibus, sem ligar para acentos (`src/lib/trips/busca.ts`). Sem resultado: "Nada encontrado para “…”" e "Limpar busca"; o grupo sem resultado some.
- **Linha de viagem** (`src/components/linha-de-viagem.tsx`): a janela, as cidades, a data com os códigos e a companhia (quando a tela é de procurar), a hora grande à direita, e uma nota embaixo só na exceção (ônibus com os pontos, cancelada). As anteriores usam a forma `compacta`, numa linha só e sem janela, para caber muita coisa. Na lista de Viagens, as próximas viagens ganham, com ícone e palavra, "Compra repetida" (vermelho) e "Check-in aberto" (verde), as duas que pedem ação (`src/lib/trips/notas-da-lista.ts`; decisão do dono em 02/12). A cancelada ou remarcada antes da data continua em Próximas, com "✕ Cancelada" ou "↻ Remarcada" no lugar dessas notas. Sem filtros: a busca basta.

## Layout

Celular primeiro: coluna única. O próximo voo aparece primeiro; o que precisa da pessoa vem logo depois, numa lista curta. No computador, duas colunas onde a tela pede.

## Início

Nesta ordem (peças em `src/app/(app)/app/_inicio/`):

**A frase** (`tudo-certo.tsx`; regras em `src/lib/semanas/tudo-certo.ts`, aprovadas pelo dono em 24/12) vem logo depois do próximo voo, para quem tem monitor semanal e cidade de casa: "Tudo certo até 23/01." em letra de placa grande, o que falta ou a dúvida em uma ou duas linhas, até dois botões azul-claros ou discretos ("Ver esse voo", que abre a compra dele ou, sem o número do voo, o monitor; "Não viajo", "Conferir", "Reconectar o Gmail") e a prova apagada ("E-mails lidos hoje às 6h10."). Em cima, uma janela pequena para cada trecho das próximas semanas, com o dia embaixo: a que falta é tracejada; quando o app não tem certeza, elas perdem a cor. Com a frase, "Precisa de você" só aparece se tiver algo que ela não disse. No dia do voo, fica em "Ver o resto do Início".

**Compras da semana** (`_inicio/linha-das-compras.tsx`), só no domingo e na segunda: um bloco de uma linha depois da frase, "Compras da semana: 3 dentro do teto" e "Ver ›", que leva a Viagens.

**Fale com o app** fica logo depois da frase (`conversa.tsx`, `conversa-blocos.tsx`, `ditado.ts`): o campo com o microfone de 44 px dentro, à direita, e "Enviar". Ouvindo, o microfone fica cheio, pulsa (menos com movimento reduzido) e a dica vira "Ouvindo… pode pausar para pensar."; a frase vai no toque ou depois de 4 segundos sem falar (`escuta.ts`). A resposta é um cartão: "Você: “…”" apagado, o título em letra de placa (com o sinal de feito quando o app gravou) e, entre fios, as peças de `src/lib/conversa/blocos.ts`: **viagem** (hora grande e rota; menor quando são várias; dia, "Daqui a 10 dias", companhia e código), **valor** (gasto em número grande), **campo** (nome à esquerda, valor à direita, "de R$ 300 para R$ 250") e **nota**. "Confirmar" e "Salvar" são de contorno; "Não era isso" e "Desfazer", discretos. **falta** (trecho por comprar) usa o contorno tracejado do lugar vazio e leva à tela do trecho; só com lugares vazios, não há fio entre eles. A frase da IA vai no título; datas, preços e "comprada" vêm sempre dos cartões, montados pelo app. "Começar outra conversa" e "Ver o que já conversamos" (`Abridor`, fechado) ficam embaixo do cartão; o histórico é texto corrido, e toques aparecem como "(tocou em Confirmar)", sem aspas.

1. **Próximo voo** (ou ônibus), o primeiro bloco: o céu da hora em cima, "Amanhã, quarta 02/12" ou "segunda 07/12, daqui a 6 dias", a hora grande e as cidades ao lado; embaixo, uma linha só com a chegada, o voo ("Gol G3 1234", `numeroDoVoo`) e o aeroporto. Check-in aberto é o único botão cheio da tela, em amarelo ("Fazer check-in na Gol"); "Já fiz o check-in" e "Desfazer" são discretos. Ônibus: embarque, desembarque, chegada e "Sem check-in", sem botão. Localizador com botão de copiar.
2. **Precisa de você:** uma linha por assunto, com ícone, texto e a ação à direita, **no máximo 3** (decisão do dono em 02/12: o Início estava tomado por avisos). Os outros abrem ali mesmo, em "Ver os outros 4 avisos ›", com o segundo caminho de cada aviso ("Cheguei por outro meio", "Voltei por outro meio"). Voo que um e-mail diz que mudou vem primeiro, com antes e depois. O texto vem de `src/lib/trips/pendencias.ts` (`noInicio` corta a lista), que junta os avisos do mesmo dia (compra repetida, conflito, data a conferir) e não repete o check-in do próximo voo. Sem nada: "Nada agora." (só para quem não tem a frase).
3. **Quem não tem rotina escrita, ou cidade de casa, vê "Depois":** as próximas 4 viagens em linha de viagem, com o feriado perto em nota.

Conta sem passagem vê o convite e "Comece por aqui". A barra de passos fica em Ajustes; as semanas, em Viagens; os números, em Dinheiro.

## Comprar

`/app/comprar` (`comprar/page.tsx`, `comprar/abrir.tsx`; endereço em `src/lib/comprar/link.ts`): o voo num bloco com a janela e a hora; embaixo, o preço de agora em número grande, "Subiu: era R$ 240 quando o app viu." e um botão cheio, "Abrir a compra na Gol ↗". Quando o voo não abre direto, diz por quê antes e oferece "Ver os voos do dia ↗". Embaixo, só quando uma agência custa pelo menos R$ 30 a menos que a companhia, o bloco "Mais barato em agência": nome, preço, "R$ 108 a menos que na Azul", o aviso do Pix e do reembolso e um botão azul-claro; a 123 Milhas e a MaxMilhas levam "Risco: em recuperação judicial" (ícone e palavra). A conferência gasta uma busca, por isso só sai com a tela aberta, nunca no carregamento adiantado. O app nunca compra.

## Viagens

`/app/viagens` (peças em `viagens/_partes/`; textos em `src/lib/viagens/`). Em cima, "Semanas | Mês" e "+ Nova".

- **Semanas:** "Faltam 5 trechos até 20/02." e uma linha por semana da rotina, juntas pelo mês. Duas janelas à esquerda: a comprada com o céu da saída, a do ônibus com o ícone dele, a que falta tracejada. Completa ganha o sinal de feito. O trecho que falta vem embaixo, num contorno tracejado, já com o menor preço nos horários da pessoa e "Dentro do teto" quando está; o toque abre a tela dele. "Não viajo" fica na semana; semana sem viagem vira uma linha pequena com "Desfazer". Se a checagem de hoje falhou, a tela diz que não conseguiu ver os preços, o motivo e "Ver a busca".
- **À vista, 8 semanas;** "Ver mais semanas" mostra todas as que o app olha (21).
- **Vindo de um aviso** (`?dia=`): só a semana dele, com as escolhas de "Não viajo" abertas e "Já comprei a ida" ou "a volta".
- **Fora da rotina:** outras viagens marcadas e os preços pedidos em "Quero comprar". Parados e cancelados, recolhidos.
- **Passadas e busca:** "Procurar nas 32 viagens passadas" (`?passadas=1`, `?q=`).
- **Sem rotina escrita:** o convite "Sua rotina" e a lista de viagens embaixo.

## O trecho que falta

`/app/trecho/ida-2027-01-10` (`trecho/[id]/trecho-da-rotina.tsx`): o céu da saída, o dia e a hora do voo mais barato, o preço grande diante do teto e um botão cheio, "Comprar na Gol". Discretos: "Já comprei" (Nova passagem com a rota) e "Não viajo". Depois, os outros voos que servem, "Como o preço andou" (30 dias) e "Ver o preço agora", que também leva à busca inteira (histórico, pausar, apagar). Com ônibus comprado, diz que vale trocar.

## Pessoas

`/app/pessoas` (peças em `pessoas/_partes/`; textos em `src/lib/pessoas/busca.ts`): os preços que se olha para outras pessoas, sem nada da rotina.

- **A lista:** um grupo por pessoa, uma linha por sentido: a rota por extenso, o dia, a hora e a companhia do mais barato, "Dentro do teto" (verde) ou "R$ 60 acima do teto", e o preço grande à direita. "Ver 2 encerradas" fica recolhido no fim.
- **Nova busca** (`/app/pessoas/nova`): um bloco só, com "Acompanhar o preço". O nome e os aeroportos sugerem enquanto se escreve.
- **A busca** (`/app/pessoas/{id}`): o preço grande diante do teto e um botão cheio, "Comprar" ("Ver onde comprar ↗" quando o voo tem conexão ou não se sabe o número). Discreto: "Já comprei", que vira "Voltar a olhar". Depois "Verificar agora", "Editar" (cada sentido sozinho; some na comprada), os preços por dia, o histórico e "Apagar".

## Dia do voo

No dia do voo, o Início dá lugar a uma tela só com ele (`_inicio/capa-do-dia.tsx`; regras em `src/lib/dia-do-voo/capa.ts`, aprovadas pelo dono em 24/12). É a tela mais desenhada do app, e o desenho é o céu.

- **O céu** (`src/lib/dia-do-voo/ceu.ts`, `src/components/ceu.tsx`): SVG próprio, de borda a borda no celular. A cena é a da cidade de onde se sai: Pão de Açúcar com o bondinho, Ponte Estaiada ou, nas outras, morros e torre de controle. A luz é a da hora da saída: amanhecer (5h), manhã (6h30), dia (10h), pôr do sol (17h) e noite (20h). As cores são variáveis de CSS só do desenho, fora da tabela de cores com nome. Nunca leva texto em cima, não muda com o tema do aparelho e não é previsão do tempo. Sem movimento.
- **Ordem:** o dia; o e-mail por conferir ("Este horário pode ter mudado. Conferir"; se pode ter sido cancelado, "Ver ajuda"); o aeroporto fora do costume, em letra de placa grande; a hora, o maior elemento do app; a rota e a companhia; o localizador grande com copiar; o check-in (o único botão cheio); "Mesmos aeroportos das suas outras idas". Com aviso, o céu encolhe; com aeroporto diferente, a hora também.
- **Depois de sair:** "Saída prevista 07:00, chegada prevista 08:05". Nunca "no horário": o app não sabe.
- **Embaixo:** os outros voos do dia em linhas, com "Check-in aberto" quando for o caso, "Fale com o app" e "Ver o resto do Início" (`Abridor`), com tudo o que o Início normal mostra.
- **Cartão de embarque** (`components/cartao-de-embarque.tsx`, também na Passagem): desde a abertura do check-in, "Guardar cartão de embarque" (azul-claro); guardado, "Abrir cartão de embarque", que ocupa a tela inteira e é o botão cheio quando o check-in não está pedindo nada.
- **Sem internet** (`offline/route.ts`): a mesma tela, com "Sem internet. Guardado às 5h12", nas letras do aparelho. Mudou uma, mude a outra.

## O mês (Viagens)

Peças em `src/app/(app)/app/calendario/_partes/`; o que marcar em cada dia vem de `src/lib/calendar/dia.ts`.

- **Uma navegação de mês:** o título ("Dezembro de 2026"), as setas e, recolhido em "Ir para outro mês", o salto por mês e ano (formulário comum, sem JavaScript). "Hoje" no topo quando o mês ou o dia aberto não é o de hoje.
- **O dia:** cada dia é um link para `?dia=AAAA-MM-DD`. No celular, mostra a janela do voo e sinais (ônibus, problema, feriado, data sua), com legenda embaixo da grade; a partir de 640 px, a hora da primeira viagem e o destino ("→ CGH" ou "ônibus"). Feriado é fundo cinza com o nome ("Natal"), nunca vermelho; vermelho só para problema. O dia aberto é o único amarelo da tela.
- **Dia aberto:** no celular, uma folha presa acima do menu, sem escurecer o resto nem bloquear a grade; no computador, um bloco ao lado da agenda. Mostra feriados (com "Ocultar" ou "Remover"), o problema do dia, as viagens com "Ver passagem", "Adicionar passagem nesta data" (abre Nova passagem em "Manual" com a data na partida do trecho 1 e a hora em 00:00; "Salvar passagem" só funciona depois de "Conferi a hora da partida", decisão do dono), "Monitorar preço nesta data" (de amanhã até 52 semanas, o máximo do monitor; abre "Quero comprar" com o dia preenchido) e "Adicionar feriado ou data". Fechar e trocar de dia são links; o voltar do navegador fecha. Data que não existe no endereço: "Essa data não existe".
- **Embaixo:** viagens do mês, feriados do mês (cada um abre o dia), próximos feriadões, ocultados e a fonte dos feriados.
- **Teclado:** só um dia da grade entra na ordem do Tab (o aberto, senão hoje, senão o dia 1). As setas andam um dia para os lados e uma semana para cima e para baixo; Início e Fim vão ao domingo e ao sábado. Ninguém sai do mês pelas setas: para trocar de mês, as setas do título. Enter abre o dia. Conta em `src/lib/calendar/teclado.ts`; peça `_partes/teclado-da-grade.tsx`.

## Calendário no celular

Em Ajustes › Calendário do celular, com o caminho também no fim do mês ("Ver os voos no calendário do celular ›").

- **Desligado:** "Gerar link", o único botão cheio.
- **Link gerado:** bloco próprio com o campo "Seu link" (só leitura), "Copiar link", "Abrir no iPhone ou Mac" (`webcal://`) e o aviso de que o link aparece só desta vez.
- **Ligado:** "Ligado desde…" e a última leitura pelo calendário; "Gerar novo link" (de contorno, pergunta antes) e "Desligar" (discreto, pergunta antes).
- **Como adicionar:** iPhone ou Mac e Google Agenda, em dois passos, e o aviso do que o link mostra (rota, horário e voo; sem localizador nem valores).

## Passagem

A passagem abre para olhar (`/app/passagens/{id}`); "Editar" (`?editar=1`) e a ajuda com voo cancelado (`?ajuda=1`) abrem na mesma tela. Textos de `src/lib/trips/passagem.ts`.

- **Bloco principal:** o céu do próximo trecho (ou do último, se já passou), o resumo ("Gol, ida e volta", "Ônibus, só ida"), cada trecho com "Ida, amanhã, quarta 02/12", a hora grande, a rota e "chega 08:05, voo G3 1020" (ônibus: os pontos), o check-in do próximo trecho (a mesma peça do Início, `src/components/checkin.tsx`) e o localizador com botão de copiar.
- **Compra:** valor, quando e onde foi comprada, etiqueta, observações. Cancelada ou remarcada com ícone e palavra.
- **Prazo para desistir** (`[id]/prazo-para-desistir.tsx`): "Dá para desistir desta sem custo até sexta, 14h07.", com o relógio, num bloco próprio antes de Compra. Só com o e-mail da compra e dentro das 24 horas.
- **Ajuda** (`[id]/ajuda/`; textos de `src/lib/protecao/direitos.ts`): "Voo cancelado", a linha da viagem, "Você pode escolher" numerado, o pedido pronto com "Copiar pedido" (o único botão cheio), "Ver próximos voos" e o que a companhia deve enquanto se espera. Chega-se pelo aviso, pelo Início ou pela conversa.
- **Reembolsos e créditos** da passagem, com "Registrar reembolso ou crédito" recolhido.
- **No fim, discretos:** "Marcar como cancelada" (ou "Reativar") e "Apagar", que pergunta antes.

## Nova passagem e formulário

- **Nova** (`/app/nova`): "Já comprei | Quero comprar". Em "Já comprei", as abas "Colar texto", "Print ou PDF" e "Manual", sublinhadas, "Colar uma lista de passagens de ônibus" e "Importar do Gmail" (`?jeito=`). "Quero comprar" é o formulário de preço, abaixo.
- **Formulário** (`passagens/booking-form.tsx`, o mesmo em Nova e em Editar): "Só os campos com * são obrigatórios"; Companhia; os trechos ("Trecho 1"…, com De, Para e Partida obrigatórios; o asterisco fica fora do rótulo, que continua "De", "Para"…); a compra com localizador, data e valor à vista; "Mais sobre a compra" recolhido (onde comprou, vendedor, etiqueta, observações), aberto sozinho quando a compra é com milhas.
- **Com a rota:** "Adicionar trecho" (trecho faltando ou volta não comprada, em Precisa de você) abre Nova passagem em "Manual" com De e Para do trecho 1 já preenchidos (`?de=CGH&para=GIG`, validado em `src/lib/trips/rota-do-endereco.ts`). Na volta, o destino é o aeroporto de onde a ida saiu, se ele é da cidade de casa; senão o único aeroporto da cidade; com mais de um, fica em branco.
- **Aeroporto desconhecido:** bloco neutro com ícone e "Confira os horários", e a caixa "Conferi os horários". Nada de âmbar: amarelo é só do check-in.

## Ajustes

`/app/ajustes`, com peças em `ajustes/_partes/`.

- **Sua rotina** em cima: a semana desenhada numa faixa (`src/components/faixa-da-semana.tsx`), a ida e a volta em azul cheio e o tempo fora em azul claro, e o mesmo em palavras, com o teto. "Mudar ›" abre a tela dela.
- **Uma linha por ajuste,** dizendo como está agora (textos em `src/lib/conta/resumos.ts`): Gmail, Avisos, Calendário do celular, Você e feriados, Chaves, Conta e seus dados. A linha inteira é o toque e abre ali mesmo (`?ver=gmail`, `avisos`, `calendario`, `voce`, `chaves`, `conta`), uma por vez. Se a leitura falhar, fica só o nome.
- **"Configuração: 2 de 5 passos"** com a barra, enquanto faltar passo.
- **Conta e seus dados:** exportar, sair e, recolhido no fim, apagar a conta: "Apaga tudo, para sempre.", o campo "Digite APAGAR para confirmar" e o botão de perigo.

### Sua rotina

`/app/ajustes/rotina`: a faixa muda enquanto se escolhe; "Ida" e "Volta" com sete botões de dia e, para cada dia ligado, das que horas às que horas; "Teto por passagem" e "Aceita até"; aeroportos e companhias recolhidos. "Salvar" é o único botão cheio e, embaixo dele, a tela diz antes quantas buscas de preço repetidas vão parar.

## Quero comprar (preço fora da rotina)

### Lista

Fica em Viagens › "Fora da rotina". Peças em `monitor/_lista/`; textos de `src/lib/prices/lista.ts` e `src/lib/prices/feriadoes.ts`.

- **Cada uma:** nome; situação com ícone e palavra ("No alvo de R$ 250" em verde, "Perto do alvo", "Acima do alvo", "Sem checagem ainda", "Pausado", "A última checagem falhou" em vermelho), o preço grande à direita e uma linha de apoio ("seg 07/12 às 06:10, Gol. Caiu de R$ 264.").
- **Feriadões sem monitor,** em "Sugestão": "Monitorar todos ›" cria "Feriadões: ida SP → RJ" e "Feriadões: volta RJ → SP" (52 semanas), com teto e companhias da rotina. Nunca gera custo: com fonte de cota grátis passa a checar toda segunda; se nem assim couber, ou se a fonte cobra, usa a fonte grátis. Depois, uma confirmação com "Desfazer". A sugestão some enquanto existir monitor de feriadão, mesmo pausado.

- **Pergunta do teto** (`pergunta-do-teto.tsx`), em Viagens, acima das semanas e só quando há uma: o trecho e o teto de hoje, a pergunta em letra de placa, o motivo e dois botões de contorno, "Mudar para R$ 376" e "Deixar como está". A resposta vira uma linha com ícone no mesmo lugar.
- **Opinião sobre o preço** (`src/components/opiniao-do-preco.tsx`): na tela do trecho, em Fora da rotina, em Comprar e em cada preço por dentro: uma frase embaixo do preço, com a primeira palavra em destaque ("Barato" em verde; "Normal" e "Caro" em tinta). Fora de Fora da rotina, diz com quantos preços comparou.

### Por dentro

`monitor/_detalhe/page.tsx`, com peças em `monitor/_detalhe/_partes/`; textos de `src/lib/prices/detalhe.ts`.

- **Topo:** "‹ Viagens", o nome, a rota com os dias, a situação (a mesma peça da lista, com o preço grande) e o alvo em palavras, com até onde avisa "perto do alvo". Em "Quando este monitor checa", recolhido: a próxima checagem e quantas datas e consultas por mês. Sem data para checar, ou se vai custar, a frase fica à vista.
- **Ações de contorno:** "Verificar agora", "Editar", "Pausar" (ou "Retomar"). Nas duas buscas da rotina, também "Mudar a rotina", que muda ida e volta juntas.
- **Preços agora:** quando foi a última checagem e o bloco "Mais barato", com o único botão cheio, "Ver onde comprar". Embaixo, "Preço por data" em linhas: a linha inteira abre a compra numa aba nova; "Feriado perto" e o ônibus do dia viram notas em palavras, sem âmbar nem azul.
- **Depois:** o gráfico do menor preço a cada checagem, os avisos em linhas e, no fim, "Apagar" discreto, que pergunta antes.

### Formulário

`monitor/monitor-form.tsx` (o mesmo em Novo e em Editar), em peças em `monitor/_formulario/`; textos de `src/lib/prices/formulario.ts`.

- **Três blocos:** a rota, "Quando" e o preço-alvo.
- **Ordem:** Origem e Destino, Nome (opcional), Tipo (já em "Datas fixas ou janela de datas"; também "Toda semana" e "Feriado prolongado"), "Quando", Preço-alvo e margem, "Mais opções" recolhido e o botão cheio "Acompanhar o preço" (ou "Salvar").
- **Quando:** cada data com o dia da semana embaixo ("quinta, 10/12"), fora do rótulo; horário em "Sai a partir de" e "Sai até". No feriadão, um horário para cada dia ("Véspera" e "1º dia" na ida; "Último dia" e "Dia seguinte" na volta), já com os da ponte aérea. "Por quantas semanas acompanhar" (menos em datas fixas) e, embaixo, quantas datas e consultas por mês, em palavras. Sem data para checar, ou fonte que cobra: aviso neutro com ícone.
- **Mais opções:** companhias, conexão, duração máxima, "Checar" (frequência), fonte de preços e "Monitor ligado", com o resumo à vista ("Azul, Gol e LATAM · só direto · todo dia às 7h · fonte grátis").
- **Sem jargão:** nada de "horizonte", "requisição" ou "token".

## Dinheiro

`/app/dinheiro`: o ano em um número, quanto as compras economizaram ("Ver a conta", recolhido), o crédito que ainda dá para usar (só se houver) e o preço médio da ida e da volta. "Ver por companhia, canal e mês" (`?ver=gastos`) e "Créditos e reembolsos" (`?ver=creditos`) abrem ali mesmo. Peças em `dinheiro/` e `gastos/_partes/`; textos de `src/lib/trips/gastos.ts`.

- **Em 2026:** o total líquido do ano, grande, e "Pago R$ 900,00, menos R$ 200,00 de reembolso." (milhas, quando há).
- **Por mês da compra, em colunas** (`_partes/colunas.tsx`): até 12 meses seguidos, o maior e o último com o número em cima. "Ver mês a mês", recolhido, tem as linhas ("Novembro de 2026", com o pago e o reembolso embaixo só quando há reembolso ou milhas). O leitor de tela ouve o mês e o valor de cada coluna.
- **Em linhas, sem tabela:** por companhia, por canal, pessoal e trabalho, e preço médio por trecho (`SDU → CGH`, na letra de placa). O valor fica à direita, na letra de placa.
- **Barra fina** embaixo de cada linha de companhia, canal e etiqueta, na proporção do maior valor do grupo (`barras` em `src/lib/trips/visual.ts`); com uma linha só, sem barra. É apoio para o olho: o número diz tudo, e o leitor de tela a ignora. No computador, os grupos depois dos meses ficam em duas colunas.
- **Outra moeda:** uma frase antes das listas, dizendo o que ficou fora da soma. Conta sem passagem: o convite e "Nova passagem".

### Créditos e reembolsos

Em Dinheiro. A lista e o formulário são os mesmos dentro da passagem. Textos de `src/lib/trips/creditos.ts`.

- **Para usar**, em forma de bilhete: o saldo dos créditos válidos em reais, grande, quantos são e "O próximo vence em 10 dias: Azul, R$ 300,00."; por fornecedor só quando há mais de um.
- **Registros:** o fornecedor, a situação com ícone e palavra ("Recebido" e "Vale até…" em verde; "Vence em 10 dias" com relógio; "Vencido" e "Usado" apagados), a descrição em uma linha e o valor à direita. Ações discretas embaixo: "Ver passagem ›", "Atualizar saldo" (recolhido) e "Apagar", que pergunta antes.
- **Registrar crédito ou reembolso:** campos de 44 px, e "Registrar" é o botão cheio da tela. Dentro da passagem, o mesmo formulário com o botão de contorno.

## O que cada ajuste abre

Textos de situação em `src/lib/integrations/situacao.ts` e `src/lib/notify/situacao.ts`.

- **Você e feriados** (`perfil/`): um bloco com ícone para cada grupo: "Você" (nome, conta do Google, cidade onde mora), "Feriados no calendário" (estado, cidade e as chaves de ligar em linhas) e "Silêncio dos avisos" ("Começa às", "Termina às" e a barra das 24 horas, que muda enquanto se escolhe). O fuso ("Mais opções") e o que acontece com o que a IA lê ficam recolhidos. "Salvar" é o único botão cheio; erro diz o campo em palavras.
- **Avisos** (`notificacoes/`): "Onde avisar" com uma linha por canal (Telegram, Notificação no celular, E-mail): o ícone, a chave de ligar, a situação com ícone e palavra e a ação ("Conectar Telegram", "Ligar neste aparelho", "Cadastrar em Chaves ›"). Canal que não pode entregar, pela mesma regra do envio, fica com a chave desligada e travada ao lado do que falta; se nenhum entrega, o topo diz "Nenhum aviso vai chegar agora". Ligar o celular já liga a chave. Embaixo, "Salvar", o único botão cheio, e "Sobre o que o app avisa" recolhido. Depois "Silêncio" (a barra das 24 horas e "Mudar o horário de silêncio ›"), "Testar" (contorno) e "Últimos avisos" (3 à vista, o resto recolhido), cada um com o título, a situação ("Entregue pelo Telegram e no celular"; "Não entregue depois de 6 tentativas", em vermelho) e a hora de Brasília.
- **Gmail** e **Chaves** (`integracoes/`): o Gmail num bloco, com a situação, para que serve, "O que o app lê e como desligar" (aberto antes de conectar, recolhido depois) e "Conectar o Gmail" como único botão cheio (conectado: "Procurar passagens no Gmail" de contorno). "Chaves" em linhas: ícone, nome, para que serve, situação ("Ativa, termina em …FIC", "Não cadastrada", "Não funcionou, cadastre outra") e, discretos, "Cadastrar chave ›" (recolhido, com o campo e "Salvar chave") e "Remover chave", que pergunta antes. Por último, o gasto com a leitura por IA: "N de 30 leituras hoje" grande, com a barra.

## Entrada de dados: Importar do Gmail, Lista de ônibus e Conferir

Textos de `src/lib/mail/revisao.ts` e `src/lib/trips/conferir.ts`.

- **Importar do Gmail** (`passagens/importar/`, peças em `_partes/`): em Nova (`?jeito=gmail`); um bloco principal para a etapa da busca (sem Gmail: "Conectar o Gmail" em Ajustes; parada: "Procurar passagens no meu Gmail"; contada: o custo, "Depois, ler sozinho…" e "Confirmar e ler com IA"; andando: a barra e "Cancelar a varredura", discreto). Sem a chave da Anthropic, uma linha "confira" com "Cadastrar em Ajustes ›". A revisão: "3 passagens encontradas: 2 novas e 1 já cadastrada" e uma passagem por linha (caixa, rota na letra de placa, "qua 09/12/2026 às 07:00", companhia, localizador e valor, "Nova, e-mail de…", o ano suspeito como "confira" e "Abrir no Gmail ›"); "Importar marcadas" é o botão cheio.
- **Lista de ônibus** (`passagens/onibus/`): "‹ Nova passagem", o exemplo numa faixa `fundo-sutil`, o campo e "Gravar passagens". Depois de gravar, "Ver as viagens ›".
- **Conferir** (`conferir/`): "‹ Início"; um assunto por item, separado por fio, com "Confira a data" ou "Compra repetida" (ícone e palavra), o título com as datas completas, a sugestão e as viagens em linha de viagem (a nota diz companhia, localizador, valor e a data da compra). Ações de contorno ("Mudar o voo para 2027", "O voo está certo: ajustar a compra"); apagar é discreto, em vermelho, e pergunta antes. "Apagadas" em linhas, com "Restaurar" discreto. Sem nada: "Tudo certo". A peça antiga `FlightLine` saiu.

## Páginas soltas

- **Página inicial** (`src/app/page.tsx`): o nome grande, um exemplo do próximo voo (o céu, a hora em destaque, as cidades, "Check-in aberto"), "O que o app faz" em linhas e "Entrar com Google", o único botão cheio. Embaixo, "Código no GitHub ›" e "Política de Privacidade ›".
- **Entrada** (`login/`): a marca, "Entrar", o que o app usa da conta Google e "Entrar com Google", o único botão (cenário C1). Erro em bloco de problema. "‹ Página inicial" discreto.
- **Privacidade:** o texto aprovado, com títulos na letra de placa e os links de fora em linhas próprias.
- **Não encontrada** (fora e dentro do app): o que houve, "Ir para o Início" e um caminho discreto. Dentro do app, o texto continua com "pode ter sido apagado" (cenário C7).
- **Carregando** (`app/loading.tsx`): esqueleto com o título, o bloco principal e linhas com fio, nas cores com nome; o pulso só sem `prefers-reduced-motion`.
- **Erro** (`components/error-view.tsx` e `global-error.tsx`): "Algo deu errado" com ícone, "Tentar de novo" e "Ir para o Início ›"; o código do erro em `apagado`.
- **Sem conexão** (`offline/route.ts`, sem React; no dia do voo, ver "Dia do voo"): as cores e os cantos do app repetidos na página; o próximo voo com a hora grande ao lado da rota, o dia e a chegada, o localizador; "Depois" em linhas com data, hora e rota (cenário C6).

## Peças restantes

- **Gráfico de preço** (`components/price-chart.tsx`): a linha do menor preço em `ceu-medio`; a faixa "no alvo ou abaixo" em `sucesso` bem claro, com a linha tracejada e "alvo R$ 250,00" em `sucesso`. O ponto perto de feriado é vazado e maior (forma, não cor), com a legenda em palavras.
- **`Card` com `tone="warn"`** vira bloco neutro (`fundo-sutil`); **`Badge`** "warn" fica neutro e "ok" usa `sucesso` com texto `superficie`.

## Aviso de "salvo"

Peça `components/aviso-salvo.tsx`; textos e validação em `src/lib/aviso-salvo.ts`.

- **Uma linha discreta**, com ícone e palavra (`Estado` tom `ok`), `role="status"`, **sem animação** (regra 9).
- **Passagem e monitor:** ao salvar, a tela seguinte abre com `?salvo=1` e mostra "Passagem salva." ou "Monitor salvo." logo abaixo do caminho de volta; várias passagens de uma vez vão para Viagens com "3 passagens salvas.". O parâmetro sai do endereço assim que o aviso aparece: recarregar não repete. Valor estranho no endereço é ignorado.
- **Crédito e perfil:** o aviso aparece no próprio formulário ("Registrado.", "Perfil salvo."), com a mesma peça.
