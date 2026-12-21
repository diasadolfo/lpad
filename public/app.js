const FB = "https://www.gstatic.com/firebasejs/13.4.0/";
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { getFirestore, doc, getDoc, setDoc, deleteDoc, collection, onSnapshot, writeBatch } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app-check.js";
import { firebaseConfig, recaptchaSiteKey } from "./firebase-config.js";

const app = initializeApp(firebaseConfig);
// App Check protege o uso da IA (leitura de comprovantes) contra abuso.
if (recaptchaSiteKey) {
  try { initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(recaptchaSiteKey), isTokenAutoRefreshEnabled: true }); }
  catch (e) { console.warn("App Check não iniciado", e); }
}
const auth = getAuth(app);
const fs = getFirestore(app);
const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: "select_account" });

const DEFAULT_CATS = {
  d: ["Moradia", "Alimentação", "Transporte", "Saúde", "Lazer", "Educação", "Contas", "Compras", "Outros"],
  r: ["Salário", "Freelance", "Investimentos", "Outros"],
  i: ["Simples Nacional (DAS)", "ISS", "ICMS", "INSS", "IRPF", "IRPJ / CSLL", "PIS / COFINS", "IPTU", "IPVA", "Outros"],
};
const FIXA = "Outros"; // categoria de reserva: não pode ser renomeada nem excluída
let CATS = structuredClone(DEFAULT_CATS);
const TIPOS = ["d", "r", "i"];
const TIPO_NOME = { d: "despesa", r: "receita", i: "imposto" };
const sign = (t) => (t === "r" ? "+ " : "− ");
const signed = (x) => (x.t === "r" ? x.v : -x.v);
const $ = (id) => document.getElementById(id);
const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pad = (n) => String(n).padStart(2, "0");
const today = () => { const d = new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); };
const addM = (ym, k) => { let [y, m] = ym.split("-").map(Number); m += k; while (m < 1) { m += 12; y--; } while (m > 12) { m -= 12; y++; } return y + "-" + pad(m); };
const mName = (ym, s) => { const [y, m] = ym.split("-").map(Number); return new Date(y, m - 1, 1).toLocaleDateString("pt-BR", s ? { month: "short" } : { month: "long", year: "numeric" }).replace(".", ""); };
const parseV = (s) => { s = String(s).trim().replace(/[R$\s]/g, ""); if (s.includes(",")) s = s.replace(/\./g, "").replace(",", "."); const v = Number(s); return isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : NaN; };
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

let S = { tx: [], bud: {} }, m = today().slice(0, 7), type = "d", editing = null, last = null;
let uid = null, me = null, unsub = [];

/* ---------- Login e autorização ---------- */
function gate(title, msg, opts = {}) {
  document.body.classList.remove("in");
  $("gt").textContent = title; $("gm").textContent = msg;
  $("glogin").hidden = !opts.login; $("glogout").hidden = !opts.logout;
}
$("glogin").onclick = async () => {
  try { await signInWithPopup(auth, provider); }
  catch (e) {
    if (e.code === "auth/popup-blocked" || e.code === "auth/operation-not-supported-in-this-environment") await signInWithRedirect(auth, provider);
    else if (e.code !== "auth/popup-closed-by-user" && e.code !== "auth/cancelled-popup-request") gate("Não foi possível entrar", "Tente novamente. (" + e.code + ")", { login: true });
  }
};
const logout = () => signOut(auth);
$("logout").onclick = logout; $("glogout").onclick = logout;

onAuthStateChanged(auth, async (user) => {
  unsub.forEach((f) => f()); unsub = []; S = { tx: [], bud: {} };
  if (!user) return gate("LPAD", "Entre com sua conta Google para ver seus lançamentos.", { login: true });
  gate("Verificando acesso…", "Um momento.");
  const email = (user.email || "").toLowerCase();
  let acc;
  try { acc = await getDoc(doc(fs, "allowed", email)); }
  catch { acc = null; }
  if (!acc || !acc.exists()) return gate("Acesso não autorizado", "A conta " + email + " ainda não foi liberada. Peça ao administrador para autorizar este e-mail.", { logout: true });
  uid = user.uid; me = { email, role: acc.data().role };
  $("who").textContent = user.displayName || email;
  if (user.photoURL) { $("uphoto").src = user.photoURL; $("uphoto").hidden = false; }
  $("role").hidden = me.role !== "admin";
  startData();
  if (me.role === "admin") startAdmin();
  document.body.classList.add("in");
  showView();
});

