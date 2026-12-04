# Estado

Teto de uma tela (60 linhas, conferido por teste). Aqui fica só o que está em aberto. Decisões estão em `DECISOES.md`, pendências nas issues do GitHub e o histórico no Git.

Atualizado em 02/12/2026.

## Onde estamos

- O app está em produção com as três funcionalidades: passagens (com importação do Gmail), monitor de preços e feriados. São 16 passagens e 1 conta, do dono (a conta antiga foi apagada por ele entre 29/11 e 02/12); o cadastro de contas novas está fechado.
- Plano da análise do backend de 02/12 (22 PRs, um por vez): https://claude.ai/artifact/Jex61ZHDMyDrHnY6RM36Uh. Juntados: PRs 1 a 7 (restauração, respostas de fora conferidas com zod, push só para serviços conhecidos, regras de acesso do e-mail do perfil e do crédito, vigia avisa quando o backup ou o ensaio falha, a Duffel sai do app, aviso anotado como "enviando" antes de sair e 5 testes de envio por dia) e, fora da lista, a leitura com pontos e trechos que se cruzam e o preço R$ 0,00 recusado. PR 8, parte da IA (leitura reservada no banco antes da chamada; migração), juntado; a parte da SerpApi vem em seguida. Juntado também (PR 141): 3 casos raros dos avisos de preço achados na revisão do PR 7 (cada alerta é carimbado com a hora da tentativa antes de o aviso sair). Os PRs 16, 19 e 20 passaram para outra sessão. Falta tirar "duffel" das restrições do banco, numa migração seguinte.
- Piloto do calendário (só medição, em revisão): uma vez por dia, o Google Flights pela SerpApi informa o menor preço de cada dia entre 60 e 150 dias à frente; guarda só contagens em `price_calendar_pilot` (migração) e conta no teto de 240 buscas por mês. Ler o resultado com o diagnóstico `piloto-calendario.sql` depois de 2 a 3 dias. Nenhuma chamada de verdade foi feita antes da publicação.
- Importação do Gmail, issues 114 e 115 (tabelas de exemplos aprovadas pelo dono em 03/12; plano B em 04/12): a 114 e as pendências dela estão no ar (PRs 148 e 151: vários e-mails da mesma passagem viram uma linha; na dúvida, linha à parte, desmarcada, com aviso). Em revisão, a 115 (e-mail que chega com a passagem já cadastrada: só mexe nos trechos que cita; o que tira trecho vem desmarcado, com "antes e depois").
- Desde 02/12 o GitHub bloqueia `pull_request_target` em repositório público. A checagem `aprovacao` roda por uma política do dono em Settings → Actions → Policies, só para `.github/workflows/aprovacao.yml`.
- A base de trabalho com IA está sendo aplicada em 6 etapas (39 mudanças). **Etapas 0 a 4 feitas** (a 4 no PR 65, juntado em 30/11). A lista completa está em https://claude.ai/artifact/DgjhGFEUdzvop9dWE2Q7wU
- Com a 2b: a migração de produção espera a CI verde e o clique do dono, e o app só é publicado depois dela; a chave de serviço tem lista curta (`scripts/chave-de-servico.mjs`); falhas do servidor vão para o banco e para o e-mail do vigia; há roteiro de emergência (`docs/EMERGENCIA.md`) e tipos do banco gerados.
- Com a 3: a extração é medida por um gabarito de 31 casos (26 e-mails reais anonimizados e 5 de injeção) em `tests/gabaritos/extracao/`. Mudar prompt, esquema ou modelo exige rodada de verdade (etiqueta `avaliar-extracao`, aprovação no ambiente `avaliacao-ia`); a CI repete as respostas gravadas. Rodada 3 (final): todos os limites atingidos, US$ 0,02. Há teto de 30 leituras com IA por dia, 3 tentativas por e-mail, gasto real à vista e o e-mail vai ao modelo como dado.
- Com a 4: travas de lint que dizem o que fazer (variável de ambiente num lugar só, dado de fora validado, camadas, função até 150 linhas); mutação semanal (`docs/piloto-mutacao.md`) e testes de propriedade; cores com nome (`docs/DESIGN.md`); skills `faxina`, `conferir-no-app` (piloto) e `rever-arreio`.
- Análise do backend, itens B10, B9 e B14 (sessão à parte, um PR por vez): testes de feriado da issue 64 em revisão (mutação de 72,7% para 88,8%; os 4 pontos da issue sem defeito vivo); depois vêm o login consultado uma vez por página e os erros de login em português.
- **Ônibus (PR 66, juntado em 30/11):** passagem de ônibus com ponto de embarque, lista colada em `/app/passagens/onibus`, destaque "vale trocar" no monitor e os remetentes da Azul e da Trip.com na busca do Gmail (issue 56).

