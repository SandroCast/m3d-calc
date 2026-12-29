{
  const C = window.Calc3D, P = window.Calc3DPresets;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const brl = C.brl;
  const pc = (v) => (v * 100).toFixed(0).replace('.', ',') + '%';
  const uid = () => Math.random().toString(36).slice(2, 9);

  /* ---------- Armazenamento (troque por AsyncStorage no app) ---------- */
  const KEY = 'calc3d.v1';
  const Store = {
    load() { try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch (e) { return null; } },
    save(d) { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (e) { /* sem armazenamento */ } },
  };

  const saved = Store.load();
  const S = {
    settings: saved && saved.settings ? migrate(saved.settings) : P.defaults(),
    job: null,
    products: saved && Array.isArray(saved.products) ? saved.products : [],
    settingsAt: (saved && saved.settingsAt) || 0,
  };
  let selected = 'varejo';
  // Toda vez que a página abre, os dados da peça vêm vazios. Impressora, filamento,
  // preparo, pós-processo, embalagem e taxa de falha continuam como da última vez.
  S.job = (() => {
    const j = P.blankJob(S.settings), last = saved && saved.job;
    if (!last) return j;
    ['printerId', 'prepMin', 'postMin', 'packagingPerUnit', 'failurePct'].forEach((k) => { if (last[k] != null) j[k] = last[k]; });
    if (last.materials && last.materials[0]) j.materials[0].materialId = last.materials[0].materialId;
    return j;
  })();
  let undoFn = null;

  function migrate(s) {
    const d = P.defaults();
    const out = Object.assign({}, d, s);
    out.channels = Object.assign({}, d.channels, s.channels || {});
    ['printers', 'materials', 'fixedCosts', 'marketplaces'].forEach((k) => { if (!Array.isArray(out[k])) out[k] = d[k]; });
    // v2: adiciona Creality Hi e Snapmaker U1 no topo, sem apagar o que a pessoa já tem
    if ((s.version || 1) < 2) {
      const add = d.printers.filter((p) => P.NEW_PRINTERS.includes(p.id) && !out.printers.some((x) => x.id === p.id));
      out.printers = add.concat(out.printers);
      const last = ['a1', 'a1mini', 'kobra3'];
      out.printers = out.printers.filter((p) => !last.includes(p.id)).concat(last.map((id) => out.printers.find((p) => p.id === id)).filter(Boolean));
    }
    // v3: troca vida útil por retorno do investimento (meses para pagar × horas por mês)
    if ((s.version || 1) < 3) {
      out.printers = out.printers.map((p) => {
        const q = Object.assign({}, p);
        if (q.paybackMonths == null) { q.paybackMonths = 24; q.hoursMonth = 200; }
        if (q.id === 'u1' && Number(q.price) === 14600) q.price = 10000;
        delete q.residual; delete q.lifeHours;
        return q;
      });
    }
    out.version = P.SETTINGS_VERSION;
    return out;
  }
  // Salva no aparelho e avisa a sincronização (cloud.js) quando produtos ou configurações mudam.
  const listeners = [];
  let lastSettings = JSON.stringify(S.settings), lastProducts = JSON.stringify(S.products);
  const persist = () => {
    const ss = JSON.stringify(S.settings), ps = JSON.stringify(S.products);
    const changed = ss !== lastSettings || ps !== lastProducts;
    if (ss !== lastSettings) S.settingsAt = Date.now();
    lastSettings = ss; lastProducts = ps;
    Store.save(S);
    if (changed) listeners.forEach((f) => f());
  };

  /* ---------- Cálculo ---------- */
  function engineSettings(job) {
    const s = S.settings;
    const grams = (job.materials || []).reduce((a, m) => a + C.num(m.grams), 0) + (job.fromGcode ? 0 : C.num(job.purgeGrams));
    const unitGrams = grams / Math.max(1, C.num(job.units, 1));
    const pkg = C.num(job.packageGrams) || Math.round(unitGrams + 40);
    const mps = s.marketplaces.map((mp) => mp.kind === 'ml' ? Object.assign({}, mp, { model: P.mlModel(mp, pkg) }) : mp);
    return { s: Object.assign({}, s, { marketplaces: mps }), pkg };
  }
  function compute(job) {
    const { s, pkg } = engineSettings(job);
    const r = C.calculate(job, s);
    r.pkg = pkg; r.models = s.marketplaces;
    return r;
  }

  /* ---------- Ícones ---------- */
  const ICON = {
    varejo: '<svg viewBox="0 0 24 24"><path d="M12 3v18M16.5 7.5C16 6 14.3 5 12 5 9.5 5 8 6.3 8 8c0 4 9 2.5 9 7 0 1.8-1.8 3-5 3-2.5 0-4.3-1-5-2.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
    atacado: '<svg viewBox="0 0 24 24"><path d="M3 13h8v8H3zM13 13h8v8h-8zM8 3h8v8H8z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
    lojista: '<svg viewBox="0 0 24 24"><path d="M4 9h16l-1.5-5h-13zM5 9v11h14V9M9 20v-6h6v6M4 9c0 1.7 1.3 3 3 3s3-1.3 3-3c0 1.7 1.3 3 2 3s3-1.3 3-3c0 1.7 1.3 3 3 3s3-1.3 3-3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
    shopee: '<svg viewBox="0 0 24 24"><path d="M3 5h2.5l2.2 10.5h10.6L20.5 8H7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="9" cy="19.5" r="1.6" fill="currentColor"/><circle cx="17" cy="19.5" r="1.6" fill="currentColor"/></svg>',
    ml: '<svg viewBox="0 0 24 24"><path d="M12 3 20 7.5v9L12 21l-8-4.5v-9zM4 7.5 12 12l8-4.5M12 12v9" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
  };
  const chStyle = (id) => {
    const mp = S.settings.marketplaces.find((m) => m.id === id);
    if (id === 'varejo') return ['#3b82f6', '#fff', ICON.varejo];
    if (id === 'atacado') return ['#0891b2', '#fff', ICON.atacado];
    if (id === 'lojista') return ['#7c3aed', '#fff', ICON.lojista];
    if (mp && mp.kind === 'ml') return [mp.color || '#ffe600', '#101418', ICON.ml];
    return [(mp && mp.color) || '#ee4d2d', '#fff', ICON.shopee];
  };

  /* ---------- Formulário da peça ---------- */
  const FIELDS = ['name', 'hours', 'minutes', 'units', 'printerId', 'purgeGrams', 'prepMin', 'postMin', 'finishPerUnit', 'packagingPerUnit', 'extrasPerUnit', 'failurePct', 'packageGrams'];
  const idOf = (k) => k === 'printerId' ? 'j-printer' : 'j-' + k;

  function fillPrinters() {
    $('#j-printer').innerHTML = S.settings.printers.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
  }
  function renderMats() {
    const opts = (sel) => S.settings.materials.map((m) => `<option value="${esc(m.id)}"${m.id === sel ? ' selected' : ''}>${esc(m.name)} — ${brl(m.pricePerKg)}/kg</option>`).join('');
    const many = S.job.materials.length > 1;
    $('#mats').innerHTML = S.job.materials.map((m, i) => `
      <div class="mat" data-i="${i}">
        <label><span>${m.color ? `<i class="dot" style="background:${esc(m.color)}"></i>` : ''}${many ? (m.slot ? 'Cabeçote ' + m.slot : 'Material ' + (i + 1)) : 'Filamento'}</span><select id="m-mat-${i}" data-f="materialId">${opts(m.materialId)}</select></label>
        <label>Gramas<input id="m-g-${i}" data-f="grams" type="number" inputmode="decimal" min="0" step="0.1" value="${esc(m.grams)}"></label>
        ${many ? `<button type="button" class="icon" data-rm="${i}" aria-label="Remover material ${i + 1}">✕</button>` : '<span></span>'}
      </div>`).join('');
  }
  function fillJob() {
    fillPrinters();
    FIELDS.forEach((k) => { const el = $('#' + idOf(k)); if (el) el.value = S.job[k] ?? ''; });
    $('#j-materialOnly').checked = !!S.job.materialOnly;

    // G-code importado: a purga/torre já vem somada nas gramas de cada filamento.
    $('#j-purgeGrams').disabled = !!S.job.fromGcode; $('#purgehint').hidden = !S.job.fromGcode;
    if (S.job.fromGcode) $('#j-purgeGrams').placeholder = 'incluída'; else $('#j-purgeGrams').placeholder = '';
    if (!S.settings.printers.some((p) => p.id === S.job.printerId)) S.job.printerId = S.settings.printers[0]?.id || '';
    $('#j-printer').value = S.job.printerId;
    renderMats();
  }

  $('#job').addEventListener('input', (e) => {
    const t = e.target, row = t.closest('.mat');
    if (row) S.job.materials[+row.dataset.i][t.dataset.f] = t.value;
    else if (t.id === 'j-materialOnly') S.job.materialOnly = t.checked;
    else if (t.id === 'j-chargeMachine') { const pr = curPrinter(); if (pr) { if (t.checked) delete pr.paid; else pr.paid = true; } } // fica salvo na impressora (e na conta)
    else { const k = FIELDS.find((f) => idOf(f) === t.id); if (k) S.job[k] = t.value; }
    update();
  });
  $('#job').addEventListener('submit', (e) => e.preventDefault());
  $('#mats').addEventListener('click', (e) => {
    const b = e.target.closest('[data-rm]'); if (!b) return;
    S.job.materials.splice(+b.dataset.rm, 1); renderMats(); update();
  });
  $('#addmat').addEventListener('click', () => {
    S.job.materials.push({ materialId: S.settings.materials[0]?.id || '', grams: '' });
    renderMats(); update(); $('#m-g-' + (S.job.materials.length - 1)).focus();
  });

  /* ---------- Resultado ---------- */
  const PARTS = [['material', 'Material'], ['labor', 'Mão de obra'], ['depreciation', 'Pagamento da máquina'], ['overhead', 'Custos fixos'], ['failure', 'Falhas'], ['maintenance', 'Manutenção'], ['energy', 'Energia'], ['finishing', 'Acabamento'], ['packaging', 'Embalagem'], ['extras', 'Peças extras']];

  const curPrinter = () => S.settings.printers.find((p) => p.id === S.job.printerId) || S.settings.printers[0];
  function update() {
    persist();
    const r = compute(S.job);
    const p = r.production;
    // Sem tempo e sem gramas ainda não há peça: mostra zero em vez da mão de obra padrão (R$ 4,17).
    const empty = !(p.hours > 0 || p.grams > 0);
    $('#o-cost').textContent = brl(empty ? 0 : r.cost);
    const mo = !!S.job.materialOnly;
    // No preço de custo a máquina já fica de fora: a opção da máquina não faz efeito.
    // A opção "Cobrar a máquina" vale para a impressora escolhida: cada uma guarda se já está paga.
    const pr = curPrinter();
    $('#j-chargeMachine').checked = !(pr && pr.paid);
    $('#f-machine b').textContent = pr ? `Cobrar a máquina (${pr.name})` : 'Cobrar a máquina';
    $('#j-chargeMachine').disabled = mo; $('#f-machine').classList.toggle('off', mo);
    $('#o-label').textContent = mo ? 'Cobrar por peça (material + energia)' : 'Custo por peça';
    $('.key').classList.toggle('mo', mo);
    ['#o-cards', '#o-detail'].forEach((q) => { $(q).hidden = mo || empty; });
    $('#o-barsh').hidden = empty;
    $('#o-mohint').hidden = !mo;
    $('#s-varl').textContent = mo ? 'Cobrar' : 'Varejo';
    const h = Math.floor(p.hours), m = Math.round((p.hours - h) * 60);
    $('#o-meta').textContent = !(p.hours > 0 || p.grams > 0) ? 'Preencha o tempo e as gramas, ou importe o G-code.' : `${h} h ${m} min · ${p.grams.toFixed(0)} g · ${p.kwh.toFixed(2).replace('.', ',')} kWh` + (p.units > 1 ? ` · ${p.units} peças por impressão` : '');

    if (!r.channels.some((c) => c.id === selected)) selected = 'varejo';
    $('#o-cards').innerHTML = r.channels.map((c) => {
      const [bg, fg, ic] = chStyle(c.id);
      const sub = c.id === 'lojista' ? `lucro de <span class="${c.profit >= 0 ? 'p' : 'n'}">${brl(c.profit)}</span>`
        : ['varejo', 'atacado'].includes(c.id) ? `lucro de <span class="${c.profit >= 0 ? 'p' : 'n'}">${brl(c.profit)}</span>`
        : esc(c.note);
      return `<button type="button" class="cd" data-ch="${esc(c.id)}" aria-pressed="${c.id === selected}">
        <i style="background:${esc(bg)};color:${esc(fg)}">${ic}</i>
        <b>${esc(c.name)}</b><strong>${brl(c.price)}</strong><small>${sub}</small></button>`;
    }).join('');
    renderDetail(r);

    const parts = PARTS.map(([k, l]) => [l, p.perUnit[k] || 0]).filter((x) => x[1] > 0.004).sort((a, b) => b[1] - a[1]);
    const max = Math.max(...parts.map((x) => x[1]), 0.01);
    $('#o-bars').innerHTML = empty ? '' : parts.map(([l, v]) => `<div class="br"><span>${l}</span><div class="t"><span style="width:${(v / max * 100).toFixed(1)}%"></span></div><b>${brl(v)}</b></div>`).join('');

    $('#s-cost').textContent = brl(empty ? 0 : r.cost);
    $('#s-var').textContent = brl(empty ? 0 : S.job.materialOnly ? r.cost : r.channels[0].price);
    return r;
  }

  function renderDetail(r) {
    const c = r.channels.find((x) => x.id === selected);
    const f = c.fees;
    const mp = r.models.find((m) => m.id === c.id);
    const rows = [['Preço de venda', brl(c.price)]];
    if (f.commission) rows.push([`Comissão (${pc(f.commission / c.price)})`, '− ' + brl(f.commission)]);
    if (f.fixed) rows.push([mp && mp.kind === 'ml' ? (mp.logistics === 'flex' ? 'Custo fixo (Flex)' : `Custo de envio (${r.pkg} g)`) : 'Taxa fixa por item', '− ' + brl(f.fixed)]);
    if (f.extra) rows.push([c.id === 'varejo' ? 'Taxa do cartão / Pix' : 'Campanhas e extras', '− ' + brl(f.extra)]);
    if (f.shipping) rows.push(['Frete', '− ' + brl(f.shipping)]);
    if (f.tax) rows.push(['Imposto sobre a venda', '− ' + brl(f.tax)]);
    rows.push(['Você recebe', brl(c.net)]);
    rows.push(['Custo da peça', '− ' + brl(r.cost)]);
    let html = `<h3>${esc(c.name)}: como chegamos em ${brl(c.price)}</h3><dl>` +
      rows.map(([a, b], i) => `<dt${i === rows.length - 2 ? ' class="tot"' : ''}>${a}</dt><dd${i === rows.length - 2 ? ' class="tot"' : ''}>${b}</dd>`).join('') +
      `<dt class="tot">Lucro</dt><dd class="tot" style="color:var(${c.profit >= 0 ? '--ok' : '--bad'})">${brl(c.profit)} · ${pc(c.margin)} do preço</dd></dl>`;
    if (c.id === 'lojista') html += `<p>Preço de revenda sugerido para o lojista: <b>${brl(c.resale)}</b> (markup ${String(S.settings.channels.lojista.resaleMarkup).replace('.', ',')}×).</p>`;
    if (c.id === 'atacado') html += `<p>Lote mínimo de ${esc(S.settings.channels.atacado.minQty)} unidades: ${brl(c.price * C.num(S.settings.channels.atacado.minQty, 10))} no total.</p>`;
    if (mp && mp.info) html += `<p>${esc(mp.info)}</p>`;
    if (mp && mp.model && mp.model.overWeight) html += '<p class="warn">O pacote passa de 2 kg: usamos a linha de 2 kg da tabela de envio. Confira o valor no simulador do Mercado Livre.</p>';
    if (c.profit < -0.005) html += '<p class="warn">Prejuízo neste canal. Aumente a margem ou reveja os custos.</p>';
    $('#o-detail').innerHTML = html;
  }

  $('#o-cards').addEventListener('click', (e) => {
    const b = e.target.closest('[data-ch]'); if (!b) return;
    selected = b.dataset.ch; update();
    $(`[data-ch="${CSS.escape(selected)}"]`)?.focus();
  });

  /* ---------- Ações ---------- */
  function toast(msg, undo) {
    const t = $('#toast');
    t.querySelector('span').textContent = msg;
    undoFn = undo || null;
    $('#undo').hidden = !undo;
    t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), msg.length > 70 ? 9000 : 5000);
  }
  $('#undo').addEventListener('click', () => { if (undoFn) undoFn(); undoFn = null; $('#toast').hidden = true; });

  $('#save').addEventListener('click', () => {
    const name = (S.job.name || '').trim() || 'Peça sem nome';
    const ex = S.products.find((p) => p.name.toLowerCase() === name.toLowerCase());
    const job = JSON.parse(JSON.stringify(S.job)); job.name = name;
    const where = window.M3DApp.signedIn ? '' : ' só neste aparelho. Para guardar na sua conta, entre com Google antes de salvar.';
    if (ex) { const prev = ex.job; ex.job = job; ex.savedAt = Date.now(); persist(); toast('Produto atualizado' + where, () => { ex.job = prev; persist(); renderProducts(); }); }
    else { const p = { id: uid(), name, job, savedAt: Date.now() }; S.products.unshift(p); persist(); toast('Produto salvo' + where, () => { S.products = S.products.filter((x) => x !== p); persist(); renderProducts(); }); }
    renderProducts();
  });
  $('#newjob').addEventListener('click', () => {
    const prev = S.job; S.job = P.blankJob(S.settings); fillJob(); update();
    toast('Formulário limpo', () => { S.job = prev; fillJob(); update(); });
    $('#j-name').focus();
  });
  $('#copy').addEventListener('click', async () => {
    const r = compute(S.job);
    const txt = [`${S.job.name || 'Peça'} — custo ${brl(r.cost)}`, ...r.channels.map((c) => `${c.name}: ${brl(c.price)} (lucro ${brl(c.profit)})`)].join('\n');
    try { await navigator.clipboard.writeText(txt); toast('Resumo copiado'); } catch (e) { toast('Não foi possível copiar neste navegador'); }
  });

  /* ---------- Importar G-code ---------- */
  async function readGcode(file) {
    const MB = 1024 * 1024;
    if (file.size <= 6 * MB) return file.text();
    const head = await file.slice(0, 2 * MB).text();
    const tail = await file.slice(file.size - 2 * MB).text();
    return head + '\n' + tail;
  }
  async function importFile(file) {
    if (!file) return;
    const msg = $('#gmsg');
    if (/\.3mf$/i.test(file.name)) { msg.textContent = 'Arquivo .3mf: exporte o G-code fatiado (Arquivo › Exportar G-code) e importe-o aqui.'; return; }
    msg.textContent = 'Lendo ' + file.name + '…';
    try {
      const g = C.parseGcode(await readGcode(file));
      if (g.seconds == null && g.grams == null) { msg.textContent = 'Não achei tempo nem gramas neste arquivo. Preencha à mão.'; return; }
      if (g.seconds != null) { S.job.hours = Math.floor(g.seconds / 3600); S.job.minutes = Math.round((g.seconds % 3600) / 60); }
      const matFor = (type, fallback) => { const t = (type || '').toUpperCase(); const m = t && S.settings.materials.find((x) => x.name.toUpperCase().startsWith(t)); return m ? m.id : fallback; };
      const base = S.job.materials[0]?.materialId || S.settings.materials[0]?.id || '';
      if (g.filaments && g.filaments.length > 1) {
        S.job.materials = g.filaments.map((f) => ({ materialId: matFor(f.type, base), grams: +f.grams.toFixed(1), color: f.color || '', slot: f.slot }));
      } else {
        if (g.grams != null) S.job.materials = [{ materialId: matFor(g.filamentType, base), grams: +g.grams.toFixed(1) }];
      }
      if (g.grams != null || (g.filaments && g.filaments.length)) { S.job.fromGcode = true; S.job.purgeGrams = ''; }
      if (g.objects) S.job.units = g.objects; // achou os objetos da mesa: preenche "Peças por impressão"; se não achar, fica como está
      // Nome: vem do arquivo quando o campo está vazio ou ainda tem o nome do G-code anterior.
      // Se a pessoa digitou um nome, ele fica.
      const fileName = file.name.replace(/\.(gcode|gco|g|bgcode)$/i, '').replace(/[_-]+/g, ' ').trim();
      if (!S.job.name || S.job.name === S.job.gcodeName) { S.job.name = fileName; S.job.gcodeName = fileName; }
      fillJob(); update();
      msg.textContent = `Importado${g.slicer ? ' do ' + g.slicer : ''}: ` + [g.seconds != null ? `${S.job.hours} h ${S.job.minutes} min` : '', g.grams != null ? `${g.grams.toFixed(1)} g` : '', g.filaments && g.filaments.length > 1 ? `${g.filaments.length} filamentos` : '', g.objects ? `${g.objects} ${g.objects > 1 ? 'peças' : 'peça'} na mesa` : ''].filter(Boolean).join(' · ');
    } catch (e) { msg.textContent = 'Não consegui ler o arquivo.'; }
  }
  $('#gfile').addEventListener('change', (e) => { importFile(e.target.files[0]); e.target.value = ''; });
  const drop = $('#drop');
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('on'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('on'); }));
  drop.addEventListener('drop', (e) => importFile(e.dataTransfer.files[0]));

  /* ---------- Produtos ---------- */
  function renderProducts() {
    const q = ($('#q').value || '').toLowerCase().trim();
    const list = S.products.filter((p) => !q || p.name.toLowerCase().includes(q));
    $('#pempty').hidden = S.products.length > 0;
    if (!list.length) { $('#plist').innerHTML = S.products.length ? '<tbody><tr><td>Nenhum produto com esse nome.</td></tr></tbody>' : ''; return; }
    const mps = S.settings.marketplaces.filter((m) => m.enabled !== false);
    $('#plist').innerHTML = `<thead><tr><th>Produto</th><th>Custo</th><th>Varejo</th><th>Atacado</th><th>Lojista</th>${mps.map((m) => `<th>${esc(m.name)}</th>`).join('')}<th></th></tr></thead><tbody>` +
      list.map((p) => {
        const r = compute(p.job); const by = Object.fromEntries(r.channels.map((c) => [c.id, c.price]));
        const cell = (l, v, c = '') => `<td data-l="${esc(l)}"${c ? ` class="${c}"` : ''}>${brl(v)}</td>`;
        return `<tr><td class="nm">${esc(p.name)}</td>${cell('Custo', r.cost, 'cost')}${cell('Varejo', by.varejo)}${cell('Atacado', by.atacado)}${cell('Lojista', by.lojista)}${mps.map((m) => cell(m.name, by[m.id])).join('')}
        <td><div class="act"><button type="button" class="ghost" data-open="${esc(p.id)}">Abrir</button><button type="button" class="icon" data-del="${esc(p.id)}" aria-label="Excluir ${esc(p.name)}">✕</button></div></td></tr>`;
      }).join('') + '</tbody>';
  }
  $('#q').addEventListener('input', renderProducts);
  // Janela de confirmação para excluir (produtos e listas da Minha oficina).
  const delDlg = $('#deldlg');
  $('#dd-no').addEventListener('click', () => delDlg.close('no'));
  $('#dd-ok').addEventListener('click', () => delDlg.close('ok'));
  delDlg.addEventListener('click', (e) => { if (e.target === delDlg) delDlg.close('no'); }); // toque fora cancela
  function confirmDel({ title, pre, name, msg, ok }, origin, onYes) {
    $('#dd-t').textContent = title; $('#dd-pre').textContent = pre; $('#dd-name').textContent = name; $('#dd-msg').textContent = msg; $('#dd-ok').textContent = ok;
    delDlg.returnValue = ''; delDlg.showModal(); $('#dd-no').focus();
    delDlg.onclose = () => { if (delDlg.returnValue === 'ok') onYes(); else origin?.focus(); };
  }
  $('#plist').addEventListener('click', (e) => {
    const o = e.target.closest('[data-open]'), d = e.target.closest('[data-del]');
    if (o) { const p = S.products.find((x) => x.id === o.dataset.open); S.job = JSON.parse(JSON.stringify(p.job)); fillJob(); update(); location.hash = 'calcular'; }
    if (d) {
      const p0 = S.products.find((x) => x.id === d.dataset.del); if (!p0) return;
      // Pergunta antes de excluir: um toque sem querer no ✕ não apaga o produto.
      confirmDel({ title: 'Excluir produto?', pre: 'O produto', name: p0.name || 'sem nome', msg: 'vai sair da sua lista de produtos salvos.', ok: 'Sim, excluir' }, d, () => {
        const i = S.products.findIndex((x) => x.id === p0.id); if (i < 0) return;
        const [p] = S.products.splice(i, 1);
        persist(); renderProducts(); toast(`"${p.name}" excluído`, () => { S.products.splice(i, 0, p); persist(); renderProducts(); });
      });
    }
  });

  /* ---------- Oficina ---------- */
  const get = (path) => path.split('.').reduce((o, k) => (o == null ? o : o[k]), S.settings);
  const set = (path, v) => { const ks = path.split('.'); const last = ks.pop(); ks.reduce((o, k) => o[k], S.settings)[last] = v; };
  const fid = (path) => 'c-' + path.replace(/\./g, '-');
  const inp = (path, label, o = {}) => `<label>${label}<input id="${fid(path)}" data-k="${path}" type="${o.text ? 'text' : 'number'}" ${o.text ? '' : 'inputmode="decimal" step="any"'} value="${esc(get(path) ?? '')}"${o.ph ? ` placeholder="${esc(o.ph)}"` : ''}>${o.help ? `<small>${o.help}</small>` : ''}</label>`;
  const sel = (path, label, opts, help) => `<label>${label}<select id="${fid(path)}" data-k="${path}">${opts.map(([v, t]) => `<option value="${esc(v)}"${String(get(path)) === String(v) ? ' selected' : ''}>${t}</option>`).join('')}</select>${help ? `<small>${help}</small>` : ''}</label>`;
  const table = (arr, cols, add) => `<div class="scroll"><table class="ed"><thead><tr>${cols.map((c) => `<th>${c[1]}</th>`).join('')}<th></th></tr></thead><tbody>` +
    get(arr).map((_, i) => `<tr>${cols.map(([k, l, t]) => `<td data-l="${esc(l)}"><input id="${fid(`${arr}.${i}.${k}`)}" data-k="${arr}.${i}.${k}" aria-label="${esc(l)} ${i + 1}" type="${t || 'number'}" ${t ? '' : 'inputmode="decimal" step="any"'} value="${esc(get(`${arr}.${i}.${k}`) ?? '')}"></td>`).join('')}<td class="r"><div class="rowbtns"><button type="button" class="icon mv" data-mv="${arr}.${i}.-1" aria-label="Subir linha ${i + 1}"${i === 0 ? ' disabled' : ''}>↑</button><button type="button" class="icon mv" data-mv="${arr}.${i}.1" aria-label="Descer linha ${i + 1}"${i === get(arr).length - 1 ? ' disabled' : ''}>↓</button><button type="button" class="icon" data-rmrow="${arr}.${i}" aria-label="Remover linha ${i + 1}">✕</button></div></td></tr>`).join('') +
    `</tbody></table></div><button type="button" class="ghost" data-addrow="${arr}">${add}</button>`;
  const modeOpts = [['margin', 'Margem sobre o preço'], ['markup', 'Markup sobre o custo']];

  function renderCfg() {
    const s = S.settings;
    const fixedTotal = s.fixedCosts.reduce((a, c) => a + C.num(c.value), 0);
    let h = `
    <div class="sec" id="cf-geral"><h2>Geral</h2><p>Energia, sua hora de trabalho, falhas e impostos.</p><div class="g3">
      ${inp('energyTariff', 'Tarifa de energia (R$/kWh)', { help: 'valor final da conta ÷ kWh consumidos' })}
      ${inp('laborRate', 'Valor da sua hora (R$)')}
      ${inp('failurePct', 'Taxa de falha (%)', { help: '5% a 10% é comum' })}
      ${sel('taxRegime', 'Regime tributário', [['mei', 'MEI (DAS fixo)'], ['simples', 'Simples Nacional'], ['outro', 'Outro']])}
      ${inp('taxPct', 'Imposto sobre a venda (%)', { help: 'MEI: 0% (o DAS entra nos custos fixos)' })}
      ${sel('rounding', 'Arredondar preços', [['none', 'Não arredondar'], ['90', 'Terminar em ,90'], ['99', 'Terminar em ,99'], ['50', 'Múltiplos de 0,50'], ['int', 'Reais inteiros']])}
    </div></div>
    <div class="sec" id="cf-fixos"><h2>Custos fixos mensais</h2><p>Somam ${brl(fixedTotal)}/mês, ou ${brl(fixedTotal / Math.max(1, C.num(s.machineHoursMonth, 1)))} por hora de máquina.</p>
      <div class="g3">${inp('machineHoursMonth', 'Horas de impressão por mês', { help: 'soma de todas as impressoras' })}</div>
      ${table('fixedCosts', [['name', 'Despesa', 'text'], ['value', 'R$ por mês']], '+ Despesa')}
    </div>
    <div class="sec" id="cf-imp"><h2>Impressoras</h2><p>Potência média real durante a impressão (não a da fonte). A máquina entra no custo como um pagamento: o valor investido dividido pelas horas que ela imprime até se pagar (meses × horas por mês).</p>
      ${table('printers', [['name', 'Nome', 'text'], ['watts', 'Potência média (W)'], ['price', 'Valor investido (R$)'], ['paybackMonths', 'Pagar em (meses)'], ['hoursMonth', 'Horas de uso por mês'], ['maintPerHour', 'Manutenção (R$/h)']], '+ Impressora')}
    </div>
    <div class="sec" id="cf-mat"><h2>Materiais</h2><p>Preço pago pelo rolo de 1 kg, com frete. A perda cobre pontas, troca de cor e testes.</p>
      ${table('materials', [['name', 'Material', 'text'], ['pricePerKg', 'R$ por kg'], ['wastePct', 'Perda (%)']], '+ Material')}
    </div>
    <div class="sec" id="cf-canais"><h2>Venda direta, atacado e lojista</h2><p>Margem é o lucro como parte do preço final (50% = metade do preço é lucro). Markup é o multiplicador do custo.</p>
      <div class="mk"><h3>Varejo</h3><p>Venda direta ao consumidor: Instagram, WhatsApp, feiras, loja própria.</p><div class="g3">
        ${sel('channels.varejo.mode', 'Cálculo', modeOpts)}${inp('channels.varejo.margin', 'Margem (%)')}${inp('channels.varejo.markup', 'Markup (×)')}${inp('channels.varejo.cardFeePct', 'Taxa da maquininha / Pix (%)', { help: 'crédito à vista fica perto de 3% a 5%' })}</div></div>
      <div class="mk"><h3>Atacado</h3><p>Lotes para empresas, brindes e eventos.</p><div class="g3">
        ${sel('channels.atacado.mode', 'Cálculo', modeOpts)}${inp('channels.atacado.margin', 'Margem (%)')}${inp('channels.atacado.markup', 'Markup (×)')}${inp('channels.atacado.minQty', 'Lote mínimo (un.)')}</div></div>
      <div class="mk"><h3>Lojista</h3><p>Preço para lojas que revendem. O lojista costuma dobrar o preço (markup 2×) na prateleira.</p><div class="g3">
        ${sel('channels.lojista.mode', 'Cálculo', modeOpts)}${inp('channels.lojista.margin', 'Margem (%)')}${inp('channels.lojista.markup', 'Markup (×)')}${inp('channels.lojista.resaleMarkup', 'Markup do lojista (×)')}</div></div>
    </div>
    <div class="sec" id="cf-mkt"><h2>Marketplaces</h2><p>Por padrão o preço embute as taxas para você receber o mesmo valor líquido da venda direta. Taxas de dezembro de 2026; confira no painel do vendedor.</p>`;
    s.marketplaces.forEach((mp, i) => {
      const b = `marketplaces.${i}`;
      const [bg, fg, ic] = chStyle(mp.id);
      h += `<div class="mk"><h3><i style="background:${esc(bg)};color:${esc(fg)}">${ic}</i>${esc(mp.name)}</h3><p>${esc(mp.info || '')}</p>
        <label class="sw"><input type="checkbox" id="${fid(b + '.enabled')}" data-k="${b}.enabled"${mp.enabled !== false ? ' checked' : ''}> Mostrar este canal</label>
        <div class="g3">${sel(b + '.mode', 'Preço', [['same', 'Mesmo líquido da venda direta'], ['margin', 'Margem própria']])}${inp(b + '.margin', 'Margem própria (%)')}`;
      if (mp.kind === 'ml') {
        h += `${inp(b + '.commission', 'Comissão (%)', { help: mp.id === 'mlp' ? 'Premium: 15% a 19%' : 'Clássico: 10% a 14%' })}
          ${sel(b + '.logistics', 'Logística', [['full', 'Full, Coleta ou Agência'], ['flex', 'Flex ou envio próprio']])}
          ${inp(b + '.extraPct', 'Outras taxas (%)')}</div>`;
      } else {
        h += `${inp(b + '.model.fixedAdd', 'Adicional por item (R$)', { help: 'CPF com +450 pedidos em 90 dias: 3' })}
          ${inp(b + '.model.extraPct', 'Campanhas (%)', { help: 'Campanha de Destaque: 2,5' })}</div>
          <div class="scroll"><table class="ed"><thead><tr><th>Preço até (R$)</th><th>Comissão (%)</th><th>Taxa fixa (R$ ou %)</th></tr></thead><tbody>` +
          mp.model.tiers.map((t, j) => `<tr><td data-l="Preço até (R$)"><input id="${fid(`${b}.model.tiers.${j}.upTo`)}" data-k="${b}.model.tiers.${j}.upTo" type="number" inputmode="decimal" step="any" placeholder="sem limite" aria-label="Preço até, faixa ${j + 1}" value="${esc(t.upTo ?? '')}"></td><td data-l="Comissão (%)"><input id="${fid(`${b}.model.tiers.${j}.pct`)}" data-k="${b}.model.tiers.${j}.pct" type="number" inputmode="decimal" step="any" aria-label="Comissão, faixa ${j + 1}" value="${esc(t.pct)}"></td><td data-l="Taxa fixa (R$ ou %)"><input id="${fid(`${b}.model.tiers.${j}.fixed`)}" data-k="${b}.model.tiers.${j}.fixed" data-t="mixed" type="text" aria-label="Taxa fixa, faixa ${j + 1}" value="${esc(t.fixed)}"></td></tr>`).join('') + '</tbody></table></div>';
      }
      h += '</div>';
    });
    h += '</div>';
    $('#cfg').innerHTML = h;
  }

  $('#cfg').addEventListener('input', (e) => {
    const t = e.target, k = t.dataset.k; if (!k) return;
    let v = t.type === 'checkbox' ? t.checked : t.value;
    if (t.type === 'number') v = v === '' ? (k.endsWith('upTo') ? null : '') : C.num(v);
    if (t.dataset.t === 'mixed') v = /%\s*$/.test(v) ? v.replace(/\s/g, '') : C.num(v);
    set(k, v);
    if (k === 'taxRegime') { set('taxPct', v === 'mei' ? 0 : v === 'simples' ? 4 : get('taxPct')); $('#' + fid('taxPct')).value = get('taxPct'); }
    persist();
    if (/^(fixedCosts|machineHoursMonth)/.test(k)) $('#cf-fixos > p').textContent = (() => { const f = S.settings.fixedCosts.reduce((a, c) => a + C.num(c.value), 0); return `Somam ${brl(f)}/mês, ou ${brl(f / Math.max(1, C.num(S.settings.machineHoursMonth, 1)))} por hora de máquina.`; })();
  });
  $('#cfg').addEventListener('change', (e) => {
    if (/^(printers|materials)\./.test(e.target.dataset.k || '')) { fillJob(); }
  });
  // Onde um filamento está em uso: produtos salvos e a peça aberta em Calcular (se já tem gramas).
  function materialUsers(id) {
    const uses = (job) => ((job && job.materials) || []).some((m) => m.materialId === id);
    const names = S.products.filter((p) => uses(p.job)).map((p) => `"${p.name}"`);
    if (S.job.materials.some((m) => m.materialId === id && C.num(m.grams) > 0)) names.push('peça aberta em Calcular');
    return names;
  }
  $('#cfg').addEventListener('click', (e) => {
    const a = e.target.closest('[data-addrow]'), r = e.target.closest('[data-rmrow]'), mv = e.target.closest('[data-mv]');
    if (mv) {
      // Setas: troca a linha com a de cima ou a de baixo, na ordem que a pessoa quiser.
      const [arr, i, d] = mv.dataset.mv.split('.'), list = get(arr), from = +i, to = from + +d;
      if (to < 0 || to >= list.length) return;
      [list[from], list[to]] = [list[to], list[from]];
      persist(); renderCfg(); fillJob(); update();
      const btn = $(`[data-mv="${arr}.${to}.${d}"]`);
      (btn && !btn.disabled ? btn : $(`[data-mv="${arr}.${to}.${-d}"]`))?.focus();
      return;
    }
    if (a) {
      const arr = a.dataset.addrow;
      const row = { printers: { id: uid(), name: 'Nova impressora', watts: 100, price: 2000, paybackMonths: 24, hoursMonth: 200, maintPerHour: 0.3 }, materials: { id: uid(), name: 'Novo material', pricePerKg: 100, wastePct: 5 }, fixedCosts: { name: 'Nova despesa', value: 0 } }[arr];
      get(arr).push(row); persist(); renderCfg(); fillJob();
      $(`#${fid(`${arr}.${get(arr).length - 1}.name`)}`)?.focus();
    }
    if (r) {
      const [arr, i] = r.dataset.rmrow.split('.');
      if (arr !== 'fixedCosts' && get(arr).length <= 1) { toast('Mantenha pelo menos um item'); return; }
      if (arr === 'materials') {
        const id = get(arr)[+i].id, names = materialUsers(id);
        if (names.length) {
          toast(`"${get(arr)[+i].name}" está em uso em ${names.slice(0, 3).join(', ')}${names.length > 3 ? ` e mais ${names.length - 3}` : ''}. Troque o filamento ali antes de apagar.`);
          return;
        }
      }
      const it = get(arr)[+i];
      const kind = { printers: ['Excluir impressora?', 'A impressora', 'vai sair da sua oficina.'], materials: ['Excluir material?', 'O material', 'vai sair da sua oficina.'], fixedCosts: ['Excluir despesa?', 'A despesa', 'vai sair dos custos fixos mensais.'] }[arr];
      confirmDel({ title: kind[0], pre: kind[1], name: it.name || 'sem nome', msg: kind[2], ok: 'Sim, excluir' }, r, () => {
        const j = get(arr).indexOf(it); if (j < 0) return;
        if (arr === 'materials') {
          // Só pré-selecionado na peça em branco: passa para outro filamento, senão o custo do material viraria zero.
          const other = get(arr).find((m) => m.id !== it.id);
          S.job.materials.forEach((m) => { if (m.materialId === it.id) m.materialId = other.id; });
        }
        const [item] = get(arr).splice(j, 1); persist(); renderCfg(); fillJob();
        toast(`"${item.name}" removido`, () => { get(arr).splice(j, 0, item); persist(); renderCfg(); fillJob(); });
      });
    }
  });
  $$('.jump a').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); document.getElementById(a.dataset.j)?.scrollIntoView({ block: 'start' }); }));

  // Voltar ao padrão pede confirmação numa janela antes de apagar as configurações.
  const dlg = $('#resetdlg');
  $('#reset').addEventListener('click', () => { dlg.showModal(); $('#rd-no').focus(); });
  $('#rd-no').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); }); // toque fora fecha
  $('#rd-ok').addEventListener('click', () => {
    dlg.close();
    const prev = S.settings; S.settings = P.defaults(); persist(); renderCfg(); fillJob();
    toast('Configurações voltaram ao padrão', () => { S.settings = prev; persist(); renderCfg(); fillJob(); });
    $('#reset').focus();
  });
  $('#exp').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(JSON.stringify({ settings: S.settings, products: S.products })); toast('Backup copiado como texto! Cole (Ctrl+V, ou toque e segure › Colar) num bloco de notas, e-mail ou WhatsApp para guardar.'); }
    catch (e) { toast('Não foi possível copiar neste navegador'); }
  });
  $('#imp').addEventListener('click', () => { $('#impbox').hidden = false; $('#impt').focus(); });
  $('#impno').addEventListener('click', () => { $('#impbox').hidden = true; });
  $('#impok').addEventListener('click', () => {
    try {
      const d = JSON.parse($('#impt').value);
      if (!d.settings) throw 0;
      const prev = { s: S.settings, p: S.products };
      S.settings = migrate(d.settings); if (Array.isArray(d.products)) S.products = d.products;
      persist(); renderCfg(); fillJob(); renderProducts(); $('#impbox').hidden = true; $('#impt').value = '';
      toast('Backup restaurado', () => { S.settings = prev.s; S.products = prev.p; persist(); renderCfg(); fillJob(); renderProducts(); });
    } catch (e) { toast('Backup inválido'); }
  });

  /* ---------- Navegação ---------- */
  const VIEWS = ['calcular', 'produtos', 'oficina'];
  function route() {
    const h = location.hash.slice(1);
    const v = VIEWS.includes(h) ? h : 'calcular';
    VIEWS.forEach((x) => { $('#v-' + x).hidden = x !== v; });
    $$('.tabs a').forEach((a) => a.toggleAttribute('aria-current', a.dataset.v === v) || a.dataset.v === v && a.setAttribute('aria-current', 'page'));
    if (v === 'calcular') update();
    if (v === 'produtos') renderProducts();
    if (v === 'oficina') renderCfg();
    if (VIEWS.includes(h)) window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', route);

  // Botão "voltar ao topo" nas páginas longas (Minha oficina e Produtos)
  const top = $('#totop');
  const showTop = () => { top.hidden = !(window.scrollY > 500 && ($('#v-calcular').hidden)); };
  window.addEventListener('scroll', showTop, { passive: true });
  window.addEventListener('hashchange', showTop);
  top.addEventListener('click', () => {
    const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'auto' });
    $('.tabs a[aria-current]')?.focus({ preventScroll: true });
  });

  // Ponte para cloud.js (e, no futuro, para o app mobile).
  window.M3DApp = {
    signedIn: false,
    state: () => S,
    toast: (m) => toast(m),
    onChange: (f) => listeners.push(f),
    apply(d) {
      if (d.settings) { S.settings = migrate(d.settings); S.settingsAt = d.settingsAt || Date.now(); }
      if (d.products) S.products = d.products;
      lastSettings = JSON.stringify(S.settings); lastProducts = JSON.stringify(S.products);
      Store.save(S);
      fillJob(); update(); renderProducts();
      if (!$('#v-oficina').hidden && !$('#cfg').contains(document.activeElement)) renderCfg();
    },
  };

  Store.save(S); // grava já convertido para a versão atual das configurações
  fillJob();
  route();
  if ('serviceWorker' in navigator && location.protocol === 'https:' && !/claude|claudeusercontent/.test(location.hostname)) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}
