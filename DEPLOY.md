# DEPLOY.md — Como publicar o AchaProfissional (passo a passo)

> O site **não** está no ar ainda. Este pacote deixa ele pronto para publicar. Você vai precisar de: uma conta no GitHub (grátis), uma conta na hospedagem (grátis) e, se quiser, um domínio (opcional).

## Opção 1 — Render (recomendado, grátis)

O plano gratuito do Render desliga o serviço após ~15 minutos sem uso (a primeira visita depois disso demora ~1 minuto para acordar). É normal no plano grátis. O disco persistente abaixo é o ponto mais importante: **sem ele, o banco de dados é apagado a cada reinício e todos os cadastros somem.**

### 1. Coloque o código no GitHub
1. Crie uma conta em https://github.com (se ainda não tiver).
2. Crie um repositório novo chamado `achaprofissional` (público ou privado, tanto faz).
3. Envie esta pasta `achaprofissional-deploy` para ele. Pelo site do GitHub: **Add file → Upload files**, ou pelo terminal, dentro da pasta:
   ```bash
   git init
   git add .
   git commit -m "AchaProfissional"
   git branch -M main
   git remote add origin https://github.com/SEU-USUARIO/achaprofissional.git
   git push -u origin main
   ```
   O `.gitignore` já impede o envio de `node_modules/` e do banco local.

### 2. Crie o serviço no Render
1. Crie uma conta em https://render.com (dá para entrar com o GitHub).
2. **New → Web Service** → **Build and deploy from a Git repository** → escolha o repositório `achaprofissional`.
3. Preencha:
   - **Name:** `achaprofissional`
   - **Region:** Oregon (ou a mais próxima)
   - **Branch:** `main`
   - **Runtime:** `Node`
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** `Free`
   - Ou simplesmente use o arquivo `render.yaml` da pasta: **New → Blueprint** e aponte para o repositório — ele já traz essas configurações.
4. Antes de criar, em **Environment Variables**, adicione:
   - `SESSION_SECRET` = uma senha longa e aleatória (ex.: gere em https://www.uuidgenerator.net/ ou invente uma frase longa com letras e números)
   - `ALLOW_RESET_CODE_IN_RESPONSE` = `false` (para o código de recuperação **não** aparecer na tela em produção)
   - `NODE_ENV` = `production`
5. **Disco persistente (obrigatório):** depois de criar o serviço, vá em **Disks → Add Disk**:
   - **Name:** `achaprofissional-data`
   - **Mount Path:** `/opt/render/project/src/data`
   - **Size:** `1 GB` (mínimo do plano gratuito)
   - Salve. ⚠️ Sem este disco, o banco SQLite é apagado quando o serviço reinicia.
   - As fotos enviadas ficam em `public/uploads/` — no plano gratuito do Render, elas também podem sumir no reinício. Para fotos 100% persistentes, o ideal é depois migrar o upload para um armazenamento como Cloudinary ou S3 (o código de upload está isolado no `multer` em `server.js`).
6. Clique em **Deploy Web Service** (ou **Manual Deploy → Deploy latest commit**).
7. Quando terminar, o Render mostra a URL, algo como `https://achaprofissional.onrender.com`. Abra e teste: busca, login do administrador (`admin@achaprofissional.com.br` / `admin123`), cadastro de um profissional de teste.

### 3. Primeiras coisas a fazer depois de publicar
1. **Troque a senha do administrador.** Entre com `admin@achaprofissional.com.br` / `admin123` e, por enquanto, a forma mais simples é apagar essa conta e criar outra? Não — o painel ainda não tem troca de senha do admin. Faça assim: conecte-se ao banco uma vez (Render → Shell) e rode:
   ```bash
   node -e "const b=require('bcryptjs');const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync('data/achaprofissional.db');db.prepare(\"UPDATE users SET password_hash=? WHERE email='admin@achaprofissional.com.br'\").run(b.hashSync('SUA-NOVA-SENHA-FORTE',10));console.log('senha trocada')"
   ```
2. Configure o envio de e-mail para a recuperação de senha (abaixo).
3. Se quiser um endereço próprio (ex.: `www.achaprofissional.com.br`), compre o domínio num registrador (Registro.br, GoDaddy etc.) e, no Render, vá em **Settings → Custom Domain** e siga as instruções de DNS dele.

## Opção 2 — Railway (alternativa)

1. Conta em https://railway.app (grátis com créditos iniciais; depois pode passar a cobrar conforme o uso — confira o plano atual antes).
2. **New Project → Deploy from GitHub repo** → escolha o repositório.
3. Em **Variables**, adicione `SESSION_SECRET` (senha longa) e `ALLOW_RESET_CODE_IN_RESPONSE=false`.
4. Em **Volumes**, crie um volume montado em `/app/data` (o banco fica em `data/achaprofissional.db`).
5. O Railway detecta o `npm start` sozinho. Abra a URL gerada em **Settings → Networking → Generate Domain**.

## E-mail para recuperação de senha (produção)

Hoje a rota `POST /api/auth/forgot` em `server.js` gera o código e registra no log do servidor. Para o usuário receber por e-mail:

1. Crie uma conta num serviço de e-mail transacional (ex.: **Resend** — tem plano gratuito — ou SendGrid).
2. Instale o SDK (`npm install resend`) e, na rota `forgot`, depois de gerar o `code`, envie um e-mail para `u.email` com o assunto “Seu código de recuperação — AchaProfissional” e o código no corpo.
3. Guarde a chave do serviço numa variável de ambiente (ex.: `RESEND_API_KEY`), nunca direto no código.

## Pagamento do plano Destaque (produção)

Hoje o botão “Assinar Destaque” ativa o plano em modo demonstração. Para cobrar R$ 29,90/mês de verdade:

1. Crie uma conta no **Mercado Pago** (recomendado no Brasil) ou Stripe.
2. Crie uma assinatura/plano de R$ 29,90/mês no painel do gateway.
3. Na rota `POST /api/plans/upgrade`, redirecione o profissional para o checkout do gateway e só marque `plan='destaque'` quando o gateway confirmar o pagamento (webhook).

## Atualizar o site depois de publicado

Toda mudança no código: faça o commit e o `git push` para o GitHub — o Render/Railway faz o deploy novo sozinho. O banco e o disco **não** são apagados nesse processo.

## Testar em casa antes de publicar

```bash
npm install
npm start
# abrir http://localhost:3000
```