/* ---------- Dados do usuário (só ele lê e escreve) ---------- */
function startData() {
  const txCol = collection(fs, "users", uid, "tx");
  unsub.push(onSnapshot(txCol, (snap) => {
    S.tx = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    render(); status("Sincronizado · " + new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }));
  }, () => status("Sem conexão com o banco de dados. Verifique a internet.")));
  unsub.push(onSnapshot(doc(fs, "users", uid), (d) => {
    const data = d.exists() ? d.data() : {};
    S.bud = data.bud || {};
    const c = data.cats;
    const okList = (a) => Array.isArray(a) && a.every((x) => typeof x === "string");
    CATS = {}; for (const t of TIPOS) CATS[t] = c && okList(c[t]) ? [...c[t]] : [...DEFAULT_CATS[t]];
    for (const t of TIPOS) { CATS[t] = CATS[t].filter((x) => x !== FIXA); CATS[t].push(FIXA); }
    aiModel = null; setType(type); render(); if ($("cdlg").open) renderCatList();
  }));
}
const status = (t) => { $("status").textContent = t; };
async function putTx(it) { const { id, ...data } = it; try { await setDoc(doc(fs, "users", uid, "tx", id), data); } catch { status("Não foi possível salvar. Verifique a conexão."); } }
async function delTx(id) { try { await deleteDoc(doc(fs, "users", uid, "tx", id)); } catch { status("Não foi possível excluir. Verifique a conexão."); } }
async function putBud() { try { await setDoc(doc(fs, "users", uid), { bud: S.bud }, { merge: true }); } catch { status("Não foi possível salvar o orçamento."); } }

/* ---------- Administração de usuários ---------- */
let users = [];
function startAdmin() {
  unsub.push(onSnapshot(collection(fs, "allowed"), (snap) => {
    users = snap.docs.map((d) => ({ email: d.id, role: d.data().role })).sort((a, b) => a.email.localeCompare(b.email));
    $("ulist").innerHTML = users.map((u) => `<tr><td>${esc(u.email)}</td><td>${u.role === "admin" ? "Administrador" : "Usuário"}</td><td class="a">${u.email === me.email ? '<span class="lbl">você</span>' : `<button data-rm="${esc(u.email)}">Remover acesso</button>`}</td></tr>`).join("");
  }));
}
$("uf").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = $("uemail").value.trim().toLowerCase(), role = $("urole").value;
  try { await setDoc(doc(fs, "allowed", email), { role }); $("uf").reset(); toast(email + " autorizado", null); }
  catch { toast("Não foi possível autorizar", null); }
});
$("ulist").addEventListener("click", async (e) => {
  const b = e.target.closest("button[data-rm]"); if (!b) return;
  const em = b.dataset.rm;
  if (b.dataset.sure !== "1") { b.dataset.sure = "1"; b.textContent = "Confirmar remoção"; return; }
  try { await deleteDoc(doc(fs, "allowed", em)); toast("Acesso de " + em + " removido", null); }
  catch { toast("Não foi possível remover", null); }
});

/* ---------- Leitura de comprovantes (Gemini via Firebase AI Logic) ---------- */
const MODEL = "gemini-3.5-flash-lite";
let aiModel = null;
async function getModel() {
  if (aiModel) return aiModel;
  const { getAI, getGenerativeModel, GoogleAIBackend, Schema } = await import(FB + "firebase-ai.js");
  const ai = getAI(app, { backend: new GoogleAIBackend() });
  const allCats = [...new Set([...CATS.d, ...CATS.r, ...CATS.i])];
  aiModel = getGenerativeModel(ai, {
    model: MODEL,
    systemInstruction:
      "Você lê comprovantes financeiros brasileiros: cupom fiscal / NFC-e, nota fiscal, recibo, comprovante de Pix, TED, boleto pago, " +
      "fatura e prints de aplicativos de banco. Extraia os dados de UMA transação. " +
      "valor: o TOTAL efetivamente pago ou recebido, em reais, como número (ex.: 1234.56), nunca subtotal, troco ou tributos. " +
      "data: a data da transação no formato AAAA-MM-DD; se o ano não aparecer, use o ano mais provável. " +
      "descricao: nome curto e legível do estabelecimento ou da pessoa recebedora/pagadora (até 60 caracteres), sem CNPJ, CPF ou códigos. " +
      "tipo: 'i' quando for pagamento de imposto, taxa ou tributo (DAS, DARF, GPS/INSS, guia de ISS ou ICMS, IPTU, IPVA, IR); 'd' quando o dono do comprovante pagou outra coisa; 'r' quando recebeu (ex.: Pix recebido). " +
      "categoria: escolha a mais adequada da lista, coerente com o tipo (despesas: " + CATS.d.join(", ") + "; receitas: " + CATS.r.join(", ") + "; impostos: " + CATS.i.join(", ") + "). " +
      "Nunca invente valores: se algo não estiver legível, marque legivel=false e explique em observacao.",
    generationConfig: {
      temperature: 0,
      responseMimeType: "application/json",
      responseSchema: Schema.object({
        properties: {
          legivel: Schema.boolean(),
          tipo: Schema.enumString({ enum: ["d", "r", "i"] }),
          valor: Schema.number(),
          data: Schema.string(),
          descricao: Schema.string(),
          categoria: Schema.enumString({ enum: allCats }),
          observacao: Schema.string(),
        },
        optionalProperties: ["observacao", "valor", "data", "descricao", "categoria", "tipo"],
      }),
    },
  });
  return aiModel;
}

