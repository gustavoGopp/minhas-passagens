# Cenários de aceitação

C1 a C10 aprovados pelo dono em 27/11/2026; C11 e C12 propostos em 30/11/2026 e C13 em 01/12/2026, à espera da etiqueta; C14, C15 e C16 (textos aprovados na repaginação em 01/12/2026) entram com a etiqueta do seu pull request. Cada cenário tem um teste com o código no título (C1 a C7, C11 e C13 a C16 em `tests/e2e/`, C8 em `tests/integracao/agendador.test.ts`, C9 e C10 em `tests/integracao/extracao-limites.test.ts`, C12 em `tests/integracao/preco-onibus.test.ts`); `scripts/cenarios.test.mjs` confere a ligação. Mudar este arquivo pede a etiqueta `aprovado-pelo-dono` no pull request.

## C1 — Entrar só pelo Google

- **Dado** que não entrei no app
- **Quando** abro qualquer página do app
- **Então** vou para a tela de entrada, cujo único caminho é "Entrar com Google"
- **E**, já tendo entrado, a tela de entrada me leva direto ao início

## C2 — Passagem em reais

- **Dado** que entrei no app
- **Quando** cadastro uma ida e volta Santos Dumont–Congonhas de R$ 1.000,00
- **Então** ela aparece com R$ 1.000,00 e os dois trechos
- **E** um valor ambíguo como "1,234" é recusado com mensagem, sem salvar

## C3 — Aeroporto desconhecido

- **Dado** que entrei no app
- **Quando** cadastro um voo saindo de um aeroporto fora das listas
- **Então** o app pede que eu confira os horários e só salva depois que marco "Conferi os horários"

## C4 — Próximo voo

- **Dado** que tenho um voo daqui a alguns dias
- **Quando** abro o início
- **Então** vejo o próximo voo com origem, destino e o horário local do aeroporto de partida

## C5 — Monitor de preço

- **Dado** que entrei no app
- **Quando** peço em "Quero comprar" um voo Santos Dumont → Congonhas com alvo de R$ 250
- **Então** ele aparece em Viagens com o alvo de R$ 250

## C6 — Sem internet

- **Dado** que já abri o app neste aparelho
- **Quando** fico sem internet e abro o app
- **Então** vejo o aviso "Sem conexão" e os próximos voos guardados, não a tela de erro do navegador

## C7 — Cada um vê o seu

- **Dado** que Ana e Bruno têm passagens
- **Quando** Bruno abre a lista ou o endereço de uma passagem da Ana
- **Então** não vê nada da Ana

## C8 — Aviso uma vez só

- **Dado** que o check-in de um voo abriu
- **Quando** o agendador roda várias vezes
- **Então** o aviso chega uma única vez
- **E**, se o envio falhar, chega na tentativa seguinte, também uma única vez

## C9 — E-mail com problema não é pago para sempre

- **Dado** que a leitura com IA de um e-mail do Gmail é interrompida no meio
- **Quando** o app tenta de novo nas rodadas seguintes
- **Então** a IA é chamada no máximo 3 vezes para esse e-mail
- **E** depois ele fica marcado como erro e não é cobrado de novo

## C10 — Teto diário da leitura com IA

- **Dado** que a leitura automática do Gmail está ligada
- **Quando** já houve 30 leituras com IA no dia
- **Então** os e-mails novos esperam, e a busca mostra que o teto do dia foi atingido
- **E** no dia seguinte a leitura continua, sem perder nenhum e-mail
- **E** enviar print, PDF ou texto também respeita o teto
- **E** a busca completa que eu confirmo vendo o custo não entra no teto

## C11 — Passagem de ônibus

- **Dado** que entrei no app
- **Quando** cadastro um ônibus de São Paulo para o Rio, com embarque na Barra Funda e desembarque no Leblon
- **Então** ele aparece no início como ônibus, com os pontos de embarque e desembarque
- **E** não há check-in para ele

## C12 — Voo barato em dia de ônibus

- **Dado** que tenho um ônibus numa rota que o monitor de preços acompanha
- **Quando** aparece um voo no preço-alvo no dia do ônibus ou no dia seguinte
- **Então** o aviso de preço diz "você tem ônibus nesse dia: vale trocar"
- **E** quem não tem ônibus nessa rota recebe o aviso sem essa frase

## C13 — Apagar pede confirmação

- **Dado** que abri uma passagem, um monitor, um crédito ou uma chave
- **Quando** toco em "Apagar" ou "Remover chave"
- **Então** o app pergunta antes
- **E** se eu desisto, nada é apagado

## C14 — Dia do calendário

- **Dado** que tenho um voo marcado num dia do mês
- **Quando** abro o mês em Viagens e escolho esse dia
- **Então** vejo o que há no dia, com o caminho para a passagem, e as ações "Monitorar preço nesta data" e "Adicionar feriado ou data"
- **E** o endereço guarda o dia aberto: o voltar do navegador fecha o dia e continuo no mesmo mês
- **E** um endereço com data que não existe, como 31 de fevereiro, mostra "Essa data não existe" e nenhum dia aberto

## C15 — Monitor de preço a partir de uma data

- **Dado** que abri um dia futuro no mês
- **Quando** escolho "Monitorar preço nesta data"
- **Então** o formulário de monitor abre no tipo "Datas fixas ou janela de datas", com esse dia preenchido
- **E** o monitor só é criado quando toco em "Acompanhar o preço"
- **E** em dia que já passou, em hoje e em dia a mais de um ano, essa ação não aparece

## C16 — Achar uma passagem

- **Dado** que tenho passagens futuras e antigas
- **Quando** abro a busca de Viagens e procuro por um localizador, um aeroporto ou uma companhia
- **Então** vejo só as passagens que combinam
- **E** todas as antigas aparecem na lista, não só as 10 últimas
- **E** quando nada combina, a tela diz isso e oferece limpar a busca

## C17 — Monitorar todos os feriadões

- **Dado** que não monitoro feriadões
- **Quando** toco em "Monitorar todos" em Viagens
- **Então** passo a ter um monitor de ida e um de volta para os feriadões dos próximos 12 meses, e a sugestão some
- **E** se toco em "Desfazer", os dois monitores somem e a sugestão volta

## C18 — Calendário no celular

- **Dado** que gerei o link do calendário
- **Quando** o calendário do celular lê esse link
- **Então** vejo os meus voos ativos, sem os cancelados
- **E** quando gero um link novo, o antigo para de funcionar
