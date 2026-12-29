// Regras de login e sincronização (cloud.js) com um Firebase de mentira.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '..', 'cloud.js'), 'utf8')
  .replace(/import\(`[^`]*`\)/g, 'loadFb()').replace(/start\(\);\s*$/, 'return start();');
const copy = (v) => JSON.parse(JSON.stringify(v));
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const prod = (id, savedAt = 1) => ({ id, name: id, job: {}, savedAt });

// Um "aparelho" que abre a página; cloud e disk sobrevivem entre aberturas.
async function open({ cloud, disk, local, user = null, failRead = false, failWrite = false }) {
  const net = { failRead, failWrite };
  const S = copy(local); const subs = []; let authCb; let confirms = 0;
  const el = () => ({ setAttribute() {}, append(c) { this.child = c; }, set innerHTML(v) { this.firstChild = {}; }, textContent: '' });
  const ui = el(), msg = el();
  const window = { Calc3DPresets: { defaults: () => ({ v: 'padrão' }) }, M3DApp: { state: () => S, toast() {}, onChange: (f) => subs.push(f), apply(d) { if (d.settings) { S.settings = copy(d.settings); S.settingsAt = d.settingsAt; } if (d.products) S.products = copy(d.products); } } };
  const fb = {
    initializeApp() {}, getFirestore() {}, getAuth: () => ({}), GoogleAuthProvider: class { setCustomParameters() {} },
    signOut: () => authCb(null), onAuthStateChanged: (_, f) => { authCb = f; f(user && { uid: user, displayName: user }); },
    doc: (a, ...p) => (a && a.col ? { col: a.col, id: p[0] } : { user: p[1] }), collection: (_, __, u) => ({ col: u }),
    getDoc: async (r) => { if (net.failRead) throw { code: 'unavailable' }; const d = cloud[r.user] && cloud[r.user].doc; return { exists: () => !!d, data: () => copy(d) }; },
    getDocs: async (r) => { if (net.failRead) throw { code: 'unavailable' }; return Object.entries((cloud[r.col] || {}).products || {}).map(([id, d]) => ({ id, data: () => copy(d) })); },
    onSnapshot: () => () => {},
    writeBatch: () => { const ops = []; return {
      set: (r, d) => { d = copy(d); ops.push(() => { const c = (cloud[r.user || r.col] ||= { products: {} }); if (r.user) c.doc = d; else c.products[r.id] = d; }); },
      delete: (r) => ops.push(() => delete cloud[r.col].products[r.id]),
      commit: async () => { if (net.failWrite) throw { code: 'unavailable' }; ops.forEach((f) => f()); } }; },
  };
  const localStorage = { getItem: (k) => disk[k] ?? null, setItem: (k, v) => { disk[k] = v; }, removeItem: (k) => { delete disk[k]; } };
  const document = { getElementById: (id) => (id === 'acct' ? ui : msg), createElement: el };
  const fastTimeout = (f, ms) => setTimeout(f, ms === 1200 ? 1 : ms);
  const run = new Function('window', 'document', 'localStorage', 'navigator', 'confirm', 'setTimeout', 'loadFb', src);
  await run(window, document, localStorage, { userAgent: '' }, () => { confirms++; return true; }, fastTimeout, async () => fb);
  await tick();
  return {
    S, net, msg, confirms: () => confirms,
    edit: async (f) => { f(S); S.settingsAt = Date.now(); subs.forEach((g) => g()); await tick(15); },
    login: async (u) => { authCb({ uid: u, displayName: u }); await tick(); },
    logout: async () => { await ui.child.onclick(); await tick(); },
  };
}
const conta = () => ({ ana: { doc: { settings: { v: 'conta' }, settingsAt: 100 }, products: { a: { name: 'a', job: {}, savedAt: 1 }, b: { name: 'b', job: {}, savedAt: 1 } } } });
const ids = (l) => l.map((p) => p.id).sort();

test('entrar traz os dados da conta e descarta o que foi feito sem login', async () => {
  const cloud = conta(), before = copy(cloud);
  const d = await open({ cloud, disk: {}, local: { settings: { v: 'x' }, settingsAt: 1, products: [] } });
  await d.edit((S) => { S.settings.v = 'teste deslogado'; S.products = [prod('teste', 9e15)]; });
  await d.login('ana');
  assert.equal(d.S.settings.v, 'conta');
  assert.deepEqual(ids(d.S.products), ['a', 'b']);
  await tick(20);
  assert.deepEqual(cloud, before);
});

test('sair, apagar tudo e entrar de novo devolve o que estava salvo', async () => {
  const cloud = conta();
  const d = await open({ cloud, disk: {}, user: 'ana', local: { settings: {}, settingsAt: 0, products: [] } });
  await d.edit((S) => { S.settings.v = 'salvo logado'; });
  const saved = copy(cloud);
  await d.logout();
  await d.edit((S) => { S.settings.v = 'lixo'; S.products = []; });
  assert.deepEqual(cloud, saved);
  await d.login('ana');
  assert.equal(d.S.settings.v, 'salvo logado');
  assert.deepEqual(ids(d.S.products), ['a', 'b']);
  assert.deepEqual(cloud, saved);
});

test('com login, editar e apagar continuam subindo', async () => {
  const cloud = conta();
  const d = await open({ cloud, disk: {}, user: 'ana', local: { settings: {}, settingsAt: 0, products: [] } });
  await d.edit((S) => { S.settings.v = 'novo'; S.products = S.products.filter((p) => p.id !== 'a').concat(prod('c')); });
  assert.equal(cloud.ana.doc.settings.v, 'novo');
  assert.deepEqual(Object.keys(cloud.ana.products).sort(), ['b', 'c']);
});

test('mudança feita com login mas sem internet sobe ao reabrir a página', async () => {
  const cloud = conta(), disk = {};
  const d = await open({ cloud, disk, user: 'ana', local: { settings: {}, settingsAt: 0, products: [] } });
  d.net.failWrite = true;
  await d.edit((S) => { S.settings.v = 'offline'; S.products.push(prod('c')); });
  assert.equal(cloud.ana.doc.settings.v, 'conta');
  const e = await open({ cloud, disk, user: 'ana', local: d.S });
  assert.equal(e.S.settings.v, 'offline');
  assert.equal(cloud.ana.doc.settings.v, 'offline');
  assert.deepEqual(Object.keys(cloud.ana.products).sort(), ['a', 'b', 'c']);
});

test('sair com mudança que não subiu pede confirmação', async () => {
  const d = await open({ cloud: conta(), disk: {}, user: 'ana', local: { settings: {}, settingsAt: 0, products: [] } });
  d.net.failWrite = true;
  await d.edit((S) => { S.settings.v = 'offline'; });
  await d.logout();
  assert.equal(d.confirms(), 1);
});

test('se a conta não carregar, nada do aparelho sobe por cima dela', async () => {
  const cloud = conta(), before = copy(cloud);
  const d = await open({ cloud, disk: {}, failRead: true, local: { settings: { v: 'teste' }, settingsAt: 9e15, products: [] } });
  await d.login('ana');
  d.net.failRead = false;
  await d.edit((S) => { S.settings.v = 'outro'; });
  assert.deepEqual(cloud, before);
});

test('conta nova começa zerada: nada feito sem login sobe', async () => {
  const cloud = {};
  const d = await open({ cloud, disk: {}, local: { settings: { v: 'meu' }, settingsAt: 5, products: [prod('p')] } });
  await d.login('bia');
  assert.equal(cloud.bia.doc.settings.v, 'padrão');
  assert.deepEqual(Object.keys(cloud.bia.products || {}), []);
  assert.deepEqual(d.S.products, []);
});
