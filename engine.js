/*
 * M3D Calc — motor de cálculo de custo e preço para impressão 3D.
 * Código puro (sem DOM): roda no navegador, no Node e no React Native.
 * Uso: Calc3D.calculate(job, settings) -> resultado completo.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Calc3D = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const num = (v, d = 0) => {
    const n = typeof v === 'string' ? parseFloat(v.replace(',', '.')) : Number(v);
    return Number.isFinite(n) ? n : d;
  };
  const pct = (v) => num(v) / 100;
  const r2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;

  /* ---------- Custo de produção ---------- */

  // job: {
  //   hours, minutes, units (peças por impressão), printerId,
  //   materials: [{materialId, grams}], purgeGrams,
  //   prepMin, postMin (por impressão), finishPerUnit, packagingPerUnit, extrasPerUnit,
  //   failurePct (opcional, sobrescreve settings)
  // }
  function productionCost(job, s) {
    const units = Math.max(1, Math.round(num(job.units, 1)));
    const hours = Math.max(0, num(job.hours) + num(job.minutes) / 60);
    const printer = (s.printers || []).find((p) => p.id === job.printerId) || (s.printers || [])[0] || {};
    const failure = Math.min(0.9, pct(job.failurePct != null && job.failurePct !== '' ? job.failurePct : s.failurePct));

    // Material: gramas do modelo + suportes, mais purga/torre, mais perda geral do material (%)
    let material = 0, grams = 0;
    const mats = job.materials && job.materials.length ? job.materials : [];
    const purge = job.fromGcode ? 0 : num(job.purgeGrams);
    mats.forEach((m, i) => {
      const mat = (s.materials || []).find((x) => x.id === m.materialId) || {};
      const g = num(m.grams) + (i === 0 ? purge : 0);
      const g2 = g * (1 + pct(mat.wastePct));
      grams += g;
      material += (g2 / 1000) * num(mat.pricePerKg);
    });

    // Energia: potência média (W) × horas × tarifa
    const kwh = (num(printer.watts) / 1000) * hours;
    const energy = kwh * num(s.energyTariff);

    // Pagamento da máquina (retorno do investimento): valor investido dividido pelas
    // horas de impressão até quitar = meses para pagar × horas de uso por mês.
    // Impressoras antigas, sem esses campos, usam a depreciação por vida útil.
    let depreciation;
    if (printer.paybackMonths != null && printer.paybackMonths !== '') {
      const payHours = Math.max(1, num(printer.paybackMonths, 1) * num(printer.hoursMonth, 1));
      depreciation = (num(printer.price) / payHours) * hours;
    } else {
      const life = Math.max(1, num(printer.lifeHours, 1));
      depreciation = ((num(printer.price) - num(printer.residual)) / life) * hours;
    }

    // Manutenção: bicos, placas, correias etc. (R$/hora de impressão)
    let maintenance = num(printer.maintPerHour) * hours;

    // Opção "Cobrar a máquina" desmarcada: sai tudo da impressora (pagamento e manutenção);
    // da máquina fica só a energia que ela gasta.
    if (job.noMachine) { depreciation = 0; maintenance = 0; }

    // Custos fixos do mês rateados pelas horas de máquina no mês
    const fixedMonthly = (s.fixedCosts || []).reduce((a, c) => a + num(c.value), 0);
    const overheadPerHour = fixedMonthly / Math.max(1, num(s.machineHoursMonth, 1));
    const overhead = overheadPerHour * hours;

    // Mão de obra: preparação (fatiar, preparar mesa) + pós-processamento (remover suporte, lixar)
    const labor = ((num(job.prepMin) + num(job.postMin)) / 60) * num(s.laborRate);

    // Custos da impressão que se perdem quando ela falha
    const printCost = material + energy + depreciation + maintenance + overhead;
    const failureCost = printCost * (failure / (1 - failure));

    const perPrint = { material, energy, depreciation, maintenance, overhead, failure: failureCost, labor };
    const perUnit = {};
    Object.keys(perPrint).forEach((k) => (perUnit[k] = perPrint[k] / units));
    perUnit.finishing = num(job.finishPerUnit);
    perUnit.packaging = num(job.packagingPerUnit);
    perUnit.extras = num(job.extrasPerUnit);
    // "Preço de custo": só filamento e energia, sem lucro.
    if (job.materialOnly) Object.keys(perUnit).forEach((k) => { if (k !== 'material' && k !== 'energy') perUnit[k] = 0; });
    const total = Object.values(perUnit).reduce((a, b) => a + b, 0);

    return {
      units, hours, grams, kwh, printer, failure,
      overheadPerHour, fixedMonthly,
      perUnit, total,
      perPrintTotal: total * units,
      costPerHour: hours > 0 ? (total * units) / hours : 0,
    };
  }

  /* ---------- Taxas de canal ---------- */

  // Modelo genérico de taxas de um canal:
  // { tiers: [{upTo, pct, fixed, cap}], extraPct, shipping, shippingFrom }
  // taxa(P) = min(pct × P, cap) + fixed + extraPct × P + frete (se P ≥ shippingFrom)
  function tierFor(model, price) {
    const tiers = model.tiers || [{ upTo: Infinity, pct: 0, fixed: 0 }];
    return tiers.find((t) => price <= (t.upTo == null ? Infinity : t.upTo)) || tiers[tiers.length - 1];
  }

  function channelFees(model, price, taxPct) {
    const t = tierFor(model, price);
    let commission = pct(t.pct) * price;
    const halfCap = t.halfCap ? price / 2 : Infinity;
    if (t.cap != null && t.cap !== '' && commission > num(t.cap)) commission = num(t.cap);
    const fixed = Math.min(halfCap, typeof t.fixed === 'string' && t.fixed.endsWith('%') ? pct(parseFloat(t.fixed)) * price : num(t.fixed)) + num(model.fixedAdd);
    const extra = pct(model.extraPct) * price;
    const shipping = model.shippingFrom != null && price >= num(model.shippingFrom) ? num(model.shipping) : 0;
    const tax = pct(taxPct) * price;
    const total = commission + fixed + extra + shipping + tax;
    return { commission, fixed, extra, shipping, tax, total, net: price - total };
  }

  // Menor preço P (em centavos) tal que P − taxas(P) ≥ alvo.
  // Resolve analiticamente em cada faixa e confere; faixas com teto e frete são tratadas.
  function solvePrice(model, target, taxPct) {
    const tiers = (model.tiers && model.tiers.length ? model.tiers : [{ upTo: Infinity, pct: 0, fixed: 0 }]);
    const candidates = [];
    let lo = 0;
    tiers.forEach((t) => {
      const hi = t.upTo == null || t.upTo === '' ? Infinity : num(t.upTo);
      const fixedIsPct = typeof t.fixed === 'string' && t.fixed.endsWith('%');
      const fx = (fixedIsPct ? 0 : num(t.fixed)) + num(model.fixedAdd);
      const fxPct = fixedIsPct ? pct(parseFloat(t.fixed)) : 0;
      const variants = t.halfCap ? [[fx, fxPct], [num(model.fixedAdd), 0.5]] : [[fx, fxPct]];
      variants.forEach(([fx, fxPct]) => [false, true].forEach((withShip) => {
        const ship = withShip ? num(model.shipping) : 0;
        const base = 1 - pct(model.extraPct) - pct(taxPct) - fxPct;
        let P = (target + fx + ship) / (base - pct(t.pct));
        if (t.cap != null && t.cap !== '' && pct(t.pct) * P > num(t.cap)) P = (target + fx + ship + num(t.cap)) / base;
        if (!Number.isFinite(P) || P <= 0) return;
        P = Math.ceil(P * 100 - 1e-6) / 100;
        candidates.push(P, lo + 0.01);
      }));
      lo = hi;
    });
    if (model.shippingFrom != null) candidates.push(num(model.shippingFrom));
    candidates.sort((a, b) => a - b);
    for (const P of candidates) {
      if (P > 0 && channelFees(model, P, taxPct).net >= target - 0.005) return P;
    }
    return candidates[candidates.length - 1] || target;
  }

  function roundPrice(P, mode) {
    if (!mode || mode === 'none') return r2(P);
    const intPart = Math.floor(P);
    const ends = { '90': 0.9, '99': 0.99, '50': 0.5 };
    if (mode === 'int') return Math.ceil(P);
    if (ends[mode] != null) {
      let c = intPart + ends[mode];
      if (mode === '50') c = P <= intPart + 0.5 ? intPart + 0.5 : intPart + 1;
      if (c < P - 1e-9) c += 1;
      return r2(c);
    }
    return r2(P);
  }

  /* ---------- Preços por canal ---------- */

  // Lucro alvo: margem sobre o preço de venda (padrão) ou markup sobre o custo
  function targetPrice(cost, ch, taxPct, extraPct) {
    if (ch.mode === 'markup') {
      const P = cost * num(ch.markup, 2);
      return P;
    }
    const m = pct(ch.margin);
    return cost / Math.max(0.01, 1 - m - pct(taxPct) - pct(extraPct));
  }

  function calculate(job, s) {
    const prod = productionCost(job, s);
    const cost = prod.total;
    const taxPct = num(s.taxPct);
    const rnd = s.rounding || 'none';
    let ch = s.channels || {};
    let mkts = s.marketplaces || [];
    // "Preço de custo": nenhum canal põe lucro; cada um só cobre filamento e energia
    // (mais taxa do cartão, imposto e taxas dos marketplaces, para você receber o custo).
    if (job.materialOnly) {
      ch = {
        varejo: { mode: 'margin', margin: 0, cardFeePct: ch.varejo && ch.varejo.cardFeePct },
        atacado: { mode: 'margin', margin: 0, minQty: ch.atacado && ch.atacado.minQty },
        lojista: { mode: 'margin', margin: 0, resaleMarkup: ch.lojista && ch.lojista.resaleMarkup },
      };
      mkts = mkts.map((mp) => Object.assign({}, mp, { mode: 'same' }));
    }
    const out = [];

    const directFeePct = num(ch.varejo && ch.varejo.cardFeePct);
    // Varejo (venda direta ao consumidor final)
    const vj = ch.varejo || { margin: 50 };
    let pV = roundPrice(targetPrice(cost, vj, taxPct, directFeePct), rnd);
    const fV = channelFees({ extraPct: directFeePct }, pV, taxPct);
    out.push(row('varejo', 'Varejo', pV, fV, cost, 'venda direta'));

    // Atacado (lotes, preço por unidade)
    const at = ch.atacado || { margin: 30 };
    const pA = roundPrice(targetPrice(cost, at, taxPct, 0), rnd);
    out.push(row('atacado', 'Atacado', pA, channelFees({}, pA, taxPct), cost,
      'a partir de ' + Math.max(1, Math.round(num(at.minQty, 10))) + ' un.'));

    // Lojista (revenda / consignação) — mostra o preço sugerido de revenda
    const lj = ch.lojista || { margin: 35, resaleMarkup: 2 };
    const pL = roundPrice(targetPrice(cost, lj, taxPct, 0), rnd);
    const rL = row('lojista', 'Lojista', pL, channelFees({}, pL, taxPct), cost,
      'revenda sugerida ' + brl(roundPrice(pL * num(lj.resaleMarkup, 2), rnd)));
    rL.resale = roundPrice(pL * num(lj.resaleMarkup, 2), rnd);
    out.push(rL);

    // Marketplaces: embute as taxas para receber o mesmo líquido da venda direta,
    // ou para atingir a margem própria do canal.
    const netDirect = fV.net;
    mkts.forEach((mp) => {
      if (mp.enabled === false) return;
      // "same": recebe o mesmo líquido da venda direta.
      // "margin": líquido = custo + margem × preço → resolvemos somando a margem ao extraPct.
      const solveModel = mp.mode === 'margin'
        ? Object.assign({}, mp.model, { extraPct: num(mp.model.extraPct) + num(mp.margin) })
        : mp.model;
      const target = mp.mode === 'margin' ? cost : netDirect;
      const P = finalize(solveModel, solvePrice(solveModel, target, taxPct), target, taxPct, rnd);
      const f = channelFees(mp.model, P, taxPct);
      out.push(row(mp.id, mp.name, P, f, cost, mp.note || 'com as taxas incluídas'));
    });

    return { production: prod, cost, channels: out };
  }

  // Arredonda e garante que o preço arredondado ainda cumpre a meta
  // (arredondar pode empurrar o preço para uma faixa de taxa mais cara).
  function finalize(model, P, target, taxPct, rnd) {
    let R = roundPrice(P, rnd);
    for (let i = 0; i < 2000 && channelFees(model, R, taxPct).net < target - 0.005; i++) R = roundPrice(R + 0.01, rnd);
    return R;
  }

  function row(id, name, price, fees, cost, note) {
    const profit = fees.net - cost;
    return {
      id, name, price, note, fees,
      net: fees.net,
      profit,
      margin: price > 0 ? profit / price : 0,
      markup: cost > 0 ? price / cost : 0,
    };
  }

  function brl(v) {
    return 'R$ ' + (Number(v) || 0).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  /* ---------- Leitura de G-code (Orca, Bambu Studio, PrusaSlicer, Cura) ---------- */

  function parseDuration(str) {
    // "1d 2h 3m 4s" | "2h 3m" | "45m 10s"
    let s = 0; const re = /(\d+(?:\.\d+)?)\s*([dhms])/g; let m;
    while ((m = re.exec(str))) s += num(m[1]) * { d: 86400, h: 3600, m: 60, s: 1 }[m[2]];
    return s;
  }

  function parseGcode(text) {
    const res = { seconds: null, grams: null, meters: null, slicer: null, filamentType: null };
    let m;
    if (/BambuStudio|Bambu Studio/i.test(text)) res.slicer = 'Bambu Studio';
    else if (/Snapmaker[ _]?Orca/i.test(text)) res.slicer = 'Snapmaker Orca';
    else if (/OrcaSlicer/i.test(text)) res.slicer = 'OrcaSlicer';
    else if (/PrusaSlicer/i.test(text)) res.slicer = 'PrusaSlicer';
    else if (/Cura_SteamEngine|;FLAVOR:/i.test(text)) res.slicer = 'Cura';

    if ((m = text.match(/total estimated time:\s*([^;\n]+)/i))) res.seconds = parseDuration(m[1]);
    else if ((m = text.match(/estimated printing time \(normal mode\)\s*=\s*([^\n]+)/i))) res.seconds = parseDuration(m[1]);
    else if ((m = text.match(/model printing time:\s*([^;\n]+)/i))) res.seconds = parseDuration(m[1]);
    else if ((m = text.match(/;TIME:(\d+)/))) res.seconds = num(m[1]);
    else if ((m = text.match(/;PRINT\.TIME:(\d+)/))) res.seconds = num(m[1]);

    if ((m = text.match(/total filament weight \[g\]\s*[:=]\s*([\d.]+)/i))) res.grams = num(m[1]);
    else if ((m = text.match(/total filament used \[g\]\s*=\s*([\d.]+)/i))) res.grams = num(m[1]);
    else if ((m = text.match(/filament used \[g\]\s*=\s*([\d.,\s]+)/i))) res.grams = m[1].split(',').reduce((a, b) => a + num(b), 0);

    if ((m = text.match(/;Filament used:\s*([\d.]+)m/i))) res.meters = num(m[1]);
    else if ((m = text.match(/filament used \[mm\]\s*=\s*([\d.,\s]+)/i))) res.meters = m[1].split(',').reduce((a, b) => a + num(b), 0) / 1000;
    if (res.grams == null && res.meters != null) res.grams = r2(res.meters * 2.98); // PLA 1,75 mm ≈ 2,98 g/m

    if ((m = text.match(/filament_type\s*=\s*([^\n]+)/i))) res.filamentType = m[1].split(/[;,]/)[0].trim().replace(/"/g, '') || null;

    // Quantidade de peças na mesa: cada fatiador marca os objetos de um jeito.
    const distinct = (re, skip) => { const set = new Set(); let x; re.lastIndex = 0; while ((x = re.exec(text))) { const k = x[1].trim(); if (k && !(skip && skip.test(k))) set.add(k); } return set.size; };
    res.objects = Math.max(
      distinct(/^EXCLUDE_OBJECT_DEFINE\s+NAME=("[^"]*"|\S+)/gim),              // Orca, Snapmaker Orca, Prusa (Klipper)
      distinct(/^M486\s+A"?([^"\n]+)"?/gim),                                    // PrusaSlicer (nomes)
      distinct(/^M486\s+S(\d+)/gim, /^-1$/),                                     // PrusaSlicer / Marlin (índices)
      distinct(/^;\s*start printing object, unique label id:\s*(\d+)/gim),      // Bambu Studio
      distinct(/^;\s*printing object\s+(.+)$/gim),                                // Orca / Prusa (comentários)
      distinct(/^;MESH:(.+)$/gm, /^NONMESH$/i)                                     // Cura
    ) || null;

    // Multimaterial (vários cabeçotes / AMS / CFS): uma entrada por filamento usado.
    const list = (re) => { const x = text.match(re); return x ? x[1].split(/[;,]/).map((v) => v.trim().replace(/"/g, '')) : []; };
    let per = list(/^;\s*filament used \[g\]\s*=\s*([^\n]+)/im).map(num);
    if (!per.length) per = list(/^;\s*filament used \[mm\]\s*=\s*([^\n]+)/im).map((v) => r2(num(v) / 1000 * 2.98));
    if (!per.length && (m = text.match(/^;Filament used:\s*([^\n]+)/im))) per = m[1].split(',').map((v) => r2(num(v.replace(/m/i, '')) * 2.98));
    const types = list(/^;\s*filament_type\s*=\s*([^\n]+)/im);
    const colors = list(/^;\s*filament_colou?r\s*=\s*([^\n]+)/im);
    res.filaments = per.map((g, i) => ({ slot: i + 1, grams: r2(g), type: types[i] || types[0] || null, color: /^#[0-9a-f]{6}/i.test(colors[i] || '') ? colors[i].slice(0, 7) : null }))
      .filter((f) => f.grams > 0);
    return res;
  }

  return { calculate, productionCost, channelFees, solvePrice, roundPrice, parseGcode, parseDuration, brl, num };
});