const fileToB64 = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1]); r.onerror = no; r.readAsDataURL(blob); });
async function prepImage(file) {
  // Reduz fotos grandes para enviar rápido e gastar menos.
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.85));
    return { mimeType: "image/jpeg", data: await fileToB64(blob) };
  } catch { return { mimeType: file.type || "image/jpeg", data: await fileToB64(file) }; }
}
function ocrStatus(msg, kind) { const s = $("ocrmsg"); s.textContent = msg; s.dataset.k = kind || ""; s.hidden = !msg; }

$("ocrbtn").onclick = () => $("ocrfile").click();
$("ocrfile").addEventListener("change", async (e) => {
  const file = e.target.files[0]; e.target.value = ""; if (!file) return;
  const isPdf = file.type === "application/pdf";
  if (!isPdf && !file.type.startsWith("image/")) return ocrStatus("Envie uma foto ou um PDF do comprovante.", "err");
  if (file.size > 15 * 1024 * 1024) return ocrStatus("Arquivo muito grande (máx. 15 MB).", "err");
  $("ocrbtn").disabled = true; ocrStatus("Lendo comprovante…", "busy");
  try {
    const part = isPdf ? { mimeType: "application/pdf", data: await fileToB64(file) } : await prepImage(file);
    const model = await getModel();
    const res = await model.generateContent([{ inlineData: part }, "Extraia os dados deste comprovante. Hoje é " + today() + "."]);
    const r = JSON.parse(res.response.text());
    if (!r.legivel || !(r.valor > 0)) { ocrStatus("Não consegui ler o comprovante" + (r.observacao ? ": " + r.observacao : ".") + " Tente uma foto mais nítida e reta.", "err"); return; }
    resetForm();
    const t = TIPOS.includes(r.tipo) ? r.tipo : "d"; setType(t);
    $("fdesc").value = String(r.descricao || "").slice(0, 80);
    $("fval").value = Number(r.valor).toFixed(2).replace(".", ",");
    if (CATS[t].includes(r.categoria)) $("fcat").value = r.categoria;
    if (/^\d{4}-\d{2}-\d{2}$/.test(r.data || "")) $("fdata").value = r.data;
    ocrStatus("Pronto! Confira os campos e toque em Adicionar." + (r.observacao ? " Obs.: " + r.observacao : ""), "ok");
    $("fdesc").focus();
  } catch (err) {
    console.error(err);
    const m = String(err && (err.message || err));
    ocrStatus(/app.?check|appcheck|401|403|PERMISSION|api-not-enabled/i.test(m)
      ? "A leitura de comprovantes ainda não está ativada no Firebase (AI Logic / App Check). Veja o README."
      : "Não foi possível ler agora. Verifique a internet e tente de novo.", "err");
  } finally { $("ocrbtn").disabled = false; }
});

