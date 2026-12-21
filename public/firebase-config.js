// Configuração do projeto Firebase do LPAD.
// Projeto Firebase: lapd-b03f3.
// Esses valores identificam o projeto e não são senhas: a proteção dos dados vem das regras em firestore.rules.
export const firebaseConfig = {
  apiKey: "AIzaSyCzm6REdHR9sAIPTCe7cE41pVXDflbI6Q4",
  authDomain: "lapd-b03f3.firebaseapp.com",
  projectId: "lapd-b03f3",
  storageBucket: "lapd-b03f3.firebasestorage.app",
  messagingSenderId: "271153636881",
  appId: "1:271153636881:web:d4b777dc1eeacdae0473b0",
  measurementId: "G-FLMSMJVZC9",
};

// Chave do site reCAPTCHA Enterprise usada pelo App Check (protege a leitura de comprovantes por IA).
// Deixe vazio até criar a chave; veja o README, seção "Leitura de comprovantes".
export const recaptchaSiteKey = "";
