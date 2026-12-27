# O que cada parte faz e onde ela para

Limites conhecidos, por assunto. Leia o do assunto antes de mexer nele. Mudar uma regra pede tabela de exemplos aprovada pelo dono; os exemplos aprovados estão nos testes citados. Limite resolvido sai daqui.

## Importação do Gmail

- Vários e-mails da mesma passagem viram uma linha; com a passagem já cadastrada, o e-mail só mexe nos trechos que cita e mostra "antes e depois". Junta sozinho só com o mesmo código, ou agência e companhia com candidata única. Tudo que tira trecho, vem sem código, de outro código ou de e-mail mais antigo que a última mudança da passagem vem desmarcado, com aviso. Exemplos nos testes de `src/lib/mail/`. A lista de limites está na issue 161.
- Mudança de voo, passagem sem código, dois bilhetes e voucher: exemplos em `src/lib/mail/sempre-certas.test.ts`, `src/lib/mail/mudancas.test.ts` e `src/lib/mail/voucher.test.ts`. A mudança só é ligada no mesmo dia e rota; até 3 dias perto, a linha vem desmarcada, com aviso, sem alerta no Início. Mudança sem código para outro dia, ou de passagem "Remarcada" ou com o pedido da agência no app, ainda pode entrar como passagem nova. Com mudança ou cancelamento por conferir, o aviso de dois bilhetes espera. Cancelamento em passagem sem código fica só na lista. Voucher, só no formato da Azul e só de e-mail lido a partir de 24/12.
- O caminho inteiro nunca foi testado com e-mail real de cancelamento.
- Com o Gmail desconectado por mais de 30 dias, o que chegou antes disso não é lido. E-mail recente de uma leitura cancelada volta à fila só na conferência da noite.

## Leitura com IA

- Medida por um gabarito de 42 casos em `tests/gabaritos/extracao/`; LATAM, conexão, dólar e duas pessoas foram escritos para o teste. Compara também companhia e número do voo, e trecho inventado reprova. Mudar prompt, esquema ou modelo exige rodada de verdade (etiqueta `avaliar-extracao`).
- Teto de 30 leituras por dia, reservadas no banco antes da chamada, divididas com "Fale com o app".

## Preços e compra

