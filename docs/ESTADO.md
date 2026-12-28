# Estado

Teto de uma tela (60 linhas, conferido por teste). Aqui fica só o que está em aberto. O que cada parte faz e onde ela para está em `LIMITES.md`; decisões, em `DECISOES.md`; pendências, nas issues do GitHub; histórico, no Git.

Atualizado em 28/12/2026.

## Onde estamos

- **Última entrega e pausa (27/12):** cada trecho que falta diz compre, espere ou vá de ônibus; o Início olha 12 semanas e não se contradiz; o app compara agência e companhia por duas semanas; o Vigia mantém o backup ligado. **Nada de função nova até 01/03/2027**, só conserto.
- **Preço do Google na rotina inteira (28/12):** toda manhã o app pergunta ao Google o preço de todas as idas e voltas dos próximos 5 meses, nos horários do dono. A fonte grátis saiu da rotina, e "Compre" só aparece com um voo que o Google mostrou no dia, dentro do teto. Pede a liberação do banco. **Conferir na primeira manhã:** o diagnóstico `piloto-calendario.sql` (`diferenca_reais` perto de zero prova que o filtro de horário funciona) e três datas no Google Voos.
- **Em 01/03/2027, perguntar ao dono:** comprou por aviso do app? Ficou viagem sem passagem sem aviso? Abriu por vontade própria? E conferir: `vendas-do-voo.sql` (vale olhar agência nos avisos?), se o Vigia e o backup seguem rodando, e `telas_abertas`.
- **Aba Pessoas (27/12):** o dono acompanha preços para a família e os amigos sem mexer na própria rotina (14 regras aprovadas). Falta ver com que frequência a fonte grátis tem preço nessas rotas.
- **App mais simples (27/12):** Início, Viagens e Dinheiro (e, agora, Pessoas), com Ajustes num botão; de 26 telas para 10. A rotina passa a ser escrita uma vez, em Ajustes › "Sua rotina" (o dono salvou em 27/12). Decidir o próximo corte com `telas_abertas` depois de umas semanas de uso.
- O app está em produção com passagens (e importação do Gmail), monitor de preços e feriados, mais o que veio em dezembro: próximas semanas, dia do voo, "Tudo certo até", compra protegida, tela de compra, compras da semana e "Fale com o app". Uma conta, do dono; o cadastro de contas novas está fechado.
- **"Fale com o app":** a etapa 1 (consultar e conversar) está no ar desde 25/12. A 2 (fazer várias coisas num cartão só, e "comprei, mas não vou usar") está no ar desde 25/12, 17h51 (prova com a IA de verdade: 42 de 42 armadilhas, 135 de 138 outras). A 3 (falar primeiro) começou pelos avisos, abaixo.
- **Preço pelo histórico (26/12):** o app guarda tudo o que o Google mostra e diz se cada preço é barato, normal ou caro no trecho, em Viagens, na tela do trecho e em Comprar. O Google informa a faixa típica na ponte, ainda sem uso; falta juntar base para voos a até 60 dias.
- **Por dentro (25/12), sem mudar regra nem tela:** testes de feriados, avisos, gastos e e-mails repetidos pegam 90% dos erros plantados de propósito (eram 77%); a passageira inventada ganhou o dia do banco fora do ar e a semana de "Não viajo"; o agendador e a leitura do Gmail foram divididos em partes menores; pacotes atualizados.
- **Avisos (26/12):** 16 regras aprovadas pelo dono dizem o que chega na hora, o que espera o resumo de domingo e o que fica só no app. Cada aviso chega por um lugar (celular; e-mail se falhar), com botões. Falta ver um aviso num Android de verdade.
- **Cartão de embarque no aparelho (26/12):** pronto; falta ver num Android de verdade. Voo ao vivo ficou de fora, por decisão do dono (custo).
- **Compra de mentira:** conta 4 semanas a partir de 25/12 e mostra o placar no resumo de domingo. Depois disso, o dono decide se o app compra sozinho.
- **Leitura com IA:** 42 de 42 casos certos na rodada de 25/12. Falta um e-mail real de cancelamento (issue 57).

## Esperando o dono

- Ligar de novo a notificação no celular: desde 03/12 nenhum aviso chegou nele, e sem ela tudo segue por e-mail.
- Na primeira importação grande do Gmail, ler as linhas desmarcadas antes de marcar; anotar qualquer linha marcada que esteja errada.
- Guardar a `BYOK_MASTER_KEY` num cofre de senhas.
- Escolher onde fica a segunda cópia do backup, fora do GitHub.
- Decidir, quando quiser: ponto de embarque do ônibus no calendário, e "Volta não comprada" em semana marcada com "Não viajo".

## Em aberto

- O que pode dar trabalho, por assunto: importação (161), preços (133), calendário e feriados (130 e 134), leitura com IA (62), agendador e avisos (39).
- **Alarme falso raro:** a "Volta não comprada" trata Guarulhos como outra cidade. Se o próximo voo sair de lá, para fora de casa, mais de 30 dias depois, o aviso aparece à toa.
- O texto de erro em inglês ainda é gravado em `src/lib/prices/repo.ts` e `src/lib/mail/scan.ts`; a tela traduz ao mostrar (PR 145). Um remendo para "app publicado antes da migração" resta no primeiro.
- E-mail de entrada (M7): depende de comprar um domínio `.com.br`.
- Plano do backend de 02/12 (https://claude.ai/artifact/Jex61ZHDMyDrHnY6RM36Uh): não feitos o 8b (teto da SerpApi reservado no banco), 9 a 15, 17, 18, 21 e 22. Falta tirar "duffel" das restrições do banco, numa migração.
- "Antes de abrir para outras pessoas": estado na issue 41.
- Nunca conferido em aparelho de verdade: leitor de tela, teclado físico em iPhone e iPad, e as telas de dezembro no iPhone.
- Versões principais que esperam: TypeScript, ESLint e web-push (motivo em `DECISOES.md`). A versão do npm da CI (11.21.2) é fixada à mão em quatro arquivos; a do Supabase CLI (3.2.0), em `scripts/banco-teste/instalar-supabase-cli.sh`.
