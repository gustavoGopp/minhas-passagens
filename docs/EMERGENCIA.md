# Emergência

Uma tela, para ler uma vez com calma e consultar na hora do problema. Na dúvida, abra uma sessão do Claude Code e cole a seção que se aplica.

## O app quebrou depois de um merge

1. **Volte o app para a versão anterior.** Na Vercel: projeto → **Deployments** → na publicação anterior, **⋯ → Instant Rollback**. No plano gratuito só dá para voltar **um passo**. Isso não desfaz o banco nem as variáveis de ambiente.
2. Depois do rollback, a Vercel deixa de trocar a versão no ar sozinha. Quando a correção entrar na main e o workflow publicar, confira em **Deployments** que a versão nova está no ar; se não estiver, use **⋯ → Promote** nela.
3. Peça a correção numa sessão nova, com o link do PR que quebrou.

## O app não foi publicado depois do merge

O workflow **Supabase — migrações e publicação** publica o app depois da CI verde e, se houver migração, do seu clique. Em **Actions**, abra a última execução:

- **Esperando aprovação:** havia migração; clique em **Review deployments → Approve**.
- **Falta o segredo `PROD_VERCEL_DEPLOY_HOOK`:** crie o gancho na Vercel (**Settings → Git → Deploy Hooks**, branch `main`) e guarde o endereço nesse segredo, no ambiente `producao-rotina` do GitHub. Depois, **Re-run jobs**.
- **O gancho foi chamado, mas nada mudou na Vercel:** publique à mão em **Deployments → ⋯ → Redeploy** na versão mais nova da main e avise numa sessão. O gancho já funcionou na publicação da 2b, em 27/11.
- **A CI da main falhou:** nada foi publicado de propósito. Peça a correção.

## Não consigo entrar no app (erro do Google)

- **`redirect_uri_mismatch` com `supabase.co/auth/v1/callback`:** o cliente de login do Google perdeu o endereço de retorno do Supabase.
  1. No Supabase, em **Authentication → Sign In / Providers → Google**, copie o começo do Client ID, antes do primeiro `-`: é o número do projeto do Google.
  2. No Google Cloud, procure esse número na aba **Todos** do seletor de projetos. O projeto do login fica numa conta Google diferente da sua conta de sempre.
  3. Abra **APIs e serviços → Credenciais**, entre no cliente com esse ID e adicione `https://gbvwzwpuzlaftinfcxkc.supabase.co/auth/v1/callback` em **URIs de redirecionamento autorizados**, sem apagar os outros. Salve e espere uns 5 minutos.
- **O mesmo erro com `/api/gmail/callback`:** foi ao conectar o Gmail por um endereço que não é o principal. Abra `https://minhas-passagens.vercel.app` e tente de novo.

## Uma migração deu errado

- Migração **não tem desfazer**. Cada uma roda numa transação: se falhou no meio, nada dela ficou gravado e o app não foi publicado. Peça a correção numa sessão nova, que cria uma migração nova.
- Se ela **rodou e estragou dados**, a recuperação é pelo backup, com você presente: skill `restaurar-backup` (`.claude/skills/restaurar-backup/SKILL.md`).

## Algo falha no app, mas ele abre

Desde 26/12/2026 o vigia não manda mais e-mail de falha técnica com o app de pé; as falhas ficam 30 dias no registro. Se você notar algo errado, abra uma sessão e conte o que viu. A sessão investiga com o diagnóstico do banco, que só lê. App parado, banco fora do ar e backup que falhou continuam avisando por e-mail.

## O GitHub avisou que o "Vigia" falhou

O workflow **Vigia** confere todo dia, às 7h23, se o site, o banco e o agendador respondem. Ele roda fora do app, então avisa mesmo quando tudo cai junto.

1. Abra o app. Se ele abrir e mostrar suas passagens, foi passageiro: no GitHub, em Actions → Vigia, clique em "Run workflow" para conferir de novo.
2. Se não abrir, entre em supabase.com/dashboard. Projeto pausado: clique em "Restore project" e espere alguns minutos.
3. Se nada disso resolver, abra uma sessão e cole o texto do erro.

O GitHub desliga agendamentos quando o repositório fica 60 dias sem mudança. Por isso o Vigia também renova, todo dia, ele mesmo e o backup (job "manter"). Se o erro for "Não consegui renovar um agendamento", o app está bem: abra uma sessão e cole o texto. Se mesmo assim o GitHub avisar que desligou um deles: Actions → Vigia (ou "Supabase — backup") → "Enable workflow".

## Suspeita de vazamento (alguém viu o que não devia)

1. Na Vercel, troque `SUPABASE_SERVICE_ROLE_KEY` e `CRON_SECRET` (gere novas no Supabase e com `openssl rand -base64 32`) e publique de novo.
2. Revogue o acesso ao Gmail em https://myaccount.google.com/permissions e troque as suas chaves de API (Anthropic, preços, Resend) nos sites de cada uma; depois cole as novas em **Mais → Integrações**.
3. Não troque a `BYOK_MASTER_KEY` sem um plano: as chaves salvas deixam de abrir.
4. Enquanto o app for de uso particular, não há comunicação obrigatória. Se ele for aberto a outras pessoas, a ANPD pede comunicação de incidente em 3 dias úteis.