- Uma vez por dia, uma busca de calendário do Google Flights (SerpApi) por rota, de 60 a 150 dias à frente; as até 4 datas-alvo mais baratas (2 por sentido) ganham a busca por data, pulando datas em que já há passagem. O Google olha também uma viagem por dia (2 buscas) entre as dos próximos 60 dias com ônibus ou que faltam comprar; nesse dia as distantes ficam com 3.
- No dia em que o Google não olha a data, vale a fonte grátis, que pode mostrar preço antigo e até repetir um aviso já dado.
- Teto de 240 buscas por mês; gasto esperado de até 217. No piloto de 04/12, o calendário de CGH→SDU voltou vazio; se continuar, a rota entra em rodízio. Conferir com o diagnóstico `piloto-calendario.sql`.
- **Histórico do Google** (`google_do_dia`): começa no dia em que a tabela entrou no ar, sem recuperar os dias anteriores. Os preços do calendário são o menor do dia inteiro, não o dos horários do dono. Não se sabe ainda se o Google informa a faixa típica na ponte aérea; conferir com `google-do-dia.sql`. As buscas da compra de mentira e da tela Comprar não entram.
- **Rotina** (12 exemplos aprovados em 26/12/2026, https://claude.ai/artifact/5EZy8yuPcFBX9XWpV3xQYj; testes em `src/lib/rotina/`, `src/lib/semanas/na-busca.test.ts` e `tests/integracao/rotina.test.ts`): vale para uma ida e uma volta por semana, com um teto só. O app olha 21 semanas depois que o dono salva "Sua rotina" uma vez; até lá, valem os monitores como estão. Preço de fora das 8 primeiras semanas depende da fonte grátis ter visto a data, e muitas aparecem sem preço. Busca de datas fixas só é desligada como repetida se cabe inteira na rotina e não pede mais do que ela (teto maior, conexão, outra companhia); busca semanal só se for dos mesmos aeroportos. Intervalo longo que viraria mais de 20 pedaços fica como está, com busca repetida. Uma checagem olha até 60 datas: com três dias por sentido são 20 semanas, com cinco são 12, e a tela da rotina diz quantas. A busca da rotina pode ser pausada ou apagada na tela dela; ligar de novo é à mão, em Viagens › "Ver paradas".
- **Aba Pessoas** (14 exemplos aprovados em 27/12/2026, https://claude.ai/artifact/GhjccY2GkCiY92XJCfF3cs; testes em `src/lib/pessoas/` e `tests/integracao/pessoas*.test.ts`): só a fonte grátis, uma vez por dia, que em muita data não tem preço e pode mostrar um antigo; o preço de agora só ao tocar em Comprar. Preço e teto são por pessoa e por trecho. "Fale com o app" não vê estas buscas. Passagem comprada para outra pessoa com o Gmail do dono ainda pode aparecer em Conferir. Não diz se o preço é barato ou caro.
- **Barato, normal ou caro:** compara com o que o app buscou, não com o mercado inteiro, e o app busca primeiro as datas mais baratas. Precisa de 8 datas de voo diferentes; para voos a até 60 dias, a base só começou em 25/12. Não prevê se o preço vai cair: "dá para esperar" quer dizer só que já houve melhor e falta mais de um mês. Não separa por companhia, mesmo em monitor que só aceita uma; com um monitor que aceita conexão, o trecho todo se compara também com voos com conexão.
- **Pergunta do teto:** só depois de 30 dias de buscas no trecho. "Baixar" muda todo monitor ligado acima do teto novo; "subir", só os que usam o maior teto do trecho; os de feriadão ficam como estão. Vale só para um sentido: ao salvar "Sua rotina" de novo, a ida e a volta voltam a ter o mesmo teto.
- **Economia em Dinheiro:** só compras do ano, em reais, com voo em todos os trechos e preço visto que baste no dia da compra. O valor pago inclui bagagem e assento; o preço do meio, não. Usa os horários dos monitores de hoje, ligados ou parados: apagar um monitor pode tirar compras antigas da conta.
- **Tela Comprar:** o aviso e o Início abrem a compra do voo exato, com o preço de agora; o dono testou com Gol, Latam e Azul em 25/12. Regras em https://claude.ai/artifact/7yhcxPn8TJS6xahchK5j6W. O preço da agência pode valer só no Pix, e o app não sabe quando; os alertas de preço não olham agências; cada abertura gasta uma busca do teto; a conta de "você pagou" divide a reserva pelos trechos, sem milhas nem outra moeda. Pesquisa de compra automática: https://claude.ai/artifact/WzzcFiYQ2EShnj5BBso4v4.
- **Compras da semana:** no domingo, no resumo e numa linha do Início, até 3 passagens dentro do teto (a tela própria saiu em 27/12; os preços estão em Viagens); exemplos em `src/lib/semanas/compras.test.ts`. A maioria das datas próximas não tem preço nos horários do dono, então "hoje, nada" deve ser comum.

## Semanas, avisos e "Tudo certo até"

- Semanas em Viagens e resumo de domingo às 9h: tabelas em https://claude.ai/artifact/8JpEQ9XFrDbfo8ito1tdGT. Não há como desligar só o resumo: pede mudança no banco. Ida com conexão mais ida direta na mesma semana não é reconhecida como repetida.
- **"Não viajo":** exemplos em `src/lib/semanas/sem-viagem.test.ts`. A busca do Google (2 a 5 meses à frente) não olha a marca; aviso de preço que já estava na fila ainda sai; "Volta não comprada" continua em "Precisa de você"; se a passagem comprada numa semana marcada for cancelada, a marca volta a valer.
- **"Tudo certo até":** regras em `src/lib/semanas/tudo-certo.ts`. O GitHub desliga agendamentos após 60 dias sem mudança no repositório; o vigia renova todo dia ele mesmo e o backup, mas só um repositório parado prova que a renovação zera a contagem (conferir em 01/03/2027). Se o backup parar, o app avisa por e-mail; o alerta de banco fora pelo app só sai com `DONO_EMAIL` e `RESEND_API_KEY` na Vercel.
- **Volta sem compra em alerta:** exemplos em `src/lib/semanas/volta-atrasada.test.ts`. Só vale se a ida está no app.
- **O que avisa e quando:** 16 exemplos aprovados em 26/12/2026 (https://claude.ai/artifact/2UkzxgzW7s6Yntf2BASCss), em `src/lib/notify/quando.test.ts`, `src/lib/semanas/falta-perto.test.ts`, `src/lib/prices/uma-mensagem.test.ts` e `tests/integracao/avisos-importantes.test.ts`. O que entra no resumo de domingo volta todo domingo até ser resolvido.
- **Trecho sem passagem a 7 dias:** só na rotina (monitores semanais), a partir das 8h, um por semana de viagem. Na semana em que a ida e a volta faltam, a volta não é avisada de novo. Se a passagem está no Gmail à espera da confirmação, ele não sai. Quando os 7 dias caem no domingo, o resumo das 9h repete o trecho na lista.
- **Mensagem de preço:** espera até 40 minutos pelos outros monitores que checam logo. Com vários preços, "Comprar" abre o mais barato.
- **Um canal só:** celular, depois Telegram, depois e-mail. "Entregue" no celular quer dizer que o serviço do Google aceitou; se o aparelho estiver com as notificações do app bloqueadas, o app não fica sabendo e não manda o e-mail. "Não viajo" no aviso abre a semana no app; marcar pede mais um toque.
- Avisos são anotados como "enviando" antes de sair; 5 testes de envio por dia.

## Feriados

- Feriados do Rio e de São Paulo no app inteiro; exemplos em `src/lib/semanas/feriados.test.ts`. O preço do dia extra (feriado colado na ida ou na volta) entra na rotina desde 27/12: na segunda de feriado em São Paulo, o app olha também a terça até a hora de sempre. Emenda não é suposta.

## Dia do voo e compra protegida

- **Dia do voo:** 13 regras em `src/lib/dia-do-voo/capa.test.ts`. Não sabe de atraso; sem internet, mostra o que estava no app na última abertura do Início; a luz do céu segue a hora, não o pôr do sol de verdade. Rio e São Paulo têm desenho próprio; as outras cidades dividem um.
- **Cartão de embarque:** exemplos 22 e 23 de https://claude.ai/artifact/Bv1ZuwY6rTzVeJE1b9Psng (os outros, do voo ao vivo, não foram construídos), em `src/lib/cartao-de-embarque.test.ts`. Fica só no localStorage do aparelho: quem troca de celular, limpa o navegador ou sai da conta perde. Só imagem, não PDF. Some ao meio-dia do dia seguinte, na primeira vez que o app abre depois disso (com o app fechado, a imagem vencida continua no aparelho, mas não aparece). Se outra conta entrar no mesmo aparelho sem a primeira sair, a imagem fica guardada até vencer, sem aparecer no app; sem internet, aparece. O app não confere se a imagem é daquele voo. Não visto em Android de verdade.
- **Compra protegida:** 18 exemplos em https://claude.ai/artifact/WQBBbZFELbeN1PxNGx3LED, testados em `src/lib/protecao/` e `src/lib/conversa/companhia.test.ts`. Só promete as 24 horas da ANAC (os 7 dias da compra pela internet seguem em discussão no STJ); não acompanha voo ao vivo; cada consulta de próximos voos gasta 1 ou 2 buscas da SerpApi e só procura voo direto entre os mesmos aeroportos; as páginas da Azul e da Latam só foram lidas em trechos de busca; a leitura dessas frases pela IA de verdade não foi medida.

## "Fale com o app"

- Etapa 1 em https://claude.ai/artifact/Mysf9oBNGGpmSqZKpCzdnK (exemplos em `src/lib/conversa/decidir.test.ts`); etapa 2, com 21 exemplos aprovados, em https://claude.ai/artifact/KKf1FGgS2JYxHYnzpySfWQ (exemplos em `src/lib/conversa/plano.test.ts` e `tests/integracao/plano.test.ts`).
- **Prova com a IA de verdade:** 60 frases em `src/lib/conversa/avaliacao/`, com a etiqueta `avaliar-conversa`. Mudar instruções, ferramentas, modelo ou frases pede prova nova. Se a frase conta ou pede algo que se registra (`src/lib/conversa/pede-registro.ts`) e a IA só escreve, o app exige o registro na chamada seguinte (`tool_choice`).
- **Vários pedidos num cartão:** até 12 itens por vez, conferidos no toque, gravados e lidos de volta (`src/lib/conversa/plano.ts` e `src/lib/conversa/fazer-plano.ts`). O Desfazer vale enquanto a tela está aberta; não apaga passagem salva nem recolhe aviso enviado. Monitor ligado por aqui só usa a fonte grátis, e a conversa não desliga nem pausa monitor.
- **"Comprei, mas não vou usar"** (coluna `flights.sem_uso`): a passagem fica guardada e nos gastos e sai do check-in, do calendário, do dia do voo e dos avisos. Mudança de horário num ônibus marcado não avisa.
- "Não viajo" alcança 16 semanas; compra em outra moeda vai para o formulário; passagem com um trecho já feito não é cancelada por aqui. O microfone espera 4 segundos sem fala (ou o toque), não aparece no Firefox e pode não funcionar no app instalado do iPhone.

## Testes e entrega

- **Passageira inventada, Lia** (`tests/integracao/passageira/`): seis situações que deram errado são revividas a cada entrega, com o agendador de verdade e e-mails de mentira. A IA é de mentira; olha o que chega no celular e em Importar, não as telas; a causa da fila parada de 22/12 é a provável, não a confirmada; as datas que o banco grava sozinho são as de verdade.
- **Velocidade:** banco (us-east-1) e funções da Vercel (iad1) estão na mesma região; cada troca de tela leva de 0,3 a 0,45 s mais a viagem Brasil–Estados Unidos. Cache de dados foi recusado (risco de dado velho). O passo grande seria levar banco e servidor juntos para São Paulo.
- O GitHub bloqueia `pull_request_target` em repositório público desde 02/12. A checagem `aprovacao` roda por uma política do dono em Settings → Actions → Policies, só para `.github/workflows/aprovacao.yml`.
- Auditorias de 03/12: funcionamento em https://claude.ai/artifact/9FPG5gx1zUbGkjxgXqpxfa e telas em https://claude.ai/artifact/MEzs1Vsw8WFaYymc1FNjDq. A etapa 5 da base de trabalho com IA (modelo reutilizável) não foi feita.
- **Telas abertas** (`telas_abertas`): só o nome da tela e o dia, uma vez por dia, por 90 dias. Não diz quantas vezes nem por quanto tempo. Serve para decidir o próximo corte.
