# Como seguir sem sessões do Claude

Escrito em 04/12/2026, no último dia de sessões de agente neste projeto. É para o dono ler sozinho. O que aconteceu até aqui está em `ESTADO.md`; o que fazer quando algo quebra, em `EMERGENCIA.md` (onde aquele roteiro diz "abra uma sessão", vale o que está na seção 4 daqui).

## 1. O que continua rodando sozinho

Nada disto depende de sessão. Roda no Supabase, na Vercel e no GitHub.

| O quê                                        | Quando                             | Onde roda                     |
| -------------------------------------------- | ---------------------------------- | ----------------------------- |
| Agendador: avisos, checagem de preços, Gmail | A cada 5 minutos                   | Supabase chama o app          |
| Vigia: e-mail com as falhas do servidor      | Todo dia, 8h17 de Brasília         | Vercel                        |
| Backup cifrado do banco                      | Domingo, 3h23 de Brasília          | GitHub (workflow do backup)   |
| Ensaio de restauração                        | Dia 1º, 4h17 de Brasília           | GitHub (workflow do backup)   |
| Testes a cada mudança (CI)                   | A cada pull request e a cada merge | GitHub                        |
| Publicação do app                            | Depois da CI verde na main         | GitHub chama a Vercel         |
| Propostas de atualização de pacotes          | Quando há versão nova              | Dependabot, como pull request |

Se o vigia mandar e-mail com falhas e você não notar nada no app, não precisa agir. Se notar, veja a seção 4.

## 2. O que pede um clique seu

- **Migração de banco.** Quando um merge traz migração, o workflow "Supabase — migrações e publicação" para em "waiting". Em **Actions**, abra a execução, clique em **Review deployments**, marque `producao-risco` e **Approve and deploy**. Sem esse clique, nada daquele merge é publicado.
- **Pull requests do Dependabot.** Pode juntar quando a CI estiver verde e a mudança for de versão pequena (o último número ou o do meio). Mudança do primeiro número (ex.: 5 para 6) pode quebrar: deixe aberto.
- **Arquivos protegidos.** Pull request que mexe em `tests/aceitacao/` ou `docs/regras-de-acesso.md` só passa com a etiqueta `aprovado-pelo-dono`, que só você põe.

## 3. Como olhar o banco sem sessão (só leitura)

O diagnóstico não grava nada e não mostra dado pessoal. Em **Actions → Supabase — diagnóstico → Run workflow**, escolha a branch `main` e escreva o nome do arquivo em "alvo". O resultado fica no passo "Diagnóstico (somente leitura)".

| Para saber                                            | Alvo                    |
| ----------------------------------------------------- | ----------------------- |
| Se o Google Flights novo está buscando e quanto gasta | `piloto-calendario.sql` |
| De que site vêm os links de compra                    | `precos-links.sql`      |
| Falhas do servidor                                    | `falhas.sql`            |
| Se o agendador está rodando                           | `agendador.sql`         |
| Avisos enviados e com falha                           | `avisos.sql`            |

**Conferir a regra nova de preços (a partir de 05/12).** Rode `piloto-calendario.sql`. O esperado por dia: até 2 buscas de calendário (uma por sentido) e até 4 buscas por data. Se o sentido SP→Rio aparecer com erro "sem resultado", o app já entra sozinho no plano reserva (rodízio de datas). Na tela do monitor, datas de 2 a 5 meses à frente devem mostrar preço com link que abre o Google Flights.

## 4. Se algo quebrar

1. **App fora do ar ou tela quebrada depois de um merge:** volte a versão na Vercel (**Deployments → publicação anterior → ⋯ → Instant Rollback**). Só volta um passo e não desfaz o banco.
2. **Aviso ou preço que parou:** rode `agendador.sql` e `falhas.sql` pelo diagnóstico e guarde a saída.
3. **Para consertar código** você vai precisar de alguém que programe ou de uma sessão de agente no futuro. Entregue a essa pessoa: o `CLAUDE.md` (as regras do projeto), o `ESTADO.md`, a saída do diagnóstico e o que você viu na tela. O comando que confere tudo é `npm run verify`.
4. **Nunca** cole SQL no painel do Supabase nem edite migração antiga: o roteiro está em `EMERGENCIA.md`.

## 5. Custos: o que vigiar

Tudo está em planos gratuitos. O que pode esbarrar em limite:

- **SerpApi (Google Flights):** 250 buscas grátis por mês; o app para em 240. A regra nova gasta perto de 190. Se acabar, o Google pausa e o Travelpayouts segue; a tela ainda **não** avisa quando isso acontece (issue 119).
- **Anthropic (leitura de e-mails):** teto de 30 leituras por dia no app; o gasto aparece em Mais → Integrações.
- **Supabase e Vercel grátis:** projeto do Supabase sem uso por 7 dias pode ser pausado; o agendador evita isso enquanto rodar.

## 6. O que ficou por fazer

As pendências estão nas issues do GitHub. As que mais valem, em ordem:

1. **Gastos com valor errado:** taxas em dobro (116), compra paga com crédito em dobro (124), passagem sem valor conta zero (120).
2. **Importação do Gmail, limites conhecidos:** issue aberta em 04/12 com a lista (e-mail antigo demais desmarcado, passagem sem código repetida, nunca testada com e-mail real de cancelamento).
3. **Preços:** aviso de cota da SerpApi (119), aviso do alvo que não sai depois de um mais fraco (118), "abaixo da média" sem queda (117).
4. **Alertas falsos:** dois passageiros, conexão vendida junta, ônibus e voo no mesmo dia (128); trecho faltando a mais de 30 dias (121).
5. **Velocidade:** o app não tem defeito de lentidão; o que pesa é a distância Brasil–Estados Unidos. O passo que mudaria isso é levar banco **e** servidor juntos para São Paulo (migração de banco; não é para fazer sem ajuda).

Nunca foi conferido num aparelho de verdade: leitor de tela, teclado físico em iPhone ou iPad, e várias telas novas no iPhone. Se algo estiver estranho no celular, anote a tela e o que tocou.

## 7. Se voltar a usar sessões

Abra uma sessão nova neste repositório e cole:

> Leia `CLAUDE.md`, `docs/ESTADO.md` e `docs/SEM-SESSOES.md`. Antes de qualquer mudança, rode `npm run verify` e os diagnósticos `falhas.sql`, `agendador.sql` e `piloto-calendario.sql`, e me diga em português simples o que mudou desde 04/12/2026 e o que você recomenda fazer primeiro.

O que funcionou nestes dois dias e vale repetir: uma sessão só coordenando e as outras executando; um pull request pequeno por assunto; para regra de negócio, tabela de exemplos aprovada por você antes do código; teste que sorteia combinações **antes** da primeira revisão; revisão em sessão limpa com no máximo 3 rodadas; e você conferindo no app depois de cada publicação.
