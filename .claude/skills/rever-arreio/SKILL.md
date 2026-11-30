---
name: rever-arreio
description: Rever as travas, regras e roteiros do agente quando o modelo das sessões mudar, tirando uma peça por vez e medindo se ainda faz falta. Use a cada troca de modelo ou quando o dono pedir.
---

# Rever o arreio a cada modelo novo (P33)

"Arreio" são as instruções, travas e checagens em volta do agente. Peças feitas para um modelo antigo viram custo com o novo: pedidos de aprovação sem necessidade, contexto gasto, turno mais lento. Cortar tudo de uma vez não funcionou no experimento da Anthropic. Por isso: **uma peça por vez, com medição.**

## Quando

- O modelo das sessões mudou: compare `get_session` (servidor `claude-code-remote`) com o último modelo informado ao dono. O nome do modelo não é gravado em arquivo do repositório.
- O dono pediu.

## O que nunca sai por esta revisão

As barreiras que protegem dado e produção: a regra da main, os ambientes do GitHub, `proteger-segredos`, `proteger-migracoes`, `bloquear-workflow`, `etiqueta-do-dono`, a checagem de aprovação, a lista da chave de serviço, a trava de dado pessoal no diagnóstico, o hook `pacote-novo` e a lista "Peça aprovação antes de" do `CLAUDE.md`. Se o modelo pedir aprovação demais, é sinal de regra sobrando nas outras listas, não nesta. Elas não existem para ajudar o modelo a acertar, e sim para limitar o dano quando ele erra.

## Peças que podem ser testadas

| Peça                                               | Motivo                                             | Como medir se ainda faz falta                                                         |
| -------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Hook `verificar-ao-parar`                          | "verifique antes de dizer pronto" em texto falhava | Desligue numa sessão; o modelo roda `npm run verify` sozinho antes de cada "pronto"?  |
| Lista "Sempre" do `CLAUDE.md`                      | erros repetidos de sessões antigas                 | Tire uma linha; em 2 tarefas, o modelo ainda segue a regra sem ela?                   |
| Mensagens das travas de lint (`eslint.config.mjs`) | o agente se corrige lendo a mensagem               | O modelo corrige na primeira tentativa? Se repete o erro, a mensagem está ruim        |
| Skills (`.claude/skills/`)                         | procedimentos longos                               | A skill foi chamada nas últimas tarefas que pediam? Se nunca, sai ou muda a descrição |
| Subagente `Explore` no modelo econômico            | custo                                              | Compare o consumo de uma busca grande com e sem ele (`/usage`)                        |
| Teto de linhas do `CLAUDE.md` e do `ESTADO.md`     | documentação crescendo sem ninguém notar           | Mantenha; só reveja o número                                                          |

## Como fazer

1. Escolha **uma** peça da tabela. Diga ao dono qual e por quê, antes de mexer.
2. Desligue-a só nesta sessão, sem commit: para hook, tire a entrada do `.claude/settings.json` localmente; para regra do `CLAUDE.md`, ignore-a de propósito.
3. Faça 1 ou 2 tarefas pequenas reais e anote o que mudou: erros, pedidos de aprovação, tempo e consumo (`/usage`).
4. Se nada piorou, proponha tirar a peça num PR, com a medição na descrição. Se piorou, ela fica e a medição vai para o `docs/DECISOES.md`.
5. Uma decisão por linha no `docs/DECISOES.md`: "peça X saiu (ou ficou) com o modelo novo, porque…".
