# Design

Leia antes de criar ou mudar uma tela. Identidade "cartão de embarque": fundo de papel claro, cartões brancos com borda fina, um único azul anil de marca e o próximo voo em destaque como um bilhete. O visual atual é aprovado pelo dono (30/11/2026); mude só com pedido dele.

## Cores com nome

Definidas em `src/app/globals.css`. Cada uma já troca de tom no tema escuro, que segue o do celular. Use `text-apagado`, `bg-superficie`, `border-linha`: nunca o par `text-zinc-600 dark:text-zinc-400`. Uma trava (`scripts/cores.test.mjs`) recusa `dark:` novo fora das exceções.

| Nome                  | Para quê                                  | Claro          | Escuro       |
| --------------------- | ----------------------------------------- | -------------- | ------------ |
| `superficie`          | fundo de cartão, campo e botão secundário | branco         | zinc-900     |
| `fundo-sutil`         | faixa ou bloco de apoio dentro da tela    | zinc-50        | zinc-900     |
| `linha`               | borda de cartão, divisória de lista       | zinc-200       | zinc-800     |
| `linha-forte`         | borda de campo e de botão                 | zinc-300       | zinc-700     |
| `apagado`             | texto secundário, legenda, rótulo         | zinc-600       | zinc-400     |
| `texto-medio`         | texto de apoio com mais peso              | zinc-700       | zinc-300     |
| `texto-forte`         | texto de destaque sobre superfície        | zinc-900       | zinc-100     |
| `marca`               | botão principal, link, cartão do voo      | brand          | brand-dark   |
| `sobre-marca`         | texto sobre a cor da marca                | branco         | zinc-950     |
| `sobre-marca-apagado` | texto secundário sobre a marca            | on-brand-muted | zinc-300     |
| `erro`, `erro-forte`  | mensagem de erro; erro em destaque        | red-700, 800   | red-300, 200 |
| `erro-linha`          | borda de bloco ou botão de erro           | red-300        | red-900      |
| `erro-fundo`          | fundo de bloco de erro                    | red-50         | red-950      |
| `sucesso`             | confirmação ("salvo", "conectado")        | green-700      | green-300    |
| `alerta`              | texto de atenção curto                    | amber-700      | amber-300    |
| `alerta-forte`        | texto de atenção em bloco                 | amber-800      | amber-200    |
| `alerta-texto`        | texto sobre fundo de alerta               | amber-900      | amber-200    |
| `alerta-linha`        | borda de bloco de alerta                  | amber-300      | amber-800    |
| `alerta-fundo`        | fundo de bloco de alerta                  | amber-50       | amber-950    |
| `alerta-destaque`     | fundo de etiqueta de alerta               | amber-100      | amber-950    |

Os tons `zinc` são os neutros próprios do app (frios, levemente azulados), redefinidos em `globals.css`. Contraste AA conferido nos dois temas; os testes de ponta a ponta checam acessibilidade em cada tela.

Cor nova: primeiro tente um nome da tabela. Se nenhum servir, acrescente um nome em `globals.css` (claro e escuro) e uma linha aqui. Transparência (`bg-amber-950/40`) não funciona com as variáveis: nesses casos o par `dark:` continua, como exceção contada.

## Fontes

Geist para o texto e Geist Mono para códigos (localizador, voo), pelo `next/font`. Tamanhos: `text-2xl` no título da tela, `text-sm` no corpo, `text-xs` em legendas e rótulos em caixa alta (`SectionTitle`).

## Princípios de layout

1. Celular primeiro: coluna única de até `max-w-3xl`, margem de 16 px, menu fixo embaixo no celular.
2. Cada assunto num cartão (`Card` de `src/components/ui.tsx`): `rounded-2xl`, borda `linha`, fundo `superficie`.
3. Uma ação principal por tela (`button.primary`, na cor `marca`); as demais em `secondary` ou link.
4. O próximo voo aparece primeiro e em destaque; avisos (conflito, compra repetida, crédito vencendo) logo acima, em blocos de alerta ou erro.
5. Texto curto e direto, em português, sem jargão; datas e horas sempre no horário local do aeroporto.
6. Foco sempre visível, com contorno na cor da marca (`globals.css`).
7. Use as peças de `src/components/ui.tsx` (`button`, `Card`, `Badge`, `SectionTitle`) antes de criar outra.
