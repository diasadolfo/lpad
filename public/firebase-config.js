// Configuração do projeto Firebase do LPAD.
// Cole aqui os valores de: Console do Firebase → Configurações do projeto → Seus apps → App da Web.
// Esses valores identificam o projeto e não são senhas: a proteção dos dados vem das regras em firestore.rules.
export const firebaseConfig = {
  apiKey: "COLE_AQUI",
  authDomain: "SEU-PROJETO.firebaseapp.com",
  projectId: "SEU-PROJETO",
  storageBucket: "SEU-PROJETO.firebasestorage.app",
  messagingSenderId: "COLE_AQUI",
  appId: "COLE_AQUI",
};

// Chave do site reCAPTCHA Enterprise usada pelo App Check (protege a leitura de comprovantes por IA).
// Deixe vazio até criar a chave; veja o README, seção "Leitura de comprovantes".
export const recaptchaSiteKey = "";
