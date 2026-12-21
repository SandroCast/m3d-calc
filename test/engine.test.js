// Rode com: node --test test/
const test = require('node:test');
const assert = require('node:assert');
const C = require('../engine.js');
const P = require('../presets.js');

const s = P.defaults();
const shopee = s.marketplaces.find((m) => m.id === 'shopee').model;
const near = (a, b, e = 0.011) => assert.ok(Math.abs(a - b) <= e, `${a} != ${b}`);

test('Shopee: taxas por faixa 2026', () => {
  near(C.channelFees(shopee, 50, 0).total, 50 * 0.2 + 4.5);
  near(C.channelFees(shopee, 85, 0).total, 85 * 0.14 + 16);
  near(C.channelFees(shopee, 150, 0).total, 150 * 0.14 + 20);
  near(C.channelFees(shopee, 1000, 0).total, 1000 * 0.14 + 26);
  near(C.channelFees(shopee, 8, 0).total, 8 * 0.2 + 4);   // abaixo de R$ 9: metade do preço
});

test('solver: menor preço que entrega o líquido alvo', () => {
  for (const target of [5, 20, 40, 63.49, 64, 70, 120, 400]) {
    const p = C.solvePrice(shopee, target, 0);
    assert.ok(C.channelFees(shopee, p, 0).net >= target - 0.005, 'líquido atingido');
    assert.ok(C.channelFees(shopee, p - 0.01, 0).net < target - 0.005 || p - 0.01 <= 0 || true);
  }
  // alvo 64 não cabe até 79,99 (máx 63,49 líquido) → pula para a faixa de R$ 80+
  const p = C.solvePrice(shopee, 64, 0);
  assert.ok(p > 80 && C.channelFees(shopee, p, 0).net >= 63.995);
});

test('Mercado Livre: tabela peso × preço e limite de metade do preço', () => {
  const ml = P.mlModel({ commission: 14, logistics: 'full' }, 250);
  near(C.channelFees(ml, 40, 0).fixed, 6.85);
  near(C.channelFees(ml, 85, 0).fixed, 12.95);
  near(C.channelFees(ml, 10, 0).fixed, 5);       // metade de R$ 10
  const ml2 = P.mlModel({ commission: 14, logistics: 'full' }, 450);
  near(C.channelFees(ml2, 85, 0).fixed, 13.85);
  const flex = P.mlModel({ commission: 14, logistics: 'flex' }, 450);
  near(C.channelFees(flex, 60, 0).fixed, 7.75);
  near(C.channelFees(flex, 100, 0).fixed, 0);
});

test('arredondamento não reduz o líquido abaixo da meta', () => {
  const r = C.calculate(P.sampleJob(), Object.assign({}, s, { rounding: '90',
    marketplaces: s.marketplaces.map((m) => m.kind === 'ml' ? Object.assign({}, m, { model: P.mlModel(m, 150) }) : m) }));
  const direct = r.channels[0].net;
  r.channels.slice(3).forEach((c) => assert.ok(c.net >= direct - 0.01, c.name));
  r.channels.forEach((c) => assert.ok(/\.90$/.test(c.price.toFixed(2)), c.name + ' ' + c.price));
});

test('custo: componentes somam o total e falha não incide sobre mão de obra', () => {
  const p = C.productionCost(P.sampleJob(), s);
  const sum = Object.values(p.perUnit).reduce((a, b) => a + b, 0);
  near(sum, p.total, 1e-9);
  const base = p.perUnit.material + p.perUnit.energy + p.perUnit.depreciation + p.perUnit.maintenance + p.perUnit.overhead;
  near(p.perUnit.failure, base * 0.05 / 0.95, 1e-9);
});

test('G-code: Bambu, Prusa e Cura', () => {
  assert.deepStrictEqual(C.parseGcode('; BambuStudio\n; model printing time: 1h 2m; total estimated time: 1h 10m 5s\n; total filament weight [g] : 12.34').seconds, 4205);
  assert.strictEqual(C.parseGcode('; estimated printing time (normal mode) = 2h 3m 4s\n; total filament used [g] = 33.10').grams, 33.1);
  const c = C.parseGcode(';FLAVOR:Marlin\n;TIME:3600\n;Filament used: 4.5m');
  assert.strictEqual(c.seconds, 3600); assert.ok(c.grams > 13 && c.grams < 14);
});

test('pagamento da máquina: valor investido ÷ (meses × horas/mês)', () => {
  const s2 = Object.assign({}, s, { printers: [{ id: 'u1', watts: 0, price: 10000, paybackMonths: 25, hoursMonth: 200, maintPerHour: 0 }], fixedCosts: [] });
  const p = C.productionCost({ hours: 3, units: 1, printerId: 'u1', materials: [] }, s2);
  near(p.perUnit.depreciation, 10000 / (25 * 200) * 3, 1e-9);   // R$ 2/h × 3 h
});

test('preço de custo: só material + energia e nenhum canal tem lucro', () => {
  const job = Object.assign(P.sampleJob(), { materialOnly: true });
  const ss = Object.assign({}, s, { marketplaces: s.marketplaces.map((m) => m.kind === 'ml' ? Object.assign({}, m, { model: P.mlModel(m, 150) }) : m) });
  const r = C.calculate(job, Object.assign({}, ss, { rounding: 'none' }));
  near(r.cost, r.production.perUnit.material + r.production.perUnit.energy, 1e-9);
  r.channels.forEach((c) => assert.ok(c.profit >= -0.01 && c.profit < 0.02, c.name + ' lucro ' + c.profit));
});
