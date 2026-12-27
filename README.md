# minhas-passagens

Organize as passagens aéreas que você comprou, acompanhe preços de rotas que interessam e veja feriados no calendário. Tudo em um app mobile-first, em português, hospedado em planos gratuitos. Cada pessoa usa as próprias chaves de API, então o custo de uma nunca cai na conta de outra.

> Projeto pessoal, em construção, com código aberto sob licença MIT. O andamento está em [`docs/ESTADO.md`](docs/ESTADO.md) e as decisões em [`docs/DECISOES.md`](docs/DECISOES.md).

## O que é

Três funcionalidades, pensadas para quem viaja com frequência (o caso de origem é a ponte aérea Rio–São Paulo semanal):

1. **Minhas passagens.** Registre compras colando o e-mail de confirmação, enviando print/PDF ou cadastrando à mão. O app extrai voo, localizador, horários e valor com a API da Anthropic e pede sua revisão. Mostra o próximo voo em destaque e avisa sobre check-in, conflito de horário, trecho faltando, compra duplicada, cancelamentos, reembolsos e créditos. Gastos por mês, companhia, canal de compra e rota.
2. **Monitor de preços.** Defina rotas, período (regra recorrente como "toda segunda até 8h", datas fixas, janelas flexíveis ou feriado prolongado) e preço-alvo. O sistema consulta periodicamente uma API de preços e avisa por push, Telegram ou e-mail quando o preço atinge ou se aproxima do alvo. Histórico por rota.
3. **Feriados.** Nacionais (fixos e móveis), estaduais e municipais selecionáveis, e religiosos (judaicos, com início ao pôr do sol). O app destaca feriados perto de viagens e de datas monitoradas e sugere emendas.

## Como usar

1. Abra o app e clique em **Entrar com Google**.
2. Em **Ajustes → Perfil**, confira fuso horário, estado (para feriados estaduais) e janela de silêncio dos avisos.
3. Em **Ajustes → Integrações**, cole sua chave da Anthropic (necessária para extrair passagens de e-mails, textos e prints).
4. Em **Calendário**, veja os feriados do ano, oculte os que não importam e adicione os da sua cidade.
5. Em **Passagens → + Nova**, cole o e-mail de confirmação, envie um print/PDF ou preencha à mão; confira e salve. O próximo voo aparece em destaque.
6. Em **Ajustes → Notificações**, conecte o Telegram e/ou ative o push no celular (no iPhone, primeiro adicione o app à Tela de Início).
7. Em **Ajustes → Sua rotina**, escreva os dias e o teto da sua ponte aérea e cole em **Ajustes → Integrações** a chave da fonte de preços. Os avisos chegam pelos canais de Notificações.

## Como rodar localmente

Pré-requisitos: Node.js 22 ou superior e npm.

```bash
git clone https://github.com/gustavoGopp/minhas-passagens.git
```

```bash
cd minhas-passagens && npm install
```

```bash
cp .env.example .env.local
```

Preencha o `.env.local` com os valores dos seus serviços (os nomes estão documentados no arquivo). Depois:

```bash
npm run dev
```

Abra http://localhost:3000.

Outros comandos:

| Comando             | O que faz                         |
| ------------------- | --------------------------------- |
| `npm test`          | Roda os testes de lógica (Vitest) |
| `npm run lint`      | ESLint                            |
| `npm run format`    | Prettier em todo o projeto        |
| `npm run typecheck` | Checagem de tipos do TypeScript   |
| `npm run build`     | Build de produção do Next.js      |
| `npm run verify`    | Tudo acima, de uma vez (é a CI)   |

## Como fazer deploy (sua própria cópia)

O projeto roda inteiro em planos gratuitos. Cada passo abaixo leva poucos minutos.

### 1. Supabase (banco e login)

1. Crie um projeto em https://supabase.com (plano Free; região `South America (São Paulo)`).
2. Em **Project Settings → API**, copie a URL do projeto, a chave pública (`anon` / `publishable`) e a chave secreta (`service_role` / `secret`).
3. Aplique as migrações pelo workflow **Supabase — migrações e publicação** do seu fork (ele roda depois de cada CI verde na main e espera a sua aprovação quando há migração; na primeira vez, dispare à mão em **Actions → Supabase — migrações e publicação → Run workflow**). Antes, crie os ambientes e as credenciais descritos em [`supabase/README.md`](supabase/README.md).

### 2. Google (botão "Entrar com Google")

1. Em https://console.cloud.google.com crie um projeto e abra **APIs e serviços → Tela de permissão OAuth** (ou "Google Auth Platform"). Tipo externo; adicione seu e-mail como usuário de teste ou publique.
2. Em **Credenciais → Criar credenciais → ID do cliente OAuth**, tipo **Aplicativo da Web**:
   - Origens JavaScript autorizadas: `http://localhost:3000` e a URL do seu deploy (ex.: `https://minhas-passagens.vercel.app`).
   - URIs de redirecionamento autorizados: `https://<ref-do-projeto>.supabase.co/auth/v1/callback` (o valor exato aparece no Supabase, em **Authentication → Providers → Google**).
3. No Supabase, em **Authentication → Providers → Google**, ative e cole o Client ID e o Client Secret.
4. Em **Authentication → URL Configuration**: Site URL = URL do deploy; Redirect URLs = `https://<seu-app>.vercel.app/**` e `http://localhost:3000/**`.

