# Piloto de teste de mutação e de propriedade (P28)

Teste de mutação: a ferramenta Stryker planta pequenos defeitos no código (troca `<` por `<=`, apaga uma linha, inverte um `if`) e roda os testes. Se nenhum teste falhar, o defeito "sobreviveu": há uma regra que os testes não conferem.

Teste de propriedade: em vez de alguns exemplos escritos à mão, uma regra geral ("ler de volta um valor escrito dá o mesmo número") é testada com centenas de entradas geradas pela ferramenta fast-check.

## Critério, escrito antes de rodar (30/11/2026)

Alcance do piloto: `src/lib/trips/money.ts`, `src/lib/trips/time.ts` e `src/lib/holidays/` (regras de valores, datas e feriados).

A mutação entra numa rotina **semanal** da CI (nunca em todo PR) só se as duas condições valerem:

1. **Tempo:** uma rodada completa no alcance acima leva menos de 10 minutos na sessão.
2. **Utilidade:** pelo menos um defeito sobrevivente revela um teste fraco de verdade, isto é, um erro que mudaria o que o dono vê (valor, data ou feriado errado) e que nenhum teste pegou.

Se só a condição 1 falhar, o alcance é reduzido e medido de novo uma vez. Se a 2 falhar, a mutação não entra: os testes atuais já conferem o bastante nessas pastas, e o resultado fica registrado aqui.

Os testes de propriedade entram na suíte comum se rodarem em menos de 5 segundos no total.

Sobreviventes que não mudam nada visível (mensagem de log, ordem de chaves, código equivalente) não contam para a condição 2 e ficam listados como "equivalentes".

## Resultado (30/11/2026)

| Rodada                                              | Tempo | Defeitos plantados | Pegos | Nota  |
| --------------------------------------------------- | ----- | ------------------ | ----- | ----- |
| 1: testes de antes                                  | 2m25s | 821                | 597   | 72,7% |
| 2: com os testes de propriedade, só testes de regra | 1m09s | 821                | 596   | 72,6% |

A rodada 2 roda só os testes das duas pastas (a 1 rodava todos), por isso a nota quase não muda, embora valores (90% → 94%), datas (84% → 86%) e Páscoa (83% → 98%) tenham subido.

- **Condição 1 (tempo): atingida.** 69 segundos, contra o limite de 10 minutos.
- **Condição 2 (utilidade): atingida.** Defeito plantado em `money.ts` que passava sem ser notado: deixar de aceitar número sem ponto nem vírgula. "1250" (R$ 1.250,00) passaria a ser recusado. A tabela aprovada não tem número de 4 ou mais dígitos escrito assim. Virou teste de propriedade (`money.propriedades.test.ts`); a tabela não mudou.
- **Decisão pelo critério:** a mutação entra na rotina semanal (`.github/workflows/mutacao.yml`), com piso de 70% (`stryker.config.mjs`). Os testes de propriedade entram na suíte comum (13 testes, menos de 1 segundo).

Sobreviventes que mudariam o que o dono vê e ficaram para uma issue: período de validade dos feriados regionais (`brazil.ts`, linhas 152–153), "esconder ponto facultativo" e feriados que o dono esconde ou acrescenta (`index.ts`, linhas 63–68), limites de "feriado perto do voo" (`index.ts`, linhas 90–99) e o tipo de cada feriado nacional (feriado ou ponto facultativo).

Equivalentes ou sem efeito visível (não contam): as três comparações de `isRealDate` (uma cobre as outras), ordem alfabética de estados e cidades, texto de nota e de erro, `slug` dos nomes, âncoras de expressão que o passo seguinte já recusa, e a Páscoa em anos de 1900 a 1999.

Custo: o Stryker trouxe 4 avisos de gravidade moderada em dependências de desenvolvimento (de 7 para 11). Não vão para o app.

## Reforço de 25/12/2026 (issues 64 e 127)

O alcance passou a incluir alertas (`rules.ts`), gastos (`reports.ts`), check-in (`checkin.ts`) e, na importação, passagens repetidas (`dedupe.ts`) e o filtro de e-mails (`prefilter.ts`).

| Rodada                 | Tempo | Defeitos plantados | Pegos | Nota  |
| ---------------------- | ----- | ------------------ | ----- | ----- |
| Antes dos testes novos | 8m35s | 2.491              | 1.929 | 77,4% |
| Depois                 | 3m40s | 2.491              | 2.244 | 90,1% |

Por assunto: alertas de 71% para 96%, gastos de 72% para 98%, check-in de 86% para 100%, feriados perto do voo de 77% para 96%, filtro de e-mails de 64% para 93%, repetidas de 76% para 82%. O piso da rodada semanal subiu de 70% para 85%.

O que sobra, conferido na lista: comparações com o mesmo instante até o milésimo, textos de notas judaicas (`hebrew.ts`), espaços que outro passo já tira, e, em `dedupe.ts`, condições em dobro (uma cobre a outra). Os testes de sorteio da importação não entram na rodada, porque demoram; eles rodam no `npm test` e pegam parte do que aparece aqui como sobrevivente.
