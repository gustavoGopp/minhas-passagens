# Estado

Teto de uma tela (60 linhas, conferido por teste). Aqui fica só o que está em aberto. Decisões estão em `DECISOES.md`, pendências nas issues do GitHub e o histórico no Git.

Atualizado em 04/12/2026, último dia de sessões de agente neste projeto. Para seguir sem sessões: `SEM-SESSOES.md`.

## Onde estamos

- O app está em produção com as três funcionalidades: passagens (com importação do Gmail), monitor de preços e feriados. Uma conta, do dono; o cadastro de contas novas está fechado.
- **Importação do Gmail (issues 114 e 115, PRs 148, 151 e 153):** vários e-mails da mesma passagem viram uma linha; com a passagem já cadastrada, o e-mail só mexe nos trechos que cita e mostra "antes e depois". Junta sozinho só com o mesmo código, ou agência + companhia com candidata única. Tudo que tira trecho, vem sem código, de outro código ou de e-mail mais antigo que a última mudança da passagem vem desmarcado, com aviso. As tabelas de exemplos aprovadas pelo dono estão nos testes de `src/lib/mail/`; mudar linha pede aprovação dele. Nunca foi testada com e-mail real de remarcação ou cancelamento.
- **Preços (PR 155, no ar em 04/12):** uma vez por dia, uma busca de calendário do Google Flights (SerpApi) por rota, de 60 a 150 dias à frente; as até 4 datas-alvo mais baratas (2 por sentido) ganham a busca por data, pulando datas em que o dono já tem passagem; nelas, preço, aviso e link são os do Google. A busca dos próximos 14 dias foi desligada. Teto de 240 buscas por mês; gasto esperado perto de 190. Nenhuma chamada de verdade foi feita antes da publicação: conferir com o diagnóstico `piloto-calendario.sql`. No piloto de 04/12, o calendário de CGH→SDU voltou vazio; se continuar, a rota entra em rodízio.
- **Link de compra:** na página do monitor abre o Google Flights (PR 139). Nos avisos, só as datas com preço do Google levam link do Google; as outras seguem com o Aviasales. O PR 143 (link do Google em todos os avisos) ficou em rascunho.
- **Avisos:** anotados como "enviando" antes de sair, 5 testes de envio por dia (PR 112) e 3 casos raros dos avisos de preço corrigidos (PR 141).
- **Telas (auditoria de 03/12, https://claude.ai/artifact/MEzs1Vsw8WFaYymc1FNjDq):** 3 graves e 6 médios no ar (PRs 138, 140, 145, 146, 147, 149, 150, 152 e 154); leves em 3 PRs (157, 158 e o do monitor e do Piloto). O que ficou sem fazer está na descrição do último deles.
- **Velocidade (PR 156):** medida em 04/12. Banco (us-east-1) e funções da Vercel (iad1) já estão na mesma região; cada troca de tela leva de 0,3 a 0,45 s mais a viagem Brasil–Estados Unidos. Não há defeito de lentidão; cache de dados foi avaliado e recusado (risco de dado velho). O passo grande seria levar banco e servidor juntos para São Paulo.
- **Plano do backend de 02/12 (https://claude.ai/artifact/Jex61ZHDMyDrHnY6RM36Uh):** PRs 1 a 8 (parte da IA) juntados. Não feitos: 8b (teto da SerpApi reservado no banco), 9 a 15, 17, 18, 21 e 22. Falta tirar "duffel" das restrições do banco, numa migração.
- Desde 02/12 o GitHub bloqueia `pull_request_target` em repositório público. A checagem `aprovacao` roda por uma política do dono em Settings → Actions → Policies, só para `.github/workflows/aprovacao.yml`.
- Base de trabalho com IA: etapas 0 a 4 feitas (lista em https://claude.ai/artifact/DgjhGFEUdzvop9dWE2Q7wU). A etapa 5 (modelo reutilizável) não foi feita.
- Extração: medida por um gabarito de 31 casos em `tests/gabaritos/extracao/`. Mudar prompt, esquema ou modelo exige rodada de verdade (etiqueta `avaliar-extracao`). Teto de 30 leituras com IA por dia, reservadas no banco antes da chamada (PR 137).

## Esperando o dono

- Conferir a regra nova de preços a partir de 05/12 (seção 3 de `SEM-SESSOES.md`).
- Na primeira importação grande do Gmail, ler as linhas desmarcadas antes de marcar; anotar qualquer linha marcada que esteja errada.
- Pôr o check `aprovacao` na regra da main, se ainda não estiver.
- Guardar a `BYOK_MASTER_KEY` num cofre de senhas.
- Escolher onde fica a segunda cópia do backup, fora do GitHub.
- Decidir os pull requests do Dependabot (59, 60 e 61): versões pequenas podem entrar com a CI verde; a troca de versão principal (TypeScript 6, web-push 4) pode quebrar.

## Em aberto

- Pendências em ordem de valor: seção 6 de `SEM-SESSOES.md`. As issues 116 a 136 vêm da auditoria de 03/12 (https://claude.ai/artifact/9FPG5gx1zUbGkjxgXqpxfa).
- Gastos com valor errado (issues 116, 120 e 124); aviso de cota da SerpApi na tela (119); avisos de preço (117 e 118); alertas falsos (121 e 128).
- Importação: limites conhecidos numa issue de 04/12; pré-filtro descarta e-mail de alteração de voo (123); remetentes da Azul e da Trip.com sem conferência com e-mail real (56); gabarito sem remarcação e cancelamento (57); valor da Zupper vazio (58).
- O texto de erro em inglês ainda é gravado em `src/lib/prices/repo.ts` e `src/lib/mail/scan.ts`; a tela traduz ao mostrar (PR 145). Quando as duas fontes de preço falham, o monitor mostra "Sem preço" (131).
- A tela do Piloto de preços mostra a comparação do modelo antigo (14 dias); só o texto foi atualizado.
- M7, e-mail de entrada: depende de comprar um domínio `.com.br`.
- Funções acima de 150 linhas, a começar pelo agendador (issue 63). Remendos de gravação para "app publicado antes da migração" em `src/lib/prices/repo.ts`.
- "Antes de abrir para outras pessoas": estado na issue 41.
- Nunca conferido em aparelho de verdade: leitor de tela, teclado físico em iPhone e iPad, e as telas novas de 03 e 04/12 no iPhone.
- A versão do npm usada na CI (11.21.2) é fixada à mão em quatro arquivos; a do Supabase CLI (3.2.0), em `scripts/banco-teste/instalar-supabase-cli.sh`.
- Branches sem uso que o dono pode apagar no GitHub (aba Branches): acelerar-telas-b e importacao-email-antigo, os dois com o prefixo claude.
