---
name: conferir-no-app
description: Subir o app de verdade na sessão, com o Supabase local e dados fictícios, abrir as telas pedidas e mostrar as capturas ao dono. Use para provar uma mudança de tela antes de dizer pronto (piloto da etapa 4).
---

# Conferir no app (P31, piloto)

Teste verde não mostra a tela. Para mudança visível, a prova é a captura da tela real, em celular e computador, nos temas claro e escuro. Tudo roda na sessão, com o Supabase local e só com pessoas e passagens fictícias (`@example.com`, localizador `TESTE…`). Nunca toca produção.

## Passo a passo

1. **Supabase local** (uma vez por sessão):
   - `bash scripts/banco-teste/instalar-supabase-cli.sh <pasta>` instala a ferramenta, conferida pelo hash;
   - `dockerd` em segundo plano, se `docker info` falhar;
   - `<pasta>/supabase start`.
2. **Variáveis:** de `supabase status -o env`, use só `API_URL`, `ANON_KEY` e `SERVICE_ROLE_KEY`. Crie `BYOK_MASTER_KEY` com `openssl rand -base64 32` (só para este teste). Na sessão na nuvem, `PLAYWRIGHT_CHROMIUM=/opt/pw-browsers/chromium`. Guarde tudo num arquivo da pasta de rascunho, nunca no repositório nem num `.env`.
3. **Montar o app** apontando para o banco local, como a CI faz (`ci.yml`, job `ponta-a-ponta`): `NEXT_PUBLIC_SUPABASE_URL="$API_URL" NEXT_PUBLIC_SUPABASE_ANON_KEY="$ANON_KEY" NEXT_PUBLIC_APP_URL=http://127.0.0.1:3000 npm run build`.
4. **Abrir as telas:** escreva um teste do Playwright descartável, numa pasta ignorada pelo Git, com uma configuração que estende `playwright.config.ts` e põe `webServer.cwd` na raiz do repositório. Reaproveite `tests/e2e/apoio.ts`: `entrar` faz o login, `semearVoo` cria passagem. Dê uma pessoa fictícia a cada projeto (celular/computador × claro/escuro): eles rodam em paralelo. Use `page.screenshot({ fullPage: true })`.
5. **Mostrar:** mande ao dono as capturas que provam o pedido (no máximo 4 ou 6), com uma legenda curta. Diga quais telas não foram vistas.
6. **Limpar:** apague a pasta descartável antes de terminar o turno. O hook de parada roda formatação e lint sobre ela.

## Mudança que não deve alterar a tela

Grave referências antes da mudança com `expect(page).toHaveScreenshot(nome, { maxDiffPixels: 0, threshold: 0 })` e `--update-snapshots`; rode uma vez sem mudança, que precisa passar (senão a tela é instável); faça a mudança, monte de novo e compare. Diferença de poucos pixels num canto arredondado pode ser ruído: repita duas vezes antes de concluir.

## Critério do piloto

Fica se, nas próximas 3 mudanças de tela, ajudar a achar um problema ou poupar uma pergunta do dono. Se não, sai, com a lição anotada no `docs/DECISOES.md`.