/* ---------- Categorias (cada usuário tem a sua lista) ---------- */
let ctype = "d";
const putCats = () => setDoc(doc(fs, "users", uid), { cats: CATS }, { merge: true });
function renderCatList() {
  $("cdD").setAttribute("aria-pressed", ctype === "d"); $("cdR").setAttribute("aria-pressed", ctype === "r"); $("cdI").setAttribute("aria-pressed", ctype === "i");
  const used = {}; S.tx.forEach((x) => { if (x.t === ctype) used[x.cat] = (used[x.cat] || 0) + 1; });
  $("clist").innerHTML = CATS[ctype].map((c, i) => c === FIXA
    ? `<li><span class="cname">${esc(c)}</span><span class="lbl">${used[c] || 0} lanç. · fixa</span></li>`
    : `<li><input class="cname" data-i="${i}" value="${esc(c)}" maxlength="40" aria-label="Nome da categoria"><span class="lbl">${used[c] || 0} lanç.</span><button type="button" class="cdel" data-i="${i}">Excluir</button></li>`).join("");
}
function catErr(m) { $("cerr").textContent = m; $("cerr").hidden = !m; }
function validName(n, skip) {
  n = n.trim().replace(/\s+/g, " ");
  if (!n) return catErr("Digite um nome."), null;
  if (n.length > 40) return catErr("Use até 40 caracteres."), null;
  if (CATS[ctype].some((c, i) => i !== skip && c.toLowerCase() === n.toLowerCase())) return catErr("Já existe uma categoria com esse nome."), null;
  catErr(""); return n;
}
async function moveTx(from, to) {
  // Atualiza os lançamentos da categoria (em lotes de até 400).
  const list = S.tx.filter((x) => x.t === ctype && x.cat === from);
  for (let k = 0; k < list.length; k += 400) {
    const b = writeBatch(fs);
    list.slice(k, k + 400).forEach((x) => b.update(doc(fs, "users", uid, "tx", x.id), { cat: to }));
    await b.commit();
  }
  return list.length;
}
$("catsbtn").onclick = () => { ctype = type; catErr(""); $("cnew").value = ""; renderCatList(); $("cdlg").showModal(); };
$("cclose").onclick = () => $("cdlg").close();
$("cdD").onclick = () => { ctype = "d"; catErr(""); renderCatList(); };
$("cdR").onclick = () => { ctype = "r"; catErr(""); renderCatList(); };
$("cdI").onclick = () => { ctype = "i"; catErr(""); renderCatList(); };
$("cadd").onclick = async () => {
  const n = validName($("cnew").value, -1); if (!n) return;
  CATS[ctype].splice(CATS[ctype].length - 1, 0, n); // entra antes de "Outros"
  $("cnew").value = ""; renderCatList(); setType(type);
  try { await putCats(); toast("Categoria “" + n + "” criada", null); } catch { catErr("Não foi possível salvar. Verifique a conexão."); }
};
$("cnew").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("cadd").click(); } });
$("clist").addEventListener("change", async (e) => {
  const inp = e.target.closest("input.cname"); if (!inp) return;
  const i = +inp.dataset.i, old = CATS[ctype][i], n = validName(inp.value, i);
  if (!n) { inp.value = old; return; }
  if (n === old) return;
  CATS[ctype][i] = n;
  if (ctype === "d" && S.bud[old] != null) { S.bud[n] = S.bud[old]; delete S.bud[old]; }
  try {
    await setDoc(doc(fs, "users", uid), { cats: CATS, bud: S.bud }, { merge: true });
    const k = await moveTx(old, n);
    toast("Renomeada para “" + n + "”" + (k ? " · " + k + " lançamento(s) atualizado(s)" : ""), null);
  } catch { catErr("Não foi possível renomear. Verifique a conexão."); }
  setType(type); renderCatList();
});
$("clist").addEventListener("click", async (e) => {
  const b = e.target.closest("button.cdel"); if (!b) return;
  const i = +b.dataset.i, c = CATS[ctype][i];
  const n = S.tx.filter((x) => x.t === ctype && x.cat === c).length;
  if (b.dataset.sure !== "1") { b.dataset.sure = "1"; b.textContent = n ? "Confirmar (" + n + " → " + FIXA + ")" : "Confirmar"; return; }
  CATS[ctype].splice(i, 1);
  if (ctype === "d") delete S.bud[c];
  try {
    await setDoc(doc(fs, "users", uid), { cats: CATS, bud: S.bud }, { merge: true });
    const k = await moveTx(c, FIXA);
    toast("“" + c + "” excluída" + (k ? " · " + k + " lançamento(s) foram para " + FIXA : ""), null);
  } catch { catErr("Não foi possível excluir. Verifique a conexão."); }
  setType(type); renderCatList();
});

