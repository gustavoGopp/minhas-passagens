---
name: faxina
description: Procurar duplicação, erro engolido, conversão de tipo forçada e função crescendo, e entregar só um relatório, sem mudar código. Use quando o dono pedir a faxina periódica (uma vez por mês, mais ou menos).
---

# Faxina periódica (P30)

Agentes tendem a copiar código e a acumular tratamento de erro que esconde falhas. A faxina encontra isso cedo. **Ela só lê e relata:** nada de editar, fazer commit ou abrir PR. O dono escolhe o que vira tarefa.

## O que procurar

Para cada item, anote o arquivo, a linha e uma frase do efeito para quem usa o app.

1. **Erro engolido:** `catch` vazio ou que só registra e segue quando o resultado importa (gravação, aviso, cobrança); `.catch(() => …)` que transforma falha em "sem dados"; `?? []` depois de uma leitura que podia ter falhado.
2. **Duplicação:** a mesma regra de negócio em dois lugares (fuso padrão, lista de colunas, cálculo de "hoje", leitura de valor). Diga qual cópia deveria ficar.
3. **Conversão forçada que escapou da trava:** `as Tipo` sobre dado de fora (banco, API, formulário) em forma que o lint não pega.
4. **Função crescendo:** compare as funções de `TETOS_HERDADOS` em `eslint.config.mjs` com o tamanho atual. A que diminuiu ganha teto menor (o teste da catraca avisa); a que está perto do limite de 150 linhas é candidata a ser quebrada.
5. **Exceções que podem sair:** classes `dark:` de `scripts/cores.test.mjs` que já têm uma cor com nome em `docs/DESIGN.md`; remendos com comentário "deploy antes da migração", que não fazem mais sentido desde a etapa 2b.
6. **Mutação:** o último resultado do workflow `Mutação semanal`. Sobreviventes novos em regra de valor, data ou feriado.

## Como procurar

- Use o subagente `Explore` (modelo econômico) para varrer pastas; leia você mesmo só os trechos que ele apontar.
- Rode `npm run verify:rapido` uma vez, para o relatório partir de uma base verde.
- Não use dados de produção. Não dispare workflows.

## Relatório

Abra uma issue no GitHub com o título "Faxina de <mês>/<ano>". Em português simples, no máximo 10 itens, do mais arriscado para o menos. Cada item tem uma frase sobre o efeito para o dono ("um aviso pode não sair e ninguém fica sabendo"), o arquivo com a linha e o tamanho da correção (pequena, média ou grande). No fim, liste o que foi procurado e não foi achado.

Diga ao dono o endereço da issue e termine com **"O que você tem que fazer"**: escolher os itens que viram tarefa.
