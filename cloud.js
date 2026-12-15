// M3D Calc — login com Google e sincronização no Firebase (Firestore).
// Sem login, tudo continua salvo só no aparelho. Com login, produtos e
// configurações da oficina aparecem em qualquer aparelho.
// Estrutura: users/{uid} { settings, settingsAt }  ·  users/{uid}/products/{id} { name, job, savedAt }
const V = '11.10.0';
const config = {
  apiKey: 'AIzaSyCztLUDDCTR2kMIpqjK5BHToP-74wnoij8', // chave pública do app web (segura por design; o acesso é protegido pelas regras)
  authDomain: 'm3d-calc.firebaseapp.com',
  projectId: 'm3d-calc',
  storageBucket: 'm3d-calc.firebasestorage.app',
  messagingSenderId: '132797804115',
  appId: '1:132797804115:web:fa44eaa375387d0110e0a6',
};

const ui = document.getElementById('acct');
const A = window.M3DApp;

async function start() {
  if (!ui || !A) return;
  let fb;
  try {
    const [app, auth, fs] = await Promise.all([
      import(`https://www.gstatic.com/firebasejs/${V}/firebase-app.js`),
      import(`https://www.gstatic.com/firebasejs/${V}/firebase-auth.js`),
      import(`https://www.gstatic.com/firebasejs/${V}/firebase-firestore.js`),
    ]);
    fb = { ...app, ...auth, ...fs };
  } catch (e) {
    return; // sem acesso ao Firebase (ex.: visualização dentro do Claude): segue só local
  }
  const app = fb.initializeApp(config);
  const auth = fb.getAuth(app);
  const db = fb.getFirestore(app);
  auth.languageCode = 'pt-BR';

  let uid = null, unsub = [], synced = new Map(), timer = null, busy = false;
  const status = (t) => { const s = document.getElementById('syncmsg'); if (s) s.textContent = t; };

  function render(user) {
    ui.hidden = false;
    if (user) {
      const first = (user.displayName || user.email || 'Conta').split(' ')[0];
      ui.innerHTML = '';
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'acct on'; b.textContent = first + ' · Sair';
      b.setAttribute('aria-label', 'Sair da conta ' + (user.email || ''));
      b.onclick = () => fb.signOut(auth);
      ui.append(b);
    } else {
      ui.innerHTML = '<button type="button" class="acct">Entrar com Google</button>';
      ui.firstChild.onclick = async () => {
        const p = new fb.GoogleAuthProvider();
        try { await fb.signInWithPopup(auth, p); }
        catch (e) {
          if (e && (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment')) fb.signInWithRedirect(auth, p);
          else if (e && e.code !== 'auth/popup-closed-by-user' && e.code !== 'auth/cancelled-popup-request') A.toast('Não foi possível entrar. Tente de novo.');
        }
      };
    }
  }

  const userDoc = () => fb.doc(db, 'users', uid);
  const prodCol = () => fb.collection(db, 'users', uid, 'products');
  const key = (p) => JSON.stringify([p.name, p.job, p.savedAt]);

  // Primeiro login: junta o que está no aparelho com o que está na nuvem.
  async function firstSync() {
    busy = true; status('Sincronizando…');
    const S = A.state();
    const [u, ps] = await Promise.all([fb.getDoc(userDoc()), fb.getDocs(prodCol())]);
    const cloud = u.exists() ? u.data() : null;
    if (cloud && cloud.settings && (cloud.settingsAt || 0) >= (S.settingsAt || 0)) {
      A.apply({ settings: cloud.settings, settingsAt: cloud.settingsAt });
    } else {
      await fb.setDoc(userDoc(), { settings: S.settings, settingsAt: S.settingsAt || Date.now() }, { merge: true });
    }
    const byId = new Map(S.products.map((p) => [p.id, p]));
    const batch = fb.writeBatch(db);
    let writes = 0;
    ps.forEach((d) => {
      const c = { id: d.id, ...d.data() };
      const l = byId.get(d.id);
      if (!l || (c.savedAt || 0) >= (l.savedAt || 0)) byId.set(d.id, c);
      synced.set(d.id, key(c));
    });
    byId.forEach((p) => {
      if (synced.get(p.id) !== key(p)) { batch.set(fb.doc(prodCol(), p.id), { name: p.name, job: p.job, savedAt: p.savedAt || Date.now() }); synced.set(p.id, key(p)); writes++; }
    });
    if (writes) await batch.commit();
    A.apply({ products: [...byId.values()].sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0)) });
    busy = false; status('Sincronizado com a sua conta');
    listen();
  }

  // Mudanças feitas em outro aparelho chegam aqui em tempo real.
  function listen() {
    unsub.push(fb.onSnapshot(userDoc(), (d) => {
      if (d.metadata.hasPendingWrites || !d.exists()) return;
      const c = d.data();
      if (c.settings && (c.settingsAt || 0) > (A.state().settingsAt || 0)) A.apply({ settings: c.settings, settingsAt: c.settingsAt });
    }));
    unsub.push(fb.onSnapshot(prodCol(), (qs) => {
      if (qs.metadata.hasPendingWrites || busy) return;
      const list = qs.docs.map((d) => ({ id: d.id, ...d.data() }));
      synced = new Map(list.map((p) => [p.id, key(p)]));
      A.apply({ products: list.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0)) });
    }));
  }

  // Envia alterações locais (com uma pequena espera para juntar várias edições).
  async function push() {
    if (!uid || busy) return;
    const S = A.state();
    try {
      status('Salvando…');
      const batch = fb.writeBatch(db);
      batch.set(userDoc(), { settings: S.settings, settingsAt: S.settingsAt || Date.now() }, { merge: true });
      const ids = new Set();
      S.products.forEach((p) => {
        ids.add(p.id);
        if (synced.get(p.id) !== key(p)) { batch.set(fb.doc(prodCol(), p.id), { name: p.name, job: p.job, savedAt: p.savedAt || Date.now() }); synced.set(p.id, key(p)); }
      });
      [...synced.keys()].forEach((id) => { if (!ids.has(id)) { batch.delete(fb.doc(prodCol(), id)); synced.delete(id); } });
      await batch.commit();
      status('Sincronizado com a sua conta');
    } catch (e) {
      status('Sem conexão: as mudanças ficam no aparelho e sobem quando voltar.');
    }
  }
  A.onChange(() => { if (!uid) return; clearTimeout(timer); timer = setTimeout(push, 1200); });

  fb.onAuthStateChanged(auth, (user) => {
    unsub.forEach((f) => f()); unsub = []; synced = new Map();
    uid = user ? user.uid : null;
    render(user);
    if (user) firstSync().catch(() => { busy = false; status('Não foi possível sincronizar agora.'); });
    else status('Entre com Google para ver seus produtos em qualquer aparelho.');
  });
}
start();
