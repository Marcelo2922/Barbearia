# Barbearia no ar — passo a passo do zero

Sistema de gestão para barbearia: página pública de agendamento, painel do dono
(agenda, clientes, caixa, relatórios) e lembretes por WhatsApp (link pronto).

Esta versão foi preparada para ficar **no ar sem o seu PC ligado**, usando só
serviços gratuitos:

| Peça | Onde fica | Para quê |
|---|---|---|
| Banco de dados (PostgreSQL) | **Neon** | Guardar agendamentos, clientes e caixa |
| Site + servidor (API) | **Render** | Um serviço só serve o site e a API |
| Código | **GitHub** | O Render pega o código de lá |

Você **não precisa instalar nada no PC** para publicar: é tudo pelo navegador.
São 4 etapas, na ordem. Faça uma de cada vez e só avance quando a anterior
terminar. Se travar em alguma tela, tire um print e peça ajuda com o print.

> **Regra de ouro:** a `DATABASE_URL` do Neon é uma senha. Não cole ela em
> chat, não coloque no código e não suba para o GitHub. Ela só vai no painel
> do Render (etapa 3).

---

## Etapa 1 — Criar o banco no Neon (5 min)

1. Entre em **https://neon.tech** e clique em **Sign up**.
2. Escolha **Continue with GitHub** e autorize (usa a sua conta do GitHub).
3. Na tela de criar projeto:
   - **Project name:** `barbearia`
   - **Postgres version:** deixe a que vier marcada.
   - **Region:** se aparecer **AWS South America (São Paulo)**, escolha ela;
     senão deixe a padrão.
   - Clique em **Create project**.
4. O Neon mostra a tela do projeto com um botão **Connect** (ou uma caixa
   "Connection string"). Clique nele.
5. Na janela que abre:
   - Se houver um interruptor **Pooled connection**, **desligue** ele.
     Queremos a conexão direta (é a que funciona para criar as tabelas).
   - Copie a **connection string** inteira. Ela tem este formato:
     `postgresql://usuario:senha@ep-alguma-coisa.sa-east-1.aws.neon.tech/neondb?sslmode=require`
6. Cole essa linha num bloco de notas só seu. Você vai usar na etapa 3.
   Não feche a aba do Neon ainda — se perder a linha, é só clicar em
   **Connect** de novo e copiar outra vez.

✅ **Você terminou esta etapa quando:** tem a linha `postgresql://...` copiada.

---

## Etapa 2 — Subir o código para o GitHub (5 min)

1. Descompacte o `barbearia-deploy.zip` numa pasta do PC (botão direito →
   Extrair tudo). Dentro dela você deve ver as pastas `backend` e `frontend`
   e os arquivos `package.json`, `render.yaml` e `README.md`.
2. Entre em **https://github.com/new** (logado na sua conta).
3. Preencha:
   - **Repository name:** `barbearia`
   - **Private** (marcado) — o código fica só seu; o Render consegue acessar
     mesmo assim, porque você autoriza na etapa 3.
   - **Não** marque "Add a README file" nem nenhuma outra caixinha.
   - Clique em **Create repository**.
4. Na página do repositório vazio, clique no link
   **"uploading an existing file"**.
5. Abra a pasta descompactada no Explorador de Arquivos, selecione **tudo que
   está dentro dela** (as pastas `backend` e `frontend` e os arquivos soltos,
   incluindo o `render.yaml`) e **arraste para a janela do GitHub**.
   - Arraste o **conteúdo** da pasta, não a pasta de fora nem o `.zip`.
   - Não arraste nenhuma pasta `node_modules` (não deve existir nenhuma).
6. Espere a lista de arquivos carregar, desça a página e clique em
   **Commit changes**.
7. Confira: na página do repositório devem aparecer `backend`, `frontend`,
   `package.json` e `render.yaml` na raiz.

✅ **Você terminou esta etapa quando:** o GitHub mostra as pastas e o
`render.yaml` na página inicial do repositório `barbearia`.

---

## Etapa 3 — Publicar no Render (10 min, quase tudo automático)

1. Entre em **https://render.com** e clique em **Get Started** /
   **Sign up with GitHub**. Autorize o acesso quando o GitHub pedir
   (pode autorizar só o repositório `barbearia`, se ele perguntar).
2. No painel do Render, clique em **New +** (canto superior direito) e
   escolha **Blueprint**.
3. Selecione o repositório **`barbearia`** e clique em **Connect**.
4. O Render lê o arquivo `render.yaml` do projeto e mostra um serviço
   chamado **barbearia**. Ele vai pedir o valor de **`DATABASE_URL`**:
   cole aqui a linha `postgresql://...` que você copiou do Neon na etapa 1.
   (A outra variável, `JWT_SECRET`, ele inventa sozinho.)
