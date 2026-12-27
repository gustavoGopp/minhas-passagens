# Decisões

Uma linha por decisão, com data e motivo, separada por assunto. Decisão trocada: a linha é atualizada e diz o que substituiu. O histórico do que foi construído está no Git e nos pull requests.

## Base do app, custo e segurança

- **29/10** Next.js 16 na Vercel Hobby; Supabase Free (login Google, Postgres com regras de acesso por linha); Vitest; Prettier. **Por quê:** Planos gratuitos; login e isolamento prontos.
- **29/10** Cada pessoa usa as próprias chaves de API (Anthropic, preços, Resend), cifradas no servidor com AES-256-GCM. **Por quê:** Gasto de um usuário nunca cai na conta do dono.
- **29/10** O original (texto, print, PDF) não é guardado: vai para a extração e é descartado. Preços: observações 180 dias, checagens 365. **Por quê:** Privacidade; banco gratuito de 500 MB.
- **02/11** Agendador: pg_cron do Supabase chama o app a cada 5 minutos; vigia diário pela Vercel. A reserva por Cloudflare não foi feita. **Por quê:** Custo zero; evita a pausa do Supabase.
- **02/11** Prévias da Vercel desligadas: só a main é publicada. **Por quê:** As prévias estouraram o limite do plano e pararam a produção.
- **03/11** Backup semanal em JSON, cifrado com GPG antes de virar artefato; 28 dias de retenção; restauração por workflow com simulação. **Por quê:** O Supabase gratuito não tem backup; repositório e registros públicos.
- **27/11** Toda tabela nova de `public` nasce com a proteção por linha ligada, por um gatilho no banco. **Por quê:** Tabela criada sem proteção ficaria aberta a qualquer usuário logado.
- **27/11** Falhas do servidor ficam só no banco (`registro_falhas`, 30 dias), com resumo no e-mail do vigia diário; sem Sentry por enquanto. **Por quê:** Decisão do dono; custo zero e nenhum fornecedor novo.
- **27/11** Sem segundo projeto Supabase por enquanto; a prévia antes da produção (P22) fica de fora e as capturas da CI bastam. **Por quê:** Decisão do dono; prévias já pararam a produção em 02/11.
- **27/11** Histórico de preço só o servidor grava; a chave de API cifrada nunca é lida pelo navegador, nem pelo dono. Entra numa segunda entrega, depois do app novo no ar. **Por quê:** Regras aprovadas pelo dono; impede forjar preço e alerta.
- **30/11** Dono da instância definido por `DONO_EMAIL` na Vercel, não por ser a conta mais antiga; sem a variável vale a regra antiga; valor errado não manda alerta a ninguém e vai para o registro de falhas. A segunda conta (decisão de 26/11) é do dono. **Por quê:** Pedido do dono: ele passou a usar a conta nova e os alertas iam para a antiga.
- **24/12** Um workflow diário confere `/api/jobs/saude`, público e sem dado de ninguém. **Por quê:** O vigia de dentro do app cai junto com o site e com o banco.

## Quem usa e o que vem primeiro

- **23/12** App só para o dono, por enquanto, e sem gasto novo. O cadastro de contas novas está fechado desde 26/11 (havia uma segunda conta não identificada; em 30/11 soube-se que é do dono) e o pacote "antes de abrir para outras pessoas" espera na issue 41, sem data. **Por quê:** Respostas do dono; abrir mexe em migração, cifra e regras de acesso.

## Passagens, valores e datas

- **29/10** Cada aeroporto é um lugar distinto (SDU ≠ GIG; CGH ≠ GRU ≠ VCP). **Por quê:** Entrevista.
- **29/10** Gastos pela data da compra; reembolso na data do recebimento. **Por quê:** Entrevista.
- **26/11** Valores: vírgula é centavo; ponto e 3 dígitos é milhar; ponto e 1 ou 2 dígitos é centavo; ambíguo é recusado (`src/lib/trips/money.test.ts`). **Por quê:** "1.000" era gravado como R$ 1,00.
- **26/11** Datas precisam existir; origem ≠ destino; chegada depois da partida; compra depois do voo é recusada no formulário e vai para Conferir na importação. **Por quê:** "31 de fevereiro" virava 4 de março.
- **26/11** Voo internacional: 73 aeroportos com fuso; fora das listas vale horário de Brasília com "Conferi os horários"; moeda original fora da soma em reais. **Por quê:** Suporte completo fica para depois.
- **27/11** Emissão com pontos: valor vazio, milhas e taxas em dinheiro conferidas pelo gabarito; a regra do app não muda, porque a soma de gastos já inclui as taxas. **Por quê:** Decisão do dono; valor igual às taxas contaria duas vezes.
- **01/12** Apagar passagem, monitor, crédito ou chave pede confirmação antes (C13). "Desfazer" fica de fora por enquanto; passagem vinda do Gmail continua podendo ser restaurada em Conferir. **Por quê:** Um toque apagava sem volta; desfazer para o resto pediria mudança de banco.
- **24/12** Voo de antes do próprio e-mail não vai para "Já passaram". **Por quê:** O ano pode ter sido lido errado, e a limpeza apagaria uma viagem que ainda vem.
- **24/12** Voo já feito só pede conferência da data com mais de 180 dias entre ele e a compra. **Por quê:** Abaixo disso não há o que corrigir; acima, costuma ser o ano lido errado (regra aprovada pelo dono).
- **25/12** A situação "Remarcada" fica no banco, sem botão na tela: a mudança de voo já troca o horário na própria passagem. O lembrete da volta não comprada também não ganha aviso novo: a frase "Tudo certo até" e o resumo de domingo já dizem o trecho que falta.
- **25/12** "Hoje", para crédito a vencer, é o dia de Brasília, não o do servidor. **Por quê:** Depois das 21h o aviso contava um dia a menos.

## Ônibus

