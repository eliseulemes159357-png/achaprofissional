# AchaProfissional — pacote para publicar

Plataforma completa, em português do Brasil, para clientes encontrarem profissionais autônomos (pintor, soldador, eletricista, pedreiro, encanador, marceneiro, diarista, técnico de ar-condicionado etc.).

**Tudo fica salvo no banco de dados** (SQLite): cadastros, perfis, avaliações, pedidos de orçamento, favoritos e denúncias. Nada se perde ao recarregar a página. Esta **não** é a versão estática — é a versão 100% funcional, pronta para hospedar.

## O que tem no site

- Página inicial com busca grande **“Qual profissional você procura?”** e profissões mais buscadas
- Busca sem cadastro, com filtros de profissão, cidade, nota mínima e disponibilidade
- **Todas as 5.571 cidades do Brasil, de A a Z** (`public/cities.js`, gerada da API oficial do IBGE), no formato `Nome (UF)` — cidades de mesmo nome em estados diferentes não se confundem
- Cadastro e login de profissional e de cliente (e-mail, senha + confirmação), senha com hash (bcrypt)
- Recuperação de senha por código de 6 dígitos (ver “E-mail” abaixo)
- Perfil do profissional: nome, profissão, cidade e bairro, WhatsApp, descrição, faixa de preço ou “orçamento grátis”, foto de perfil e fotos de trabalhos (upload), idade opcional (nunca aparece na busca), selo “verificado” após envio de documento e aprovação do administrador
- Perfil público com fotos, nota média em estrelas, total de avaliações, botão de WhatsApp e pedido de orçamento
- **Avaliações:** só pode avaliar quem entrou em contato pelo site (WhatsApp pelo site ou pedido de orçamento) — evita avaliações falsas. O profissional pode responder. Dá para denunciar perfil ou avaliação.
- Favoritos (exige login de cliente)
- Pedidos de orçamento: o cliente descreve o serviço e o profissional responde no painel
- Planos: Grátis (perfil básico, até 3 fotos) e **Destaque — R$ 29,90/mês** (topo da busca com destaque, até 10 fotos, mais pedidos de orçamento)
- Painel do administrador: aprovar documentos/verificações, tratar denúncias, remover perfis e avaliações
- Política de Privacidade e Termos de Uso (LGPD)

## Acesso de demonstração

| Quem | E-mail | Senha |
|---|---|---|
| Administrador | `admin@achaprofissional.com.br` | `admin123` |
| Profissionais de exemplo | `carlos.eletricista@exemplo.com.br` etc. | `senha123` |
| Clientes de exemplo | `cliente1@exemplo.com.br` etc. | `senha123` |

⚠️ **Troque a senha do administrador assim que publicar** (entre com ela, ou apague/adicione outro administrador direto no banco — ver DEPLOY.md).

## Rodar no seu computador (local)

Pré-requisito: [Node.js 22 ou mais novo](https://nodejs.org/) instalado.

```bash
cd achaprofissional-deploy
npm install
npm start
```

Abra no navegador: **http://localhost:3000**

O banco de dados é criado sozinho em `data/achaprofissional.db`, já com 8 profissionais de exemplo e avaliações. As fotos enviadas ficam em `public/uploads/`.

## Publicar de graça (resumo)

O passo a passo completo está em **[DEPLOY.md](DEPLOY.md)**.

Resumo — **Render (recomendado, plano gratuito)**:

1. Crie uma conta no GitHub e no [Render](https://render.com/) (grátis).
2. Suba esta pasta para um repositório no GitHub.
3. No Render: **New → Web Service →** escolha o repositório → Runtime **Node** → Build Command `npm install` → Start Command `npm start`.
4. Em **Environment**, crie a variável `SESSION_SECRET` com uma senha longa e aleatória.
5. Em **Disks**, crie um disco persistente montado em `/opt/render/project/src/data` (é ele que impede o banco e as fotos de sumirem a cada reinício do plano gratuito). Sem o disco, os cadastros somem quando o serviço reinicia.
6. Clique em **Deploy** e use a URL que o Render der (ex.: `https://achaprofissional.onrender.com`).

Alternativa: **Railway** — passos no DEPLOY.md.

## E-mail (recuperação de senha)

A recuperação de senha já funciona: gera um código de 6 dígitos válido por 30 minutos. Mas **enviar o código por e-mail exige um serviço de e-mail** — nenhum vem embutido.

- **Local / teste:** o código aparece na tela e no log do servidor (`ALLOW_RESET_CODE_IN_RESPONSE=true`, padrão).
- **Em produção:** configure `ALLOW_RESET_CODE_IN_RESPONSE=false` e ligue um serviço como Resend, SendGrid ou o SMTP do seu provedor, no trecho marcado em `server.js` (rota `POST /api/auth/forgot`). Até lá, o código fica registrado no log do servidor.
- **Pagamento do plano Destaque:** a assinatura hoje é ativada em modo demonstração. Para cobrar de verdade, integre um gateway (Mercado Pago ou Stripe) na rota `POST /api/plans/upgrade` — ver DEPLOY.md.

## Estrutura

```
achaprofissional-deploy/
├── server.js            # Servidor Express + SQLite (API + páginas)
├── package.json
├── cities.json          # 5.571 municípios do Brasil (IBGE)
├── public/
│   ├── index.html       # Página única do site
│   ├── app.js           # Frontend (busca, perfis, painel, admin)
│   ├── style.css
│   ├── cities.js        # Lista de cidades usada na busca/cadastro
│   └── uploads/         # Fotos e documentos enviados (persistir no deploy)
├── data/                # Banco SQLite (persistir no deploy)
├── render.yaml          # Configuração pronta para o Render
├── README.md
└── DEPLOY.md            # Passo a passo de publicação
```

## Tecnologias

Node.js + Express + SQLite (`node:sqlite`, sem dependências nativas) + `bcryptjs` + `multer` (upload) + `express-session`. Frontend em HTML/CSS/JS puro, servido pelo mesmo servidor — não precisa de build.