5. Clique em **Apply** / **Create** e espere. O Render vai, sozinho:
   - instalar as dependências e compilar o site (`npm run build`);
   - criar as tabelas no Neon e cadastrar o usuário inicial
     (`npm start` roda a migration e o seed antes de ligar o servidor).
   Isso leva alguns minutos. Na aba **Logs** você vê o andamento; quando
   aparecer **`API na porta ...`**, subiu.
6. No topo da página do serviço aparece o endereço público, algo como
   `https://barbearia-xxxx.onrender.com`. **Esse é o link do seu site.**
   Clique nele.

✅ **Você terminou esta etapa quando:** o link abre a página de agendamento
da barbearia (serviços Corte, Barba, Corte + Barba).

> **Primeira abertura lenta é normal:** no plano grátis o Render "dorme"
> depois de ~15 minutos sem visita e acorda na próxima visita, o que pode
> levar até ~1 minuto. Não é erro; é só esperar e recarregar.

---

## Etapa 4 — Primeiro acesso e ajustes (5 min)

1. Abra `https://SEU-LINK.onrender.com/admin`.
2. Entre com o login inicial:
   - **E-mail:** `admin@barbearia.local`
   - **Senha:** `trocar123`
3. **Troque a senha na hora:** Config → Trocar minha senha. Essa senha inicial
   é conhecida por quem tem o código; não deixe ela ativa.
4. No painel, ajuste o básico:
   - nome do profissional (vem "Profissional 1"), dias e horários de trabalho;
   - serviços, preços e duração (vem Corte R$ 45, Barba R$ 30,
     Corte + Barba R$ 70).
5. Teste como cliente: abra o link principal (sem `/admin`), escolha um
   serviço e um horário e faça um agendamento de teste. Ele deve aparecer
   na agenda do painel.

Pronto: o site está no ar, o banco está no Neon e nada depende do seu PC.

---

## Se der erro

| O que você vê | O que fazer |
|---|---|
| Render: build falhou | Abra a aba **Logs** e leia as últimas linhas. Se falar de `DATABASE_URL`, volte em Environment e confira se colou a linha inteira do Neon, sem espaços. |
| Logs: `P1001: Can't reach database server` | A `DATABASE_URL` está errada ou é a conexão "pooled". Volte no Neon → Connect, desligue **Pooled connection**, copie de novo e cole no Render em **Environment → DATABASE_URL**, depois **Manual Deploy → Deploy latest commit**. |
| Site abre mas não carrega serviços | Espere 1 minuto (serviço acordando) e recarregue. Se continuar, veja os **Logs** do Render. |
| Login inicial não entra | Veja nos Logs se apareceu `Seed ok`. Se o seed não rodou, o deploy falhou antes — corrija o erro dos Logs e faça **Manual Deploy** de novo. |
| GitHub recusou o upload | Você arrastou a pasta de fora ou o `.zip`. Arraste só o conteúdo de dentro da pasta descompactada. |
| Render não achou o Blueprint | O `render.yaml` não está na raiz do repositório. Confira a etapa 2, passo 7. |

Em qualquer caso: print da tela + as últimas linhas dos Logs do Render
resolvem quase tudo. **Nunca cole a `DATABASE_URL` no print.**

---

## Depois de publicado

- **Atualizar o sistema:** qualquer alteração que você subir no GitHub
  (Commit changes) faz o Render republicar sozinho. As tabelas e o usuário
  inicial são conferidos a cada subida sem apagar seus dados — o seed não
  reseta a senha que você trocou.
- **Limites do grátis:** Render dorme sem visita (acorda em ~1 min) e o
  Neon pausa o banco sem uso (acorda sozinho na primeira consulta). Para uma
  barbearia começando, isso basta; se um dia o movimento crescer, os dois têm
  plano pago que tira o "sono".
- **WhatsApp:** sem a API oficial da Meta, o sistema gera o link `wa.me` com
  a mensagem pronta na aba Lembretes — você toca e envia pelo seu WhatsApp.
  Envio automático exige `WHATSAPP_TOKEN` e `WHATSAPP_PHONE_ID` no painel
  do Render (Environment), com templates aprovados na Meta.
- **Segurança:** repositório privado, senha do admin trocada e
  `DATABASE_URL` só no painel do Render. O arquivo `backend/.env.example`
  é só um modelo com os nomes das variáveis — nenhum segredo vai no código.

## Rodar no PC (opcional, para estudar)

Precisa de Node 18+. Crie `backend/.env` a partir de `backend/.env.example`
com a `DATABASE_URL` do Neon (ou de um Postgres local) e um `JWT_SECRET` seu:

```
npm run build          # instala tudo e compila o site
npm start              # cria tabelas, seed e sobe em http://localhost:3333
```

Para desenvolver com recarregamento automático, dois terminais:
`npm run dev:backend` e `npm run dev:frontend` (site em
http://localhost:5173). Testes da API: `cd backend && npm test` — atenção,
o teste apaga agendamentos/clientes/movimentações do banco configurado;
use um banco de desenvolvimento, nunca o de produção.