- **30/11** Passagem de ônibus: o trecho leva o código `BUS` no lugar da companhia, guarda ponto de embarque e desembarque e usa o aeroporto de referência da cidade em origem e destino. Sem check-in; sem chegada informada conta 6h30. Ônibus e voo não se misturam na mesma passagem. **Por quê:** Pedido do dono; um código só evita tipo e companhia discordarem.
- **30/11** O monitor continua olhando os dias em que há ônibus. Voo no alvo no dia do ônibus ou no dia seguinte, na mesma rota, ganha "você tem ônibus nesse dia: vale trocar" no aviso e na tela (exemplos em `src/lib/prices/onibus-no-dia.test.ts`). **Por quê:** Pedido do dono: troca o ônibus se o voo ficar barato.
- **30/11** Várias passagens de ônibus entram por lista colada (uma por linha, sem IA); um erro recusa a lista inteira; a que já existe é pulada. Dados de viagem do dono não entram por migração. **Por quê:** O repositório é público; a leitura de print não conhece ônibus.
- **24/12** Ônibus no calendário do celular sai sem local; mostrar o ponto de embarque depende do sim do dono. **Por quê:** O app dizia "Santos Dumont" para um ônibus; o link do calendário pode vazar.
- **25/12** Bilhete ou lembrete de ônibus não vira passagem pela leitura do Gmail: ônibus continua cadastrado à mão, pela lista ou falando com o app. Ler ônibus sozinho é função nova e fica para o dono decidir.

## Gmail e importação

- **03/11** Gmail só de leitura, em passo separado do login; só metadados dos e-mails no banco; importação em lote com revisão. **Por quê:** Cadastrar à mão era a barreira.
- **26/12** Sem voo ao vivo (atraso, portão, cancelamento). **Por quê:** O dono não quer pagar nada: a FlightAware pede cartão, e a fonte grátis (100 consultas por mês) avisaria com até meia hora de demora; ele preferiu ficar sem.
- **26/12** O cartão de embarque fica só no aparelho, no localStorage, em JPEG de até 2.000 px, e some ao meio-dia do dia seguinte ao voo. **Por quê:** É dado pessoal e o dono aprovou que não vá ao servidor; à meia-noite, o voo da noite atrasado ficaria sem cartão.
- **24/12** Mudança ou cancelamento lido de e-mail só avisa; o horário muda quando a pessoa confirma. Voo que sai em 24 horas avisa de madrugada. O aviso não espera a leitura terminar. **Por quê:** Tabela da quarta entrega (23/12).
- **24/12** Na leitura automática, e-mail que não existe mais sai da fila; Gmail fora do ar interrompe a rodada e vai para o registro de falhas. **Por quê:** Fila parada desde 22/12 sem ninguém saber.
- **24/12** E-mail que ficou na fila de uma leitura automática parada volta para a fila depois de 3 horas. O de busca completa ou cancelada só volta quando a pessoa pede uma busca completa nova, que confirma o custo. Chave recusada ou sem crédito não gasta mais o e-mail. **Por quê:** 785 e-mails tinham ficado para trás, sem ninguém saber.
- **24/12** E-mail dos últimos 7 dias preso numa busca completa com erro, ou numa leitura cancelada, volta para a leitura automática. **Por quê:** A leitura automática o leria de qualquer jeito; os antigos seguem esperando o custo confirmado.
- **24/12** Toda madrugada o app relê a lista de e-mails de 7 dias e põe na fila o que ficou para trás; a quantidade vai para o registro de falhas. **Por quê:** A leitura de sempre só pergunta o que chegou de novo.
- **24/12** Reconectar o Gmail refaz a busca dos últimos 30 dias e apaga a hora da última leitura boa. **Por quê:** O que chegou com o acesso cortado ficava para trás, e a frase diria "Tudo certo" sem ter lido.
- **24/12** "Lido até" é a última leitura do Gmail que deu certo ou, se há e-mail parado na fila desde antes, a hora em que ele entrou. **Por quê:** Em 24/12 a leitura dava certo e a fila estava parada havia dois dias.
- **24/12** E-mail que o app não conseguiu ler aparece em Importar, com o link do Gmail, até a pessoa dizer "Já conferi". O app não tenta de novo sozinho. **Por quê:** Um e-mail tinha ficado com erro sem ninguém saber; tentar de novo sozinho pode gastar mais leitura da chave da pessoa.
- **24/12** Voucher lido do e-mail espera em `import_candidates`, com `{ voucher }` no lugar do rascunho; quem lê passagens usa `src/lib/mail/candidatos.ts`, que o pula. Leitura sem IA. **Por quê:** Evita mudança no banco e custo; o formato da Azul é fixo.
- **24/12** "Dois bilhetes" só avisa com dois códigos da companhia ou duas agências diferentes. Agência e companhia juntas não avisam. **Por quê:** As duas mandam e-mail da mesma compra; alarme falso levaria a cancelar bilhete bom.
- **24/12** Mudança que pode ser de outra compra não vira alerta: a linha vem desmarcada, com aviso. Duas mudanças da mesma passagem viram uma linha só. **Por quê:** Três auditorias acharam horário sobrescrito e mudança perdida nos casos de dúvida.
- **24/12** Voo mudado por e-mail: o aviso do celular continua abrindo Importar, e o pedido pronto fica no Início. No cancelado, os dois abrem a ajuda. **Por quê:** O horário novo só vale depois de conferido; no cancelado, a pressa é escolher a saída.
- **25/12** A leitura dos e-mails não vê mais os endereços dos links (rastreio): gastavam espaço e podiam conter, por acaso, um número de voo. E-mail que ainda assim passa de 20 mil letras traz aviso; sem voo no pedaço lido, vai para os e-mails que o app não conseguiu ler.

## Leitura com IA

