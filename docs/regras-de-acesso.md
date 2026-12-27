# Regras de acesso

Aprovadas pelo dono em 27/11/2026; as da etapa 2b (histórico de preço, chave cifrada e registro de falhas), também em 27/11; a da etapa 3 (consumo da leitura com IA), com a etiqueta no PR da etapa 3. Cada regra é um teste em `tests/banco/regras-de-acesso.test.ts`, rodado na CI contra um Supabase de verdade. A CI também prova que cada teste falha quando a regra é quebrada de propósito (`scripts/banco-teste/quebrar-regras.mjs`). Mudar este arquivo pede a etiqueta `aprovado-pelo-dono` no pull request.

A e B são duas pessoas com conta. "Visitante" é quem usa só a chave pública, sem login.

## Para todas as tabelas

- O visitante não lê nem grava nenhuma tabela.
- Toda tabela tem a proteção de acesso por linha ligada; tabela nova nasce com ela ligada.
- Nenhuma visão (view) fura a proteção.
- Só funções de uma lista conhecida rodam com poder de dono do banco (hoje, só `handle_new_user`).
- Cada tabela que o app usa responde ao usuário logado.

## A controla os próprios dados; B não vê, não cria em nome de A, não altera e não apaga os de A

- `bookings` (passagens) e `refunds_credits` (reembolsos e créditos). A só liga um crédito a uma passagem dela mesma (aprovado pelo dono em 02/12).
- `flights` (trechos). B também não pendura trecho numa passagem de A.
- `user_integrations` (chaves de API cifradas). Mas ninguém lê a chave cifrada pelo navegador, nem A: só o servidor a lê. A vê o final da chave e a situação dela.
- `push_subscriptions` (avisos no celular).
- `price_monitors` (monitores de preço).

## Regras parciais

- `profiles`: A vê e altera só o próprio perfil. Ninguém cria perfil à mão (nasce no primeiro login) nem apaga pelo app. O e-mail do perfil, para onde vão os avisos, só muda pelo login: nem A o troca pelo navegador (aprovado pelo dono em 02/12).
- `holiday_overrides` (feriados ajustados): A vê, cria e apaga os próprios. Ninguém altera.
- `credit_uses` (crédito usado para pagar uma passagem, aprovado pelo dono em 16/12): A vê, cria e apaga os próprios, sempre com um crédito e uma passagem dela. Ninguém altera: para corrigir, desfaz e usa de novo. O saldo do crédito desce ao usar e volta ao desfazer; usar mais do que o saldo, ou um reembolso, é recusado.
- `trechos_sem_viagem` (trecho que a pessoa marcou com "Não viajo"): A vê, cria e apaga os próprios. Ninguém altera: para corrigir, desfaz e marca de novo.
- `telas_abertas` (quais telas a pessoa abre, por dia, sem o que havia nelas): A vê e anota as próprias; não altera. Ninguém apaga pelo navegador: o servidor apaga depois de 90 dias.
- `respostas_do_teto` (o que a pessoa respondeu quando o app perguntou se quer mudar o teto de um trecho): A vê, cria e apaga as próprias. Ninguém altera.
- `telegram_links`: A vê e desfaz o próprio vínculo. Ninguém cria vínculo pelo navegador.
- `calendar_feeds` (link do calendário no celular, aprovado pelo dono em 01/12): A vê quando criou o próprio link e quando ele foi lido, e desliga o link. Ninguém cria, troca nem altera link pelo navegador. O link em si não fica guardado, só a impressão digital dele.

## A só lê; só o servidor grava

- `notification_log` (avisos enviados). Impede apagar o registro para receber um aviso de novo.
- `mail_accounts`, `mail_scans`, `mail_messages` e `import_candidates` (Gmail e importação).
- `price_checks`, `price_observations` e `price_alerts` (histórico de preço). Impede forjar preço ou alerta; o "Verificar agora" grava pelo servidor.
- `precos_do_dia` (o menor preço de cada voo em cada dia, guardado além dos 180 dias do histórico). Mesma regra do histórico de preço.
- `google_do_dia` (os preços que o Google mostrou em cada dia, por trecho, guardados sem prazo). Mesma regra do histórico de preço.
- `price_calendar_pilot` (piloto do calendário de preços, aprovado pelo dono em 03/12): só contagens das buscas de calendário. Impede apagar o registro para fugir do teto de buscas.
- `compras_de_mentira` (o que o app compraria, sem comprar nada). Impede mudar o placar depois.
- `buscas_de_compra` (buscas no Google para conferir um preço ou abrir a compra). Impede apagar o registro para fugir do teto de buscas.
- `extracoes` (consumo da leitura com IA, etapa 3). Impede apagar o registro para fugir do teto diário ou esconder o gasto.

## Ninguém, nem logado

- `app_config` (segredos do agendador), `app_migrations` e `registro_falhas` (falhas do servidor). Só o servidor.