/* ---------- Abas e relatório ---------- */
let view = "main";
function showView() {
  view = location.hash === "#relatorio" ? "rel" : "main";
  document.querySelectorAll(".v-main").forEach((e) => { if (e.id !== "admin") e.hidden = view !== "main"; });
  $("admin").hidden = view !== "main" || !me || me.role !== "admin";
  document.querySelectorAll("#sTop .hero, #sTop .mnav").forEach((e) => (e.style.display = view === "main" ? "" : "none"));
  $("rel").hidden = view !== "rel";
  document.querySelectorAll("#tabs a").forEach((a) => a.setAttribute("aria-current", a.dataset.v === view ? "page" : "false"));
  if (view === "rel") renderRel(); else drawChart();
}
window.addEventListener("hashchange", () => { showView(); scrollTo(0, 0); });
const ymd = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
function relRange() {
  const t = new Date(), y = t.getFullYear(), mo = t.getMonth(), p = $("rper").value;
  const first = (yy, mm) => ymd(new Date(yy, mm, 1)), last = (yy, mm) => ymd(new Date(yy, mm + 1, 0));
  if (p === "m0") return [first(y, mo), last(y, mo)];
  if (p === "m1") return [first(y, mo - 1), last(y, mo - 1)];
  if (p[0] === "l") return [first(y, mo - (+p.slice(1)) + 1), last(y, mo)];
  if (p === "y0") return [y + "-01-01", y + "-12-31"];
  if (p === "y1") return [(y - 1) + "-01-01", (y - 1) + "-12-31"];
  if (p === "all") { const ds = S.tx.map((x) => x.d).sort(); return [ds[0] || ymd(t), ds[ds.length - 1] || ymd(t)]; }
  let a = $("rfrom").value || first(y, mo), b = $("rto").value || last(y, mo); if (a > b) [a, b] = [b, a]; return [a, b];
}
const fmtD = (s) => s.slice(8) + "/" + s.slice(5, 7) + "/" + s.slice(0, 4);
let relRows = [];
function catBars(list, total) {
  const by = {}; list.forEach((x) => (by[x.cat] = (by[x.cat] || 0) + x.v));
  const ks = Object.keys(by).sort((a, b) => by[b] - by[a]);
  if (!ks.length) return `<div class="empty">Nada no período.</div>`;
  return ks.map((c) => { const p = total ? (by[c] / total) * 100 : 0;
    return `<div class="cat"><div class="row"><span>${esc(c)}</span><b class="num">${brl.format(by[c])}</b></div><div class="bar"><i style="width:${p}%"></i></div><div class="row"><span></span><span class="lbl num">${p.toFixed(1).replace(".", ",")}%</span></div></div>`; }).join("");
}
function renderRel() {
  if (view !== "rel") return;
  $("rcat").innerHTML = '<option value="">Todas</option>' + [...new Set([...CATS.d, ...CATS.r, ...S.tx.map((x) => x.cat)])].map((c) => `<option>${esc(c)}</option>`).join("");
  if (relCat) $("rcat").value = relCat;
  const [a, b] = relRange(), tp = $("rtype").value, ct = $("rcat").value;
  document.querySelectorAll(".rcus").forEach((e) => (e.hidden = $("rper").value !== "c"));
  const inP = S.tx.filter((x) => x.d >= a && x.d <= b);
  relRows = inP.filter((x) => (!tp || x.t === tp) && (!ct || x.cat === ct)).sort((p, q) => q.d.localeCompare(p.d));
  const R = sum(relRows, "r"), D = sum(relRows, "d"), I = sum(relRows, "i"), Sd = R - D - I;
  const months = []; for (let k = a.slice(0, 7); k <= b.slice(0, 7); k = addM(k, 1)) months.push(k);
  $("rlabel").textContent = fmtD(a) + " a " + fmtD(b) + (tp ? " · só " + TIPO_NOME[tp] + "s" : "") + (ct ? " · " + ct : "");
  $("kR").textContent = brl.format(R); $("kD").textContent = brl.format(D); $("kI").textContent = brl.format(I);
  $("kS").textContent = brl.format(Sd); $("kS").className = "num " + (Sd < 0 ? "neg" : "pos");
  $("kM").textContent = brl.format(months.length ? D / months.length : 0); $("kN").textContent = relRows.length;
  $("rcD").innerHTML = catBars(relRows.filter((x) => x.t === "d"), D);
  $("rcR").innerHTML = catBars(relRows.filter((x) => x.t === "r"), R);
  $("rcI").innerHTML = catBars(relRows.filter((x) => x.t === "i"), I);
  let tr = 0, td = 0, ti = 0;
  $("rmon").innerHTML = months.map((k) => { const l = relRows.filter((x) => x.d.slice(0, 7) === k), r = sum(l, "r"), d = sum(l, "d"), i = sum(l, "i"); tr += r; td += d; ti += i;
    return `<tr><td>${esc(mName(k))}</td><td class="v num">${brl.format(r)}</td><td class="v num">${brl.format(d)}</td><td class="v num">${brl.format(i)}</td><td class="v num ${r - d - i < 0 ? "neg" : "pos"}">${brl.format(r - d - i)}</td></tr>`; }).join("")
    + (months.length > 1 ? `<tr class="tot"><td><b>Total</b></td><td class="v num"><b>${brl.format(tr)}</b></td><td class="v num"><b>${brl.format(td)}</b></td><td class="v num"><b>${brl.format(ti)}</b></td><td class="v num ${tr - td - ti < 0 ? "neg" : "pos"}"><b>${brl.format(tr - td - ti)}</b></td></tr>` : "");
  $("rlist").innerHTML = relRows.map((x) => `<tr><td class="num">${fmtD(x.d)}</td><td>${esc(x.desc)}</td><td>${esc(x.cat)}</td><td class="v num ${x.t}">${sign(x.t)}${brl.format(x.v)}</td></tr>`).join("");
  $("rempty").hidden = relRows.length > 0;
}
let relCat = "";
["rper", "rtype", "rfrom", "rto"].forEach((id) => $(id).addEventListener("change", renderRel));
$("rcat").addEventListener("change", () => { relCat = $("rcat").value; renderRel(); });
$("rprint").onclick = () => window.print();
$("rcsv").onclick = async () => {
  const q = (s) => '"' + String(s).replace(/"/g, '""') + '"';
  const txt = "data;tipo;descricao;categoria;valor\n" + [...relRows].reverse().map((x) => [x.d, TIPO_NOME[x.t], q(x.desc), q(x.cat), signed(x).toFixed(2).replace(".", ",")].join(";")).join("\n");
  try { await navigator.clipboard.writeText(txt); toast("CSV do período copiado (" + relRows.length + " lançamentos)", null); } catch { toast("Não foi possível copiar", null); }
};
// Rótulos das colunas nas tabelas empilhadas do celular
new MutationObserver(() => { for (const c of document.querySelectorAll(".stack td:not([data-l])")) { let i = 0, p = c; while ((p = p.previousElementSibling)) i += p.colSpan; c.dataset.l = c.closest("table").rows[0].cells[i]?.textContent || ""; } }).observe(document.body, { childList: true, subtree: true });

/* ---------- Tela ---------- */
const sum = (list, t) => list.filter((x) => x.t === t).reduce((a, x) => a + x.v, 0);
function render() {
  renderRel();
  $("mlabel").textContent = mName(m);
  const mt = S.tx.filter((x) => x.d.slice(0, 7) === m);
  const r = sum(mt, "r"), d = sum(mt, "d"), im = sum(mt, "i"), s = r - d - im;
  $("saldo").textContent = brl.format(s); $("saldo").style.color = s < 0 ? "var(--neg)" : "";
  const pm = S.tx.filter((x) => x.d.slice(0, 7) === addM(m, -1)); const ps = sum(pm, "r") - sum(pm, "d") - sum(pm, "i");
  $("delta").textContent = pm.length ? (s >= ps ? "▲ " : "▼ ") + brl.format(Math.abs(s - ps)) + " em relação a " + mName(addM(m, -1), 1) : "";
  $("rec").textContent = brl.format(r); $("des").textContent = brl.format(d); $("imp").textContent = brl.format(im);
  $("taxa").textContent = r ? Math.round((s / r) * 100) + "%" : "—";
  const upTo = S.tx.filter((x) => x.d.slice(0, 7) <= m); $("acum").textContent = brl.format(sum(upTo, "r") - sum(upTo, "d") - sum(upTo, "i"));
  drawChart();

  const byC = {}; mt.filter((x) => x.t === "d").forEach((x) => (byC[x.cat] = (byC[x.cat] || 0) + x.v));
  const cs = [...CATS.d, ...Object.keys(byC).filter((c) => !CATS.d.includes(c))].filter((c) => byC[c] || S.bud[c]).sort((a, b) => (byC[b] || 0) - (byC[a] || 0));
  $("cats").innerHTML = cs.length ? cs.map((c) => {
    const v = byC[c] || 0, b = S.bud[c], p = b ? Math.min(100, (v / b) * 100) : d ? (v / d) * 100 : 0, over = b && v > b;
    return `<div class="cat"><div class="row"><span>${esc(c)}</span><b class="num">${brl.format(v)}</b></div><div class="bar"><i class="${over ? "over" : ""}" style="width:${p}%"></i></div><div class="row"><button class="orc" data-c="${esc(c)}">${b ? (over ? "Estourou " : "") + "orçamento " + brl.format(b) : "orçamento"}</button><span class="lbl num">${b ? Math.round((v / b) * 100) + "% do limite" : d ? Math.round((v / d) * 100) + "% das despesas" : ""}</span></div></div>`;
  }).join("") : `<div class="empty">Sem despesas neste mês.</div>`;
  const rest = CATS.d.filter((c) => !cs.includes(c));
  if (rest.length) $("cats").insertAdjacentHTML("beforeend", `<div class="lbl" style="margin-top:10px">Definir orçamento: ${rest.map((c) => `<button class="orc" data-c="${esc(c)}">${esc(c)}</button>`).join(" · ")}</div>`);

  const q = $("q").value.trim().toLowerCase(), ft = $("ft").value;
  const rows = mt.filter((x) => (!ft || x.t === ft) && (!q || x.desc.toLowerCase().includes(q) || x.cat.toLowerCase().includes(q))).sort((a, b) => b.d.localeCompare(a.d));
  $("list").innerHTML = rows.map((x) => `<tr><td class="num">${esc(x.d.slice(8))}/${esc(x.d.slice(5, 7))}</td><td>${esc(x.desc)}</td><td>${esc(x.cat)}</td><td class="v num ${x.t}">${sign(x.t)}${brl.format(x.v)}</td><td class="a"><button data-e="${esc(x.id)}">Editar</button> <button data-x="${esc(x.id)}">Excluir</button></td></tr>`).join("");
  $("empty").hidden = rows.length > 0;
  $("empty").textContent = S.tx.length ? "Nenhum lançamento neste mês." : "Nenhum lançamento ainda. Use o formulário acima para registrar o primeiro.";
}

const svg = $("chart");
function drawChart() {
  const W = svg.clientWidth, H = svg.clientHeight; if (!W) return;
  const ms = [...Array(6)].map((_, i) => addM(m, i - 5));
  const data = ms.map((k) => { const l = S.tx.filter((x) => x.d.slice(0, 7) === k); return { k, r: sum(l, "r"), d: sum(l, "d"), i: sum(l, "i") }; });
  const max = Math.max(1, ...data.map((x) => Math.max(x.r, x.d, x.i))) * 1.12;
  const L = W < 520 ? 8 : 56, B = 28, T = 8, gw = (W - L - 4) / 6, bw = Math.min(22, gw * 0.24);
  const y = (v) => T + (H - T - B) * (1 - v / max);
  const step = max > 20000 ? 5000 : max > 8000 ? 2000 : max > 3000 ? 1000 : 500;
  let g = "";
  if (W >= 520) for (let v = 0; v < max; v += step) g += `<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="var(--rule)"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end" font-size="12" fill="var(--mute)">${v >= 1000 ? v / 1000 + " mil" : v}</text>`;
  data.forEach((x, i) => {
    const cx = L + gw * i + gw / 2, cur = x.k === m;
    g += `<rect x="${cx - bw * 1.5 - 3}" y="${y(x.r)}" width="${bw}" height="${Math.max(0, H - B - y(x.r))}" fill="var(--teal)" opacity="${cur ? 1 : 0.55}" rx="2"><title>Receitas ${brl.format(x.r)}</title></rect>`;
    g += `<rect x="${cx - bw / 2}" y="${y(x.d)}" width="${bw}" height="${Math.max(0, H - B - y(x.d))}" fill="var(--ink)" opacity="${cur ? 1 : 0.45}" rx="2"><title>Despesas ${brl.format(x.d)}</title></rect>`;
    g += `<rect x="${cx + bw / 2 + 3}" y="${y(x.i)}" width="${bw}" height="${Math.max(0, H - B - y(x.i))}" fill="var(--tax)" opacity="${cur ? 1 : 0.55}" rx="2"><title>Impostos ${brl.format(x.i)}</title></rect>`;
    g += `<text x="${cx}" y="${H - 8}" text-anchor="middle" font-size="13" fill="${cur ? "var(--ink)" : "var(--mute)"}" font-weight="${cur ? 600 : 400}">${esc(mName(x.k, 1))}</text>`;
  });
  g += `<line x1="${L}" x2="${W}" y1="${H - B}" y2="${H - B}" stroke="var(--mute)"/>`;
  svg.innerHTML = g;
}
const ro = new ResizeObserver(drawChart); ro.observe(svg);

/* ---------- Formulário e ações ---------- */
function setType(t) {
  type = t; $("tD").setAttribute("aria-pressed", t === "d"); $("tR").setAttribute("aria-pressed", t === "r"); $("tI").setAttribute("aria-pressed", t === "i");
  const cur = $("fcat").value; $("fcat").innerHTML = CATS[t].map((c) => `<option>${esc(c)}</option>`).join(""); if (CATS[t].includes(cur)) $("fcat").value = cur;
}
function resetForm() {
  editing = null; $("f").reset(); $("fdata").value = m === today().slice(0, 7) ? today() : m + "-01";
  $("ftitle").textContent = "Novo lançamento"; $("fsub").textContent = "Adicionar"; $("fcancel").hidden = true;
}
$("tD").onclick = () => setType("d"); $("tR").onclick = () => setType("r"); $("tI").onclick = () => setType("i");
$("fcancel").onclick = resetForm;
$("fval").oninput = () => $("fval").setCustomValidity("");
$("f").addEventListener("submit", (e) => {
  e.preventDefault();
  const v = parseV($("fval").value);
  if (isNaN(v)) { $("fval").setCustomValidity("Informe um valor maior que zero"); $("fval").reportValidity(); return; }
  const it = { id: editing || newId(), t: type, desc: $("fdesc").value.trim(), v, cat: $("fcat").value, d: $("fdata").value };
  const was = editing; m = it.d.slice(0, 7); resetForm(); putTx(it);
  toast(was ? "Lançamento atualizado" : "Lançamento adicionado", null);
});

let tt;
function toast(msg, undo) { last = undo; $("tmsg").textContent = msg; $("tundo").hidden = !undo; $("toast").hidden = false; clearTimeout(tt); tt = setTimeout(() => ($("toast").hidden = true), 5000); }
$("tundo").onclick = () => { if (last) { putTx(last); last = null; } $("toast").hidden = true; };

$("list").addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.x) { const x = S.tx.find((t) => t.id === b.dataset.x); if (!x) return; delTx(x.id); toast("“" + x.desc + "” excluído", x); }
  if (b.dataset.e) {
    const x = S.tx.find((t) => t.id === b.dataset.e); if (!x) return;
    editing = x.id; setType(x.t); $("fdesc").value = x.desc; $("fval").value = String(x.v).replace(".", ","); if (!CATS[x.t].includes(x.cat)) $("fcat").insertAdjacentHTML("beforeend", `<option>${esc(x.cat)}</option>`); $("fcat").value = x.cat; $("fdata").value = x.d;
    $("ftitle").textContent = "Editar lançamento"; $("fsub").textContent = "Salvar"; $("fcancel").hidden = false;
    $("f").scrollIntoView({ behavior: "smooth", block: "center" }); $("fdesc").focus({ preventScroll: true });
  }
});

