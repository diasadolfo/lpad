# LPAD

LPAD: aplicativo web de controle financeiro, com login pela conta Google e controle de usuários.

- **Login com Google:** usa o Firebase Authentication.
- **Lista de acesso:** só entram os e-mails autorizados por um administrador.
- **Dados privados:** cada pessoa vê e altera apenas os próprios lançamentos. Isso é garantido pelas regras do banco (`firestore.rules`), não só pela tela.
- **Funções:** saldo do mês, receitas e despesas, taxa de poupança, saldo acumulado, gráfico dos últimos 6 meses, orçamento por categoria, extrato com busca e filtro, edição, exclusão com "desfazer" e cópia do mês em CSV.
- **Categorias de despesa:** Moradia, Alimentação, Transporte, Saúde, Lazer, Educação, Contas, Compras e Outros.
- **Leitura de comprovantes:** tire uma foto ou envie um PDF, e o app preenche o lançamento sozinho.

## Estrutura

```
public/
  index.html          tela do app
  style.css           visual
  app.js              lógica (login, dados, administração)
  firebase-config.js  configuração do seu projeto Firebase (preencher)
firestore.rules       regras de segurança do banco
firebase.json         configuração de hospedagem
.firebaserc           ID do projeto (preencher)
```

## Como colocar no ar (cerca de 15 minutos)

### 1. Crie o projeto no Firebase
1. Acesse https://console.firebase.google.com e clique em **Adicionar projeto**. O Google Analytics é opcional.
2. Anote o **ID do projeto**, por exemplo `lpad-12345`.

### 2. Ative o login com Google
1. No menu, abra **Build → Authentication → Primeiros passos**.
2. Na aba **Método de login**, ative **Google**, escolha o e-mail de suporte e salve.

### 3. Crie o banco de dados
1. Abra **Build → Firestore Database → Criar banco de dados**.
2. Escolha a região `southamerica-east1` (São Paulo) e o **modo de produção**.

### 4. Registre o app da Web e copie a configuração
1. Abra **Configurações do projeto** (ícone de engrenagem) → **Seus apps** → ícone `</>`.
2. Dê um nome ao app. Não precisa marcar o Hosting nesta etapa.
3. Copie os valores de `firebaseConfig` para `public/firebase-config.js`.
4. Em `.firebaserc`, troque `SEU-PROJETO` pelo ID do projeto.

### 5. Autorize o primeiro administrador (você)
No **Firestore Database**, crie manualmente:
- Coleção: `allowed`
- ID do documento: **seu e-mail Google em letras minúsculas**, por exemplo `adolfo@gmail.com`
- Campo: `role` (string) = `admin`

Depois disso, os outros usuários são autorizados pela própria tela do app, na seção **Usuários autorizados**.

### 6. Publique

Recomendado: use a **publicação automática** descrita abaixo. Pelo computador, também funciona assim:
No computador, com o [Node.js](https://nodejs.org) instalado, rode na pasta do projeto:

```bash
npm install -g firebase-tools
firebase login
firebase deploy
```

O endereço do app aparece no final, por exemplo `https://SEU-PROJETO.web.app`. Esse domínio já vem liberado para o login com Google.

> Se for usar outro domínio, como o GitHub Pages, adicione-o em **Authentication → Configurações → Domínios autorizados**. Publique as regras pelo menos uma vez com `firebase deploy --only firestore:rules`.

## Publicação automática (GitHub Actions)

A cada atualização da branch `main`, o GitHub publica o app e as regras do banco no Firebase. O endereço é https://SEU-PROJETO.web.app.

Para isso funcionar, configure a chave uma única vez:

1. No Console do Firebase, abra **Configurações do projeto → Contas de serviço** e toque em **Gerar nova chave privada**. Um arquivo `.json` será baixado. Guarde-o com cuidado e **nunca** o envie para o repositório.
2. No GitHub, abra o repositório e vá em **Settings → Secrets and variables → Actions → New repository secret**.
   - Name: `FIREBASE_SERVICE_ACCOUNT`
   - Secret: todo o conteúdo do arquivo `.json`
3. Em **Actions → Publicar no Firebase → Run workflow**, rode a primeira publicação.

Enquanto a chave não estiver configurada, a publicação é pulada e aparece um aviso, sem erro.

## Leitura de comprovantes (IA)

No formulário de lançamento, o botão **Ler comprovante** abre a câmera, a galeria ou um PDF. O app envia a imagem ao Gemini pelo **Firebase AI Logic**. Ele lê o valor total, a data, o estabelecimento ou recebedor, sugere a categoria e preenche o formulário. **Nada é salvo automaticamente**: confira os campos e toque em Adicionar.

Funciona com cupom fiscal e NFC-e, nota fiscal, recibo, comprovante de Pix, TED ou boleto, e prints de app de banco. A imagem não é guardada pelo app.

### Ativar (uma vez)

1. No Console do Firebase, abra **AI Logic** (em Serviços de IA) → **Primeiros passos** e escolha **Gemini Developer API**.
2. **App Check**, necessário porque o Firebase passou a exigi-lo para o AI Logic:
   1. No Google Cloud Console, abra **Segurança → reCAPTCHA → Criar chave**, do tipo **Site**. Inclua os domínios `SEU-PROJETO.web.app` e `SEU-PROJETO.firebaseapp.com`.
   2. No Firebase, abra **App Check → Apps → app da Web → reCAPTCHA Enterprise** e cole o **ID da chave**.
   3. Coloque o mesmo ID em `recaptchaSiteKey`, no arquivo `public/firebase-config.js`. Essa chave é pública e não é segredo.

O modelo usado é o `gemini-3.5-flash-lite`, definido em `MODEL` no arquivo `app.js`. Para uso familiar, o custo deve ficar dentro da cota gratuita.

## Como funciona o controle de usuários

| Perfil | Pode |
|---|---|
| Administrador | Usar o app e autorizar ou remover e-mails |
| Usuário | Usar o app com os próprios dados |
| Não autorizado | Vê a tela "Acesso não autorizado" e nada mais |

- Um administrador não consegue remover nem rebaixar a si mesmo. Isso evita que o app fique sem administrador.
- Remover um e-mail da lista bloqueia o acesso na hora, mas os lançamentos dessa pessoa continuam guardados no banco.
- Nem o administrador vê os lançamentos dos outros pela tela. Pelo Console do Firebase, porém, o dono do projeto tem acesso técnico a todo o banco.

## Onde os dados ficam

```
allowed/{email}          { role: "admin" | "user" }
users/{uid}              { bud: { categoria: limite } }
users/{uid}/tx/{id}      { t: "r"|"d", desc, v, cat, d: "AAAA-MM-DD" }
```

O plano gratuito do Firebase (Spark) é mais do que suficiente para uso familiar.