- **29/10** Extração: Haiku 5.5; nova tentativa com Sonnet 5.5 se a validação falhar; saída estruturada; o fuso vem da tabela de aeroportos, não do modelo. **Por quê:** Custo de centavos por mês.
- **27/11** Extração medida por gabarito de e-mails reais anonimizados (mais casos escritos a partir deles) neste repositório, corrigido por código campo a campo. Limite: aeroportos e partida 100%; localizador, chegada, valor e moeda 95%; caso inteiro 90%; injeção 5 de 5; propaganda sem passagem inventada. **Por quê:** Decisão do dono; prompt já mudou sem medir.
- **27/11** Gabarito da extração: os 26 e-mails de passagem do Gmail do dono (mai–nov/2026), anonimizados, mais 5 de injeção escritos sobre eles; remarcação e cancelamento ficam para quando houver e-mail real. **Por quê:** Decisão do dono; não havia e-mail desses dois tipos.
- **27/11** Lembrete de check-in conta como reserva; agência que não mostra o localizador da companhia deixa o localizador vazio (o número do pedido não serve para o check-in). **Por quê:** Decisão do dono.
- **27/11** Teto de 30 leituras com IA por dia, somando a leitura automática, o envio de print, PDF ou texto e, desde 24/12, as frases de "Fale com o app" (a busca confirmada fica fora); 3 tentativas por e-mail; o consumo real de cada chamada fica em `extracoes`. O app não guarda a frase. **Por quê:** Decisão do dono; e-mail preso podia ser pago várias vezes.
- **27/11** O e-mail vai ao modelo como JSON separado da instrução, e o prompt diz que é conteúdo de terceiros; modelo sem ferramentas e revisão do dono antes de importar. **Por quê:** Defesa barata basta: sem ferramentas não há canal de saída.
- **27/11** Mudar prompt, esquema, esforço ou modelo da extração exige uma rodada de verdade antes do merge; a CI compara a impressão digital do pedido com a da última rodada e repete as respostas gravadas. **Por quê:** Uma linha de prompt custou 3% à Anthropic sem os testes comuns perceberem.
- **27/11** A rodada de verdade roda só no workflow `avaliacao-extracao`, pela etiqueta `avaliar-extracao`, no ambiente `avaliacao-ia` que espera o clique do dono, com chave própria e limite de gasto; o resultado é gravado pelo GitHub. **Por quê:** O proxy da sessão não guarda chave da Anthropic; quem é julgado não escreve a nota.
- **27/11** A rodada só troca as respostas gravadas quando termina inteira; a trava de dado pessoal ignora caracteres invisíveis entre dígitos; número falso no gabarito nunca tem formato de cartão, CPF ou telefone. **Por quê:** Uma rodada parou no meio por um número falso de 16 dígitos e deixou metade das respostas apagadas.
- **25/12** No gabarito, o mesmo voo listado uma vez por pessoa conta como um trecho. Estrutura e situação pedem 100%, como aeroportos e partida: trecho inventado ou voo cancelado por engano são os erros mais caros. LATAM, conexão, dólar e duas pessoas são casos escritos para o teste, porque não há e-mail real.

## Preços e compra

