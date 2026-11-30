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

## Resultado

(preenchido depois da rodada)