let dc = null;
$("cats").addEventListener("click", (e) => {
  const b = e.target.closest(".orc"); if (!b) return;
  dc = b.dataset.c; $("dcat").textContent = dc; $("dval").value = S.bud[dc] ? String(S.bud[dc]).replace(".", ",") : ""; $("dlg").showModal();
});
$("dcancel").onclick = () => $("dlg").close();
$("dform").addEventListener("submit", () => { const v = parseV($("dval").value); if (isNaN(v)) delete S.bud[dc]; else S.bud[dc] = v; render(); putBud(); });

$("prev").onclick = () => { m = addM(m, -1); resetForm(); render(); };
$("next").onclick = () => { m = addM(m, 1); resetForm(); render(); };
$("q").oninput = render; $("ft").onchange = render;
$("csv").onclick = async () => {
  const rows = S.tx.filter((x) => x.d.slice(0, 7) === m).sort((a, b) => a.d.localeCompare(b.d));
  const q = (s) => '"' + String(s).replace(/"/g, '""') + '"';
  const txt = "data;tipo;descricao;categoria;valor\n" + rows.map((x) => [x.d, TIPO_NOME[x.t], q(x.desc), q(x.cat), signed(x).toFixed(2).replace(".", ",")].join(";")).join("\n");
  try { await navigator.clipboard.writeText(txt); toast("CSV do mês copiado", null); } catch { toast("Não foi possível copiar", null); }
};

setType("d"); resetForm(); render();

if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