- **03/11** Preços: Travelpayouts em todas as datas e SerpApi (Google Flights), com teto de 240 buscas por mês (o que o Google olha mudou em 04/12 e 25/12, abaixo). **Por quê:** O Travelpayouts sozinho quase nunca tem voo na janela de horário.
- **04/12** O Google Flights deixou de olhar os próximos 14 dias: uma busca de calendário por rota e por dia, de 60 a 150 dias à frente, e busca por data só nas até 4 datas mais baratas. Substitui a parte do Google da decisão de 03/11. **Por quê:** É onde os preços baixos aparecem; cabe no plano grátis (PR 155).
- **23/12** Busca do Google repartida entre monitores da mesma rota e do mesmo filtro de conexão. O preço fica sem checagem (`check_id` nulo) até a próxima checagem do outro monitor no mesmo dia. **Por quê:** Uma busca serve aos dois sem coluna nova no banco.
- **24/12** "Subiu" e "Caiu" em Preços comparam o preço da mesma data na checagem anterior; se a data não estava lá, a tela não diz nada. **Por quê:** O menor preço trocava de data (as datas do Google mudam todo dia) e a tela dizia "Subiu" sem nada ter subido.
- **24/12** Monitor de datas passadas é pausado pela limpeza diária, com um dia de folga por causa do fuso; trocar as datas o religa e o solta do feriadão de origem. **Por quê:** Checava todo dia sem ter o que checar; sem religar, a pessoa salvaria datas novas num monitor parado.
- **24/12** O menor preço de cada voo por dia fica em `precos_do_dia`, por rota e sem prazo. **Por quê:** A lista de compras de domingo precisa de meses de preços, e as observações saem com 180 dias.
- **26/12** Tudo o que o Google já manda fica em `google_do_dia`, por trecho e sem prazo: os 91 preços do calendário, todos os voos das datas buscadas e, quando vier, a faixa típica. Só guarda; não muda aviso nem tela. **Por quê:** O dono quer recomendações pelo histórico, e o que se joga fora não volta. Cerca de 180 linhas por dia, sem busca nova.
- **26/12** O app diz se um preço é barato, normal ou caro pelo histórico do trecho, pergunta sobre o teto e soma a economia (16 exemplos: https://claude.ai/artifact/93m23ArxxT6FtviLZMw3vH; código em `src/lib/prices/opiniao.ts`). O teto só muda com o toque, e a opinião não manda e-mail. Definido na construção: "bem abaixo do teto" é 10% ou mais; o teto novo é em reais inteiros e serve para voos perto e longe; na lista só aparece quem tem opinião, e o motivo de não ter fica na tela do monitor. Desde 27/12, no app com três abas, a opinião dos trechos da rotina fica na tela do trecho, e a pergunta do teto, em Viagens. **Por quê:** Pedido do dono: um preço pode caber no teto e ainda assim não ser bom.
- **24/12** Cada preço visto guarda a rota daquele momento (`price_observations.origin` e `destination`). **Por quê:** Trocar a rota do monitor mudaria a rota dos preços antigos no resumo.
- **25/12** Google olha uma viagem por dia entre as dos próximos 60 dias com ônibus ou que faltam comprar; nesse dia, 3 buscas de datas distantes em vez de 4. Exemplos em `src/lib/prices/viagens-proximas.test.ts`. **Por quê:** Escolha do dono; a fonte grátis via 3 das 12 datas de janeiro. 7 buscas por dia cabem no mês.
- **25/12** O link de compra dos avisos ("Comprar" desde 26/12) abre `/app/comprar`, que acha a página de compra daquele voo na hora (uma busca da SerpApi) e mostra o preço de agora; sem o número do voo, vale o link antigo. A página do monitor segue abrindo o Google Flights (pedido do dono em 03/12).
- **25/12** A página de compra só aceita o redirecionador do Google, prefere a própria companhia à agência e abre por formulário, como a SerpApi documenta. Não testada com a SerpApi de verdade antes da publicação.
- **25/12** A tela Comprar mostra, embaixo da companhia, a agência mais barata, só se custar pelo menos R$ 30 a menos. Alertas de preço e compra de mentira seguem iguais. **Por quê:** Escolha do dono; o preço já vinha na mesma busca. Em 4 voos vistos, a economia foi de R$ 19 a R$ 108.
- **25/12** A 123 Milhas e a MaxMilhas também aparecem, com o risco escrito; se uma é a mais barata, a próxima sem esse risco vem junto. Se a companhia não vende, o botão principal vai para a agência mais barata sem esse risco. **Por quê:** Escolha do dono ("Mostrar todas, com aviso"); as duas estão em recuperação judicial.
- **26/12** Aviso de preço só sai dentro do teto do monitor (alvo mais margem). "Menor preço já visto" e "abaixo da média de 30 dias" seguem no texto do aviso, mas sozinhos não geram um. O preço acima do teto continua gravado. Exemplos em `src/lib/prices/so-no-teto.test.ts`. **Por quê:** O dono recebia e-mail de passagem fora do preço e disse que não precisa saber; a tela já prometia "Avisa até" o teto.
- **25/12** Compras da semana (15 exemplos aprovados): só entra preço dentro do teto do monitor, no máximo 3; quinta ganha se custar até R$ 30 a mais que a sexta. Troca a lista "Falta comprar" do resumo de domingo. **Por quê:** O dono pediu teto de R$ 250 a R$ 260 e poucos avisos; uma mensagem por domingo basta.
- **25/12** Se a checagem do dia de algum monitor do sentido falhou, perdeu metade das consultas ou tem mais de 25 horas, o app diz "não consegui ver os preços", nunca "nada para comprar". **Por quê:** Falha de busca não pode parecer preço alto.
- **25/12** Compra de mentira: por 4 semanas a contar da primeira conferência de preço, o app anota o que compraria sozinho, sem comprar nada, e mostra o placar no resumo de domingo. Regras aprovadas pelo dono (https://claude.ai/artifact/7yhcxPn8TJS6xahchK5j6W); exemplos em `src/lib/mentira/`. O app segue sem comprar, pagar ou cancelar.
- **25/12** A compra de mentira confere todo dia os trechos com voo em até 21 dias e, dos outros, um por sentido por dia, em rodízio (até duas datas por trecho, se o preço novo mudar a escolha). Só usa as buscas que sobram depois de reservar 6 por dia para o calendário de preços até o fim do mês.
- **25/12** Domingo sem nada no resumo não ganha resumo só pelo placar: a regra é nenhum aviso a mais.

## Avisos, semanas e proteção da compra

- **29/10** Avisos imediatos: preço no alvo, check-in (abertura e 24h antes), passagem nova. Silêncio das 23h às 7h, menos o check-in de 24h. **Por quê:** Entrevista.
- **02/12** Início mostra até 3 avisos em "Precisa de você"; a lista inteira, com "Cheguei por outro meio", fica em `/app/avisos`. Tema escuro fica como está: três rodadas de paletas (9 opções) foram vistas e nenhuma agradou. **Por quê:** Pedido do dono: o Início virou quase só avisos; o escuro parecia pesado, mas nenhuma alternativa foi melhor.
- **24/12** A rotina da pessoa sai dos monitores semanais ligados e da cidade de casa, sem tabela nova. Um voo pertence à semana da ida ou volta mais próxima. Para "já comprado", Guarulhos vale como São Paulo e o Galeão como Santos Dumont; nas outras regras cada aeroporto segue sendo um lugar. **Por quê:** Evita migração e cadastro novo; tabelas da segunda entrega.
- **24/12** Comprado, para calar aviso: conexão de até 6 horas a caminho de outra cidade não conta como ida; volta até 48 horas depois da ida fica na mesma semana; dias distantes do mesmo monitor (segunda e quinta) são viagens separadas. A busca do Google segue pelo aeroporto exato (tabela de 04/12). **Por quê:** Auditoria da segunda entrega.
- **24/12** Duas idas (ou duas voltas) na mesma semana, sem a viagem contrária no meio, viram um aviso só, no lugar de "Trecho faltando". Quem voltou por outro meio responde no próprio aviso. **Por quê:** Tabela da quarta entrega (23/12); o dono tinha ônibus em 31/01 e voo em 01/02 e não sabia.
- **24/12** "Não viajo" é marcado por trecho, não por semana; comprar um dos trechos marcados volta a cobrar o outro; os avisos de preço do trecho marcado param (escolha do dono), menos nos monitores de datas e de feriadão. **Por quê:** Uma semana de trabalho pode pegar duas linhas da lista; cobrar a mais custa um toque.
- **24/12** A frase "Tudo certo até" vale até a véspera do primeiro trecho que falta, dentro de 4 semanas; o que falta vira alerta a 14 dias (escolha do dono). Exemplos em `src/lib/semanas/tudo-certo.test.ts`. **Por quê:** Tela calma quase sempre.
- **24/12** Compra protegida (18 exemplos aprovados): a hora das 24 horas vem do primeiro e-mail da compra; sem e-mail, o app não mostra hora nenhuma. **Por quê:** Digitada à mão, a compra não tem a hora do comprovante, e uma hora errada faria o dono perder dinheiro.
- **24/12** Próximos voos só com toque no botão, no máximo 2 buscas da SerpApi por toque e nenhuma sem saldo. **Por quê:** Plano grátis; a tela pode ser aberta várias vezes no aeroporto.
- **25/12** No Início, "Precisa de você" esconde só o que a frase já disse; o voo que mudou com direito a pedir algo, e o trecho para outra cidade, continuam na lista. Se a leitura das mudanças falhar, a frase não aparece. **Por quê:** Um "Tudo certo" sem ter lido tudo seria falso.
- **25/12** A volta cujos dias passaram sem compra fica em alerta no Início, se a ida foi feita e está no app. "Já voltei" usa a mesma marca do "Não viajo", sem coluna nova. **Por quê:** Pedido do dono: sem a compra, alerta; se já voltou, não importa como.
- **25/12** Atraso ou cancelamento contado ao app: só vale a frase inteira feita de palavras conhecidas; o resto vira pergunta, e a resposta mostra o que foi entendido. **Por quê:** Quatro conferências acharam frases lidas ao contrário ("pode ser cancelado", "mais 3 horas"). Uma pergunta a mais custa segundos; uma leitura errada custa um direito.

- **27/12** "Sua rotina" (ida, volta e teto escritos uma vez) não tem tabela: grava nos dois monitores semanais que já existiam. Salvar passa os dois para 21 semanas, com o mesmo teto, e desliga as buscas de datas repetidas, sem apagar nada. **Por quê:** Os preços já vistos continuam ligados às mesmas buscas, e uma cópia da rotina poderia discordar delas.
- **27/12** Comprou o domingo, a segunda da mesma semana para de avisar, também em busca de datas fixas; "Não viajo" idem. Troca a exceção de 24/12 ("menos nos monitores de datas"). Quem comprou ônibus segue recebendo preço de voo. **Por quê:** Exemplos 2, 3 e 4, aprovados pelo dono em 26/12.
- **27/12** Feriado colado na ida ou na volta abre dias a mais na busca (segunda de feriado em São Paulo: também a terça até 8h). Semana comprada ou com "Não viajo" não abre dia a mais. **Por quê:** Exemplos 7 e 4.

## Feriados

- **29/10** Licença MIT; calendário hebraico implementado no projeto. **Por quê:** A biblioteca pronta é GPL.
- **29/10** Feriados calculados no próprio app (nacionais por lei, estaduais e 6 cidades de base pública CC BY-SA, municipais à mão). **Por quê:** Sem depender de API em uso.
- **24/12** Os feriados da outra ponta da ponte aérea saem dos monitores semanais ligados, sem coluna nova no perfil. A cidade do trabalho é aquela em que a rotina passa os dias úteis, more a pessoa onde morar; só o feriado dela muda a viagem. Esconder o feriado no Calendário desfaz o efeito (issue 125; regras aprovadas pelo dono). **Por quê:** O perfil guarda um estado e uma cidade; coluna nova pediria migração.

## Fale com o app

- **24/12** Falar com o app usa IA (Haiku 5.5, chave do dono), por menos de R$ 1 por mês em uso normal. A IA só classifica a frase e aponta itens por códigos curtos; o app confere com os dados e com o dia escrito, e na dúvida pergunta. "Não viajo" e check-in valem na hora, com Desfazer; compra, cancelamento e preço-alvo esperam o toque. **Por quê:** Escolha do dono no cartão; a IA pode errar uma data, então ela nunca grava sozinha.
- **25/12** "Fale com o app" vira agente que consulta: a IA escolhe a consulta (viagens, gastos) e escreve a frase; o app monta os cartões e confere datas, preços e "comprada" antes de mostrar. Não ganha poder novo de gravar. **Por quê:** Aprovado pelo dono em cartão. A classificação em lista fixa não respondia "já comprei a do fim de semana?".
- **25/12** Continua no Haiku 5.5, esforço médio, até 6 passos e 45 s por frase, com teto de cerca de R$ 1 por dia. Só troca de modelo se ele reprovar na prova. **Por quê:** Estimado em R$ 5 por mês com 10 frases por dia; o Sonnet ficaria perto de R$ 97.
- **25/12** A prova tem 40 frases, 3 vezes cada: 100% nas armadilhas e 90% no resto. `prova.test.ts` falha enquanto não houver resultado aprovado para as mesmas instruções, ferramentas e modelo. **Por quê:** O dono só aceita pôr no ar depois da prova com a IA de verdade; mudar uma instrução pede prova nova.
- **25/12** A conversa não vai para o banco: fica na tela aberta e volta validada a cada envio, com as 6 últimas falas. **Por quê:** Sem migração e sem guardar o que a pessoa disse.
- **25/12** O microfone de "Fale com o app" usa o reconhecimento de voz do navegador e some onde não há suporte. A frase é enviada depois de 4 segundos sem falar, ou no toque; quem conta é o app (`src/lib/conversa/escuta.ts`). Se o navegador encerra antes, o app volta a ouvir e soma; se não consegue, a frase fica no campo para conferir. **Por quê:** Pedido do dono. É grátis e sem pacote novo; quem transcreve é a empresa do navegador (Google, no Chrome), dito em Privacidade. Na primeira versão (24/12), a frase saía pela metade na primeira pausa.
- **25/12** Na conversa, dois itens ou mais, ou "não vou usar", esperam o toque num cartão só; um pedido claro grava na hora. **Por quê:** Exemplos 5 e 7, aprovados pelo dono.
- **25/12** O plano não vai para o banco: volta da tela validado, e cada item é conferido de novo antes de gravar e lido de volta depois. **Por quê:** Sem tabela nova; semana comprada no meio do caminho é pulada, e "feito" só aparece se gravou.
- **25/12** "Não vou usar" é uma coluna em `flights` (`sem_uso`), com dois valores: não viaja ou vai de outro jeito. **Por quê:** O trecho só volta a ser cobrado se ele disser que vai de outro jeito.
- **25/12** Ligar monitor pela conversa cria um monitor de datas por sentido, com alvo, margem e horários do semanal, só na fonte grátis. **Por quê:** Não gasta as buscas do Google.
- **25/12** O monitor semanal não conta como "já vigiada"; só outro monitor de datas. **Por quê:** O semanal da fonte grátis só olha 8 semanas; sem isso, nada seria ligado.
- **25/12** A IA separa a frase em pedidos e copia as palavras de cada um; o app confere cada pedido com essas palavras e avisa de data dita que ficou sem resposta. **Por quê:** Uma parte da frase não pode provar outra, e pedido esquecido aparece.
- **25/12** A prova passou de 40 para 60 frases, com 14 armadilhas; a nota de corte é a mesma. **Por quê:** O que o app passou a fazer precisa ser medido.

## Telas

- **27/12** Aba Pessoas: buscas de preço para a família e os amigos, à parte da rotina (14 exemplos aprovados pelo dono, https://claude.ai/artifact/GhjccY2GkCiY92XJCfF3cs). Cada busca é um monitor com o nome da pessoa (`para`), e a leitura comum de monitores só devolve os sem nome. **Por quê:** Reaproveita a checagem, o histórico e o aviso; e o que for criado depois já nasce sem misturar.
- **27/12** Última entrega e pausa: nada de função nova até 01/03/2027, só conserto. **Por quê:** Escolha do dono depois da avaliação de fora (https://claude.ai/artifact/4fGznL2QVEFKUN3ZYbCrJw): o app está completo em funções e falta uso.
- **27/12** Cada trecho que falta diz compre, espere até tal dia ou vá de ônibus (13 exemplos aprovados; `src/lib/semanas/conselho.ts`). Acima do teto, a espera acaba 14 dias antes do voo, ou 30 no feriado. **Por quê:** O dono preferiu respeitar sempre o teto a pagar até R$ 300 perto da data; seis das oito viagens de janeiro já são de ônibus.
- **27/12** A comparação entre agência e companhia mora numa coluna de `google_do_dia`, e não em tabela nova; conta como busca "abrir". **Por quê:** Herda a mesma regra de acesso, e "conferir" reiniciaria as 4 semanas da compra de mentira.
- **27/12** O Vigia renova todo dia ele mesmo e o backup, com a permissão `actions: write` só nesse job; não religa o que foi desligado à mão. **Por quê:** O GitHub desliga agendamentos após 60 dias sem mudança, e o projeto vai parar.
- **27/12** Editar a busca de uma pessoa (nome, rota, dias ou conexão) cria outra no lugar da antiga; só o teto muda a mesma. **Por quê:** A revisão achou que o aviso na fila sairia com a rota nova e o preço da antiga.
- **27/12** Nas buscas das pessoas, qualquer horário e companhia, um teto só (sem margem) e só a fonte grátis; a ida e a volta são duas buscas. **Por quê:** Exemplos 1 a 5 e 13; as buscas do Google continuam todas para a rotina.
- **27/12** App com dez telas e três abas (Início, Viagens, Dinheiro); eram 26. Telas e 12 exemplos aprovados pelo dono ("Construir tudo", https://claude.ai/artifact/5EZy8yuPcFBX9XWpV3xQYj). Só o Piloto de preços saiu; o resto mudou de lugar, e o endereço antigo leva à tela nova por um desvio temporário. **Por quê:** Pedido do dono de deixar o app simples; o endereço antigo está em aviso e e-mail que já chegou.
- **27/12** O app anota que telas foram abertas em cada dia, sem quantas vezes nem o que havia nelas, e apaga em 90 dias. **Por quê:** Exemplo 12; o próximo corte se decide com dado, e contar vezes pediria alterar linha pelo navegador.
- **30/11** Visual atual aprovado; cores com nome em `globals.css` (`docs/DESIGN.md`); `dark:` novo só como exceção contada. **Por quê:** Decisão do dono; 510 pares repetidos à mão, trocados sem mudar nenhum pixel.
- **01/12** Visual "Painel de embarque" (A3) aprovado; substitui o "cartão de embarque" de 30/11. Entra por pull requests pequenos: primeiro a base (cores, letras Barlow, cantos), depois uma tela por vez. Cores com nome em hexadecimal, com contraste AA conferido por teste. **Por quê:** Pedido do dono: cara profissional e tela menos poluída; escolha feita por capturas lado a lado.
- **24/12** Visual "Janela": o céu da tela do dia do voo passa a acompanhar toda viagem futura; as anteriores ficam em linha simples. **Por quê:** O dono achou o resto do app técnico e cheio de texto. Com desenho, a lista das anteriores ficaria longa demais.
- **24/12** Azul do céu com sentido fixo (ação, item ativo, gráfico, comprado); amarelo segue só para prazo; tracejado só para o que falta comprar. **Por quê:** Cor que serve para tudo não diz nada; o tracejado foi o uso que o dono aceitou.
- **24/12** Nenhum pacote novo no visual: gráficos e desenhos em SVG próprio. **Por quê:** Grátis, leve e sem risco de pacote de fora.
- **24/12** Preços muda de forma pela quantidade: até 5 monitores, a lista com tudo; de 6 em diante, painel com placar, busca e linhas curtas. O filtro fica no endereço da página, sem gravar nada. **Por quê:** O dono vai monitorar muitas passagens; com poucos, ele aprovou a lista como está.
- **24/12** "Por data" mostra só o menor preço de cada dia e rota, mesmo com vários monitores na mesma data. **Por quê:** A pergunta ali é "quando está barato", não "qual monitor achou".
- **24/12** Os ajustes que ficam ligados usam chave de liga e desliga, mas continuam caixa de marcar por dentro, e só valem ao tocar em Salvar. **Por quê:** Muda a cara, não o funcionamento nem o leitor de tela.
- **24/12** Formulário com ação do servidor usa `semApagar` (`src/components/sem-apagar.ts`); quem quer limpar depois de salvar limpa à mão. **Por quê:** O React limpa o formulário no fim da ação: a cidade antiga voltava no Perfil e a passagem desmarcada voltava marcada em Importar.
- **24/12** Tela do dia do voo: a mesma função (`capaEm`) decide com e sem internet, copiada como texto para a página guardada no aparelho. **Por quê:** Duas cópias da regra acabariam discordando.
- **24/12** Na tela do dia, e-mail de cancelamento por conferir diz "Este voo pode ter sido cancelado", e não "horário pode ter mudado"; a comparação de aeroportos não conta ônibus, conexão nem o mesmo voo de outra pessoa. **Por quê:** A tabela do dono fala só em mudança; dizer "horário" para um cancelamento enganaria.
- **24/12** "Madrugada" na tela do dia: ela começa à meia-noite ou 6 horas antes da saída, o que vier primeiro. **Por quê:** Vale para voo e ônibus e dá os dois exemplos da tabela (7h e 0h30).

## Como trabalhamos

- **26/11** Base de trabalho em 39 mudanças e 6 etapas, a partir de pesquisa com 231 achados: https://claude.ai/artifact/DgjhGFEUdzvop9dWE2Q7wU. **Por quê:** Sair do amador sem repetir a documentação maior que o produto.
- **26/11** Regra de negócio nasce de tabela de exemplos aprovada pelo dono; o teste é escrito antes e visto falhar. **Por quê:** 249 testes verdes conviviam com três erros de regra.
- **26/11** Mudança em zona sensível passa por revisor que não participou da escrita. **Por quê:** Na etapa 0 ele achou 19 problemas, 2 graves.
- **26/11** Produção só pela main, em dois ambientes do GitHub: `producao-rotina` (sem aprovação) e `producao-risco` (com aprovação do dono). **Por quê:** Qualquer branch rodava SQL como dono do banco.
- **26/11** Credenciais de produção com nomes `PROD_...`, só nos ambientes. **Por quê:** Sem ambiente configurado, o job falha em vez de rodar sem proteção.
- **27/11** `CLAUDE.md` curto e escrito à mão; o que não admite exceção vira hook, permissão ou teste; procedimento vira skill. **Por quê:** Arquivo gerado ou longo piora o resultado; texto não garante.
- **27/11** Estado em `docs/ESTADO.md` com teto de uma tela; pendências em issues; o histórico fica no Git. **Por quê:** O arquivo de estado anterior tinha 284 linhas e era lido em toda sessão.
- **27/11** Pacote novo só com aprovação do dono; versões com menos de 7 dias não entram; scripts de instalação desligados. **Por quê:** Ataques recentes no npm rodaram na instalação.
- **27/11** Ordem de produção: CI verde na main → clique do dono se houver migração → migração e registro numa transação → app publicado pelo gancho da Vercel. **Por quê:** Migração e publicação saíam em paralelo, sem aprovação.
- **27/11** Migração que retira acesso (revoke, policy apagada) é segunda entrega: só depois que o app que não precisa mais do acesso estiver no ar. **Por quê:** A migração roda antes da publicação; a revisão em sessão limpa da 2b achou o app antigo quebrando nessa janela.
- **27/11** Testes de banco, de fluxo e de ponta a ponta rodam num Supabase local (Docker) na CI, só com dados fictícios; a ferramenta entra por versão fixa conferida pelo hash. **Por quê:** O banco falso aceitava tudo; a ação oficial instala pelo npm com passos extras.
- **27/11** Cenários de aceitação, gabaritos e regras de acesso aprovadas só mudam com a etiqueta `aprovado-pelo-dono`, conferida por checagem que roda a versão da main. **Por quê:** Agentes passam nos testes que veem; quem é julgado não pode mudar o que julga.
- **27/11** Travas do agente dizem o que pode (lista curta), não o que não pode; são proteção contra descuido, e a barreira é a regra da main e os ambientes. **Por quê:** A revisão achou 11 formas de contornar as listas do que não pode.
- **27/11** Chave de serviço só nos arquivos de uma lista curta (`scripts/chave-de-servico.mjs`), conferida por lint e teste. **Por quê:** Eram 21 usos com o filtro por pessoa feito à mão.
- **27/11** Gravação no banco com o erro ignorado é recusada pelo lint; falha vai para o registro. **Por quê:** 27 gravações ignoravam erro.
- **30/11** Travas de lint com mensagem que diz o que fazer: `process.env` só em `src/lib/env.ts`; dado de fora validado com zod, sem `as` sobre `.json()`, `JSON.parse` ou `as unknown as`; `src/lib` não importa telas; navegador não importa módulo do servidor; função até 150 linhas, com teto herdado que só desce. **Por quê:** O agente se corrige lendo o erro; arquitetura mantida sem ninguém ler código.
- **30/11** Mutação semanal (Stryker) e testes de propriedade (fast-check), pacotes aprovados pelo dono. Em 25/12 o alcance passou a incluir alertas, gastos, check-in e importação, e o piso subiu de 70% para 85% (`docs/piloto-mutacao.md`). **Por quê:** O piloto passou no critério escrito antes: 69 segundos e achou "1250" sem teste.
- **30/11** Faxina só quando o dono pede (skill `faxina`), sem agendamento; o resultado é um relatório em issue. **Por quê:** Decisão do dono; agendada, gastaria a cota sozinha.
- **30/11** Skill nova só depois de erro repetido; as oficiais do Supabase e do Next ficam de fora; `conferir-no-app` é piloto. **Por quê:** Estudo mediu ganho pequeno; skill de fora é conteúdo de fora, como pacote.
- **30/11** A cada modelo novo, rever o arreio uma peça por vez (skill `rever-arreio`); o nome do modelo é dito na conversa, não gravado no repositório. **Por quê:** Cortar tudo de uma vez não funcionou; regra da plataforma.
- **23/12** Poucas entregas grandes, uma por tema, com um commit por assunto. Substitui "um pull request por etapa" (26/11). **Por quê:** Pedido do dono: menos contato e menos merges para ele.
- **23/12** O Claude junta o PR com tudo verde, auditoria sem achado grave e telas conferidas. Banco, workflows e travas continuam com o dono. Vale depois da entrega que traz esta regra, que o dono junta. **Por quê:** Decisão do dono; a conferência é código (`.claude/hooks/juntar.mjs`).
- **23/12** Seis tabelas de exemplos aprovadas (https://claude.ai/artifact/5oGC9FsbvNHZKcjakfNL4Y): limite do Google, dois monitores no mesmo voo, trecho faltando, alarmes falsos, passagens sem valor e taxas no corretor. **Por quê:** Cada linha virou teste; mudar uma pede a aprovação dele.
- **25/12** Erro que chegou ao dono vira um dia da passageira inventada (`tests/integracao/passageira/`): o teste diz o que ela deveria ver e só entra depois de falhar no código da época. Só erros que aconteceram ou por pouco não aconteceram, com datas de voo, vendedores e valores inventados; sem rodada diária nem semanas simuladas. **Por quê:** Os testes de cada peça passavam enquanto a leitura do Gmail ficou dois dias parada.
- **25/12** Arquivo grande só é dividido quando isso ajuda a testar ou a mudar com segurança. Foram divididos o agendador (`src/lib/jobs/`) e a leitura do Gmail (`src/lib/mail/sincronizacao.ts`). Ficaram como estão: `juntar.ts` (regra pura, bem testada), `calendario-piloto.ts` e `src/lib/prices/repo.ts` (um assunto cada, em funções pequenas) e o formulário da passagem (12 peças pequenas, só de tela). **Por quê:** Tamanho sozinho não é defeito; dividir por dividir espalha uma regra em vários lugares.
- **25/12** TypeScript 7, ESLint 10, web-push 4 e fast-check 5 (versões principais) ficam para depois; o Playwright também, porque segue o navegador instalado na sessão. **Por quê:** Nenhuma traz conserto de segurança para o app; web-push mexe no envio dos avisos e só se confere num celular de verdade.
- **25/12** Os limites conhecidos de cada parte saíram do `ESTADO.md` para `LIMITES.md`. **Por quê:** O `ESTADO.md` tinha 60 linhas, mas 17 mil letras: cabia na conta e não na tela.
- **26/12** O que avisa e quando: 16 exemplos aprovados pelo dono (https://claude.ai/artifact/2UkzxgzW7s6Yntf2BASCss). Na hora, só o que pede uma ação agora, com botões; o que pode esperar vai no resumo de domingo; feriado, preço acima do teto e falha técnica ficam sem aviso. Substitui o e-mail diário de falhas (27/11), os avisos de feriado e o aviso mensal do limite do Google (23/12, tabela 1, linha 2). **Por quê:** De 100 e-mails em um mês, uns 17 pediam algo dele.
- **26/12** Cada aviso sai por um canal: celular, Telegram ou e-mail, nesta ordem, e o seguinte só se o anterior falhar. O "Enviar teste" continua usando todos. **Por quê:** Pedido do dono de receber cada notícia uma vez.

## Incidentes e a trava que ficou

- **02/11** Login falhando: migrações não aplicadas, URL do site errada e segredo do Google trocado. **Trava:** Migração automática no merge; diagnóstico `auth-config`.
- **02/11** Produção parada: prévias de cada branch consumiram o limite diário da Vercel. **Trava:** `vercel.json` publica só a main.
- **02/11** Avisos registrados como enviados sem nenhum canal configurado. **Trava:** Aviso só conta como enviado quando um canal entrega (`src/lib/notify/delivery.ts`).
- **03/11** 15 voos com data de compra depois do voo; o ano era lido errado no e-mail. **Trava:** Tela Conferir passagens; a extração tenta de novo com o modelo forte.
- **26/11** Um valor de exemplo num teste tinha formato de chave do Stripe e o GitHub recusou o envio. **Trava:** Valores de exemplo sem formato de fornecedor; proteção de segredos do GitHub ligada.
- **27/11** A primeira versão das travas deixava enviar código para a main por caminhos não vigiados. **Trava:** Travas reescritas com 126 casos de teste; envio de arquivos pela API do GitHub negado ao agente.
- **27/11** Login com Google recusado (`redirect_uri_mismatch`): o endereço de retorno do Supabase faltava no cliente do Google, que fica noutra conta Google do dono. **Trava:** Seção "Não consigo entrar no app" em `docs/EMERGENCIA.md`, com o caminho até o cliente certo.

## Entrevista de 29/10 (resumo)

- **Objetivo:** uso pessoal primeiro; depois outras pessoas, vitrine e possível produto. Sem prazo.
- **Rotina:** ponte aérea SDU e CGH toda semana. Rio para São Paulo na segunda até 8h ou domingo à tarde; São Paulo para o Rio na quinta a partir das 18h ou sexta até 13h.
- **Companhias e canais:** Azul, Gol e LATAM; site da companhia, agências online, milhas e agência corporativa.
- **Dores:** monitorar preço à mão, esquecer check-in, comprar duplicado ou trecho errado, não saber gastos e créditos.
- **Orçamento:** até R$ 50 por mês, gastando o mínimo.
- **Fora da primeira versão:** monitor internacional, WhatsApp, compra dentro do app, raspagem de sites, resumo diário.