### 3. Vercel (hospedagem)

1. Faça um fork deste repositório e importe-o em https://vercel.com (plano Hobby). O build é detectado automaticamente.
2. Em **Settings → Environment Variables**, cadastre:

| Variável                        | Valor                                             |
| ------------------------------- | ------------------------------------------------- |
| `NEXT_PUBLIC_APP_URL`           | Opcional. O login usa a URL real de cada acesso   |
| `NEXT_PUBLIC_SUPABASE_URL`      | URL do projeto Supabase                           |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | chave pública do Supabase                         |
| `SUPABASE_SERVICE_ROLE_KEY`     | chave secreta do Supabase (só servidor)           |
| `BYOK_MASTER_KEY`               | 32 bytes em base64; gere com o comando abaixo     |
| `CRON_SECRET`                   | Segredo do vigia diário; gere com o mesmo comando |

```bash
openssl rand -base64 32
```

3. A main não é publicada sozinha (`vercel.json`): quem publica é o workflow de migrações, depois de aplicar o banco. Em **Settings → Git → Deploy Hooks**, crie um gancho para o branch `main` e guarde o endereço como segredo `PROD_VERCEL_DEPLOY_HOOK` no ambiente `producao-rotina` do GitHub. Na primeira vez, faça um deploy à mão.
4. Abra a URL, clique em **Entrar com Google** e, em **Ajustes → Integrações**, cole sua chave da Anthropic.

Guarde a `BYOK_MASTER_KEY` com cuidado: ela cifra as chaves de API de todos os usuários. Se mudar, as chaves salvas deixam de ser legíveis e cada pessoa precisa colar a sua de novo.

### 4. Chaves de API de cada usuário

Cada pessoa cola as próprias chaves (Anthropic, API de preços) na tela de Integrações. Elas ficam cifradas no banco com AES-256-GCM e nunca vão ao navegador. O uso é cobrado na conta de quem forneceu a chave.

Sem `CRON_SECRET`, o vigia diário (`/api/jobs/watchdog`) fica desligado e responde 503.

### 5. Avisos, agendador e backup

1. **Agendador e avisos:** em Actions, rode **Supabase — notificações e agendador** com a URL do seu app. Ele gera as chaves de push, agenda o ciclo de 5 minutos no banco e, se houver `PROD_TELEGRAM_BOT_TOKEN`, registra o bot do Telegram. O workflow espera a sua aprovação.
2. **Backup:** o workflow **Supabase — backup** roda todo domingo e guarda 4 cópias cifradas. A restauração está descrita em [`.claude/skills/restaurar-backup/SKILL.md`](.claude/skills/restaurar-backup/SKILL.md).
3. **Vigia:** com `CRON_SECRET` definido, o app avisa por e-mail se o agendador parar ou se o backup atrasar mais de 8 dias.

### 6. Gmail: encontrar passagens no e-mail (opcional)

O app lê o Gmail com permissão só de leitura (`gmail.readonly`), num passo separado do login. Para uso pessoal (menos de 100 usuários), o Google dispensa a verificação: aparece a tela de "app não verificado" e você segue em **Avançado → Acessar**.

1. No mesmo projeto do Google Cloud do login, em **APIs e serviços → Biblioteca**, ative a **Gmail API**.
2. Em **Google Auth Platform → Acesso a dados**, adicione o escopo `https://www.googleapis.com/auth/gmail.readonly`.
3. Em **Público**, deixe o app **Em produção**. No status "Teste", o Google encerra o acesso a cada 7 dias.
4. Em **Clientes**, no cliente Web do login, adicione o URI de redirecionamento `https://<seu-app>.vercel.app/api/gmail/callback` (e `http://localhost:3000/api/gmail/callback` para rodar localmente). Se o secret atual não estiver visível, crie um novo.
5. Na Vercel, cadastre `GOOGLE_OAUTH_CLIENT_ID` e `GOOGLE_OAUTH_CLIENT_SECRET` e faça um deploy.
6. No app, em **Ajustes → Integrações → Gmail**, clique em **Conectar o Gmail**.

O acesso fica cifrado no banco (AES-256-GCM, preso ao seu usuário). "Desconectar" revoga no Google e apaga. Apagar a conta também revoga.

## Arquitetura em uma frase

Next.js 16 (App Router, TypeScript, Tailwind) na Vercel; Supabase para login com Google, Postgres com Row Level Security e armazenamento; API da Anthropic para extrair passagens; Telegram, Web Push e Resend para avisos; agendamento com pg_cron. Detalhes, alternativas avaliadas e custos em [`docs/PESQUISA.md`](docs/PESQUISA.md).

## Segurança e privacidade

- Nenhum segredo no repositório. `.env.example` só lista nomes.
- Dados de cada usuário isolados por Row Level Security.
- O texto, print ou PDF enviado para extração não é guardado: vai só para a API da Anthropic, com a chave de quem enviou, e é descartado. Ficam só os dados estruturados da passagem.
- Você pode exportar e apagar sua conta a qualquer momento.

## Créditos de dados

Feriados estaduais e municipais derivados do pacote [date-holidays](https://github.com/commenthol/date-holidays), dados sob licença CC BY-SA 3.0. O arquivo `src/data/feriados-regionais.json` é distribuído sob a mesma licença. Feriados nacionais e o calendário hebraico são calculados pelo próprio projeto.

## Licença

[MIT](LICENSE).