## Próximo passo: etapa 5 (modelo reutilizável)

A página de achados pede duas semanas de uso da base antes de extrair o modelo (P34): a partir de 14/12, abrir uma sessão nova e colar:

> Leia `docs/ESTADO.md` e `docs/DECISOES.md`. Faça a etapa 5 da base de IA (modelo reutilizável), um pull request no branch da sessão. Use a página de achados (endereço acima) para os detalhes. Antes de começar, me mostre o plano e o que depende de decisão minha.

Faxina (uma vez por mês, mais ou menos): sessão nova, colar "Rode a skill faxina".

## Esperando o dono

- Pôr o check `aprovacao` na regra da main, se ainda não estiver. Sem isso, a checagem de cenários só avisa, não bloqueia.
- Guardar a `BYOK_MASTER_KEY` num cofre de senhas.
- Escolher onde fica a segunda cópia do backup, fora do GitHub.

## Em aberto

- Alertas do vigia agora vão para a conta de `DONO_EMAIL` (posto na Vercel em 30/11). Conferir em 01/12, depois do vigia das 8h17, com o diagnóstico `falhas.sql`, que não há `vigia:envio` nem `vigia:dono`. Linha de base de 30/11: nenhuma falha no registro.
- No ar desde 02/12: repaginação A3 completa (PRs 72 a 85, de Passagens a Mais; https://claude.ai/artifact/5hS1n98zZxbuakdGcZ2D3j) e calendário no celular (PRs 86 e 87, refaz o PR 37, já fechado), conferido pelo dono no iPhone.
- Marco 2 da repaginação: tudo no ar menos o último PR (PRs 89 a 100: telas secundárias, Início com até 3 avisos, aviso de "salvo", Calendário pelo teclado, "Adicionar trecho" com rota, notas na lista de Passagens; tema escuro fica como está); "Adicionar passagem nesta data" no PR deste branch.
- M7, e-mail de entrada: depende de comprar um domínio `.com.br`.
- Extração: valor da Zupper fica vazio (issue 58); remetentes da Azul e da Trip.com já entram na busca do Gmail (PR 66), falta conferir com e-mail real (issue 56); gabarito sem remarcação e cancelamento (issue 57).
- 11 avisos de gravidade moderada em ferramentas de desenvolvimento (não vão para produção), 4 deles trazidos pelo Stryker da mutação: o Dependabot deve propor a correção.
- Funções acima de 150 linhas, a começar pelo agendador (issue 63); testes fracos nas regras de feriado achados pela mutação (issue 64).
- Remendos para "app publicado antes da migração": os de leitura saíram na etapa 4; faltam os dois de gravação em `src/lib/prices/repo.ts`.
- "Antes de abrir para outras pessoas" (P39) ficou fora da etapa 4: estado conferido na issue 41.
- Não verificado em tela: o aviso de moeda estrangeira no formulário só tem teste de desenho.
- A versão do npm usada na CI e no início de sessão (11.21.2) é fixada à mão em quatro arquivos; a do Supabase CLI (3.2.0), em `scripts/banco-teste/instalar-supabase-cli.sh`.
- Frente de telas (03/12): auditoria com capturas em https://claude.ai/artifact/MEzs1Vsw8WFaYymc1FNjDq; os 3 graves entram um PR por vez (G1 cancelada some de Passagens, G2 erro cru em inglês no monitor, G3 aviso marcado que não entrega); médios e leves depois.
- Frente de telas (04/12): auditoria concluída. No ar: graves, médios (M1 a M6, PRs 146 a 154) e leves do grupo 1 (PR 157); em revisão: leves do grupo 2 (PR 158) e L4 + L10 (PR deste branch, juntar depois do 155). Falta (lista no PR deste branch): foco do dia aberto ao tocar no Calendário, dia da semana por extenso no cartão do voo, conferir em iPhone e com VoiceOver.
