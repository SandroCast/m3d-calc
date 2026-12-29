/*
 * Valores padrão da oficina (Brasil, dezembro de 2026).
 * Tudo aqui é editável na tela "Minha oficina". Fontes no README.md.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Calc3DPresets = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SETTINGS_VERSION = 3;

  // Potência média medida em PLA (não a da fonte). Preço = valor investido (aprox. no Brasil, dez/2026).
  // A máquina se paga em paybackMonths meses, imprimindo hoursMonth horas por mês.
  const printers = [
    // Impressoras da oficina. Potência média estimada (fabricante só publica o máximo de 1150 W em 220 V).
    { id: 'crhi', name: 'Creality Hi Combo', watts: 120, price: 3355, paybackMonths: 24, hoursMonth: 200, maintPerHour: 0.4 },
    { id: 'u1', name: 'Snapmaker U1', watts: 140, price: 10000, paybackMonths: 24, hoursMonth: 200, maintPerHour: 0.5 },
    { id: 'p1s', name: 'Bambu Lab P1S', watts: 105, price: 6500, paybackMonths: 24, hoursMonth: 200, maintPerHour: 0.4 },
    { id: 'x1c', name: 'Bambu Lab X1 Carbon', watts: 105, price: 11000, paybackMonths: 24, hoursMonth: 200, maintPerHour: 0.45 },
    { id: 'k1', name: 'Creality K1 / K1C', watts: 100, price: 3800, paybackMonths: 24, hoursMonth: 200, maintPerHour: 0.4 },
    { id: 'ender3v3', name: 'Creality Ender-3 V3 SE / KE', watts: 115, price: 1600, paybackMonths: 24, hoursMonth: 200, maintPerHour: 0.4 },
    { id: 'mk4', name: 'Prusa MK4S', watts: 95, price: 7000, paybackMonths: 24, hoursMonth: 200, maintPerHour: 0.4 },
    { id: 'resina', name: 'Resina (Saturn / Mars)', watts: 70, price: 2500, paybackMonths: 24, hoursMonth: 200, maintPerHour: 1.25 },
    { id: 'a1', name: 'Bambu Lab A1', watts: 105, price: 3500, paybackMonths: 24, hoursMonth: 200, maintPerHour: 0.4 },
    { id: 'a1mini', name: 'Bambu Lab A1 mini', watts: 80, price: 2100, paybackMonths: 24, hoursMonth: 200, maintPerHour: 0.4 },
    { id: 'kobra3', name: 'Anycubic Kobra 3', watts: 140, price: 3000, paybackMonths: 24, hoursMonth: 200, maintPerHour: 0.4 },
  ];

  // Preço médio pago por kg (com frete). Perda: pontas, trocas, testes.
  const materials = [
    { id: 'pla', name: 'PLA', pricePerKg: 110, wastePct: 5 },
    { id: 'plasilk', name: 'PLA Silk / Matte especial', pricePerKg: 140, wastePct: 5 },
    { id: 'petg', name: 'PETG', pricePerKg: 105, wastePct: 5 },
    { id: 'abs', name: 'ABS', pricePerKg: 105, wastePct: 8 },
    { id: 'asa', name: 'ASA', pricePerKg: 230, wastePct: 8 },
    { id: 'tpu', name: 'TPU 95A', pricePerKg: 180, wastePct: 8 },
    { id: 'placf', name: 'PLA-CF / PETG-CF', pricePerKg: 220, wastePct: 5 },
    { id: 'resin', name: 'Resina standard (1 kg)', pricePerKg: 220, wastePct: 12 },
  ];

  // Modelos de taxa: faixas por preço do item (upTo inclusive); fixed em R$ ou "50%" do preço.
  const marketplaces = [
    {
      id: 'shopee', name: 'Shopee', color: '#ee4d2d', enabled: true, mode: 'same', margin: 30,
      note: 'com as taxas incluídas',
      info: 'Tabela por faixa de preço, vigente desde 01/10/2026 (frete grátis obrigatório já incluso). Vendedor CPF com mais de 450 pedidos em 90 dias: some R$ 3 no adicional por item.',
      model: {
        tiers: [
          { upTo: 8.99, pct: 20, fixed: '50%' },
          { upTo: 79.99, pct: 20, fixed: 4.5 },
          { upTo: 99.99, pct: 14, fixed: 16 },
          { upTo: 199.99, pct: 14, fixed: 20 },
          { upTo: null, pct: 14, fixed: 26 },
        ],
        extraPct: 0, fixedAdd: 0,
      },
    },
    {
      id: 'mlc', name: 'Mercado Livre', color: '#ffe600', enabled: true, mode: 'same', margin: 30,
      kind: 'ml', commission: 14, logistics: 'full', note: 'Clássico, taxas e envio incluídos',
      info: 'Anúncio Clássico (10% a 14% conforme a categoria; 14% cobre decoração, brinquedos e utilidades). O custo de envio segue a tabela peso × preço de 2026 para reputação verde.',
    },
    {
      id: 'mlp', name: 'ML Premium', color: '#ffe600', enabled: true, mode: 'same', margin: 30,
      kind: 'ml', commission: 19, logistics: 'full', note: 'parcelado sem juros, taxas incluídas',
      info: 'Anúncio Premium (15% a 19%): comissão maior em troca de parcelamento sem juros em até 12x.',
    },
  ];

  // Mercado Livre 2026 — custo de envio/operacional (Full, Coleta, Agência), reputação verde.
  // Linhas: peso até (kg); colunas: faixas de preço. Abaixo de R$ 19 limitado à metade do preço.
  const ML_PRICE_TIERS = [18.99, 48.99, 78.99, 99.99, 119.99, 149.99, 199.99, null];
  const ML_SHIP = [
    { kg: 0.3, v: [5.65, 6.85, 8.15, 12.95, 14.95, 16.95, 19.05, 21.65] },
    { kg: 0.5, v: [5.95, 6.95, 8.25, 13.85, 16.15, 18.15, 20.45, 23.25] },
    { kg: 1, v: [6.05, 7.15, 8.45, 14.45, 16.85, 19.05, 21.35, 24.45] },
    { kg: 1.5, v: [6.15, 7.35, 8.65, 14.75, 17.15, 19.45, 21.75, 25.45] },
    { kg: 2, v: [6.25, 7.45, 8.75, 15.05, 17.65, 19.85, 22.25, 25.55] },
  ];
  // Envios Flex / envio próprio: custo fixo por faixa abaixo de R$ 79.
  const ML_FLEX = [6.25, 6.65, 7.75, 0, 0, 0, 0, 0];

  // Monta o modelo de taxas do Mercado Livre para o peso do pacote (gramas).
  function mlModel(mp, packageGrams) {
    const kg = Math.max(0, Number(packageGrams) || 0) / 1000;
    const row = ML_SHIP.find((r) => kg <= r.kg) || ML_SHIP[ML_SHIP.length - 1];
    const vals = mp.logistics === 'flex' ? ML_FLEX : row.v;
    return {
      tiers: ML_PRICE_TIERS.map((upTo, i) => ({ upTo, pct: mp.commission, fixed: vals[i], halfCap: i === 0 })),
      extraPct: mp.extraPct || 0, fixedAdd: mp.fixedAdd || 0,
      overWeight: kg > 2,
    };
  }

  function defaults() {
    return JSON.parse(JSON.stringify({
      version: SETTINGS_VERSION,
      energyTariff: 1.05,
      laborRate: 25,
      failurePct: 5,
      taxPct: 0,
      taxRegime: 'mei',
      machineHoursMonth: 240,
      rounding: '90',
      fixedCosts: [
        { name: 'DAS do MEI', value: 82.05 },
        { name: 'Internet (parte da oficina)', value: 50 },
        { name: 'Softwares e assinaturas de modelos', value: 40 },
      ],
      printers,
      materials,
      channels: {
        varejo: { mode: 'margin', margin: 50, markup: 2.5, cardFeePct: 0 },
        atacado: { mode: 'margin', margin: 30, markup: 1.6, minQty: 10 },
        lojista: { mode: 'margin', margin: 35, markup: 1.8, resaleMarkup: 2 },
      },
      marketplaces,
    }));
  }

  function sampleJob() {
    return {
      name: 'Vaso geométrico 12 cm',
      hours: 3, minutes: 20, units: 1, printerId: 'crhi',
      materials: [{ materialId: 'pla', grams: 62 }],
      purgeGrams: 0, prepMin: 5, postMin: 8, packageGrams: 150,
      finishPerUnit: 0, packagingPerUnit: 1.5, extrasPerUnit: 0, failurePct: '',
    };
  }

  function blankJob(s) {
    return {
      name: '', hours: '', minutes: '', units: 1,
      printerId: (s && s.printers[0] && s.printers[0].id) || '',
      materials: [{ materialId: (s && s.materials[0] && s.materials[0].id) || '', grams: '' }],
      purgeGrams: '', prepMin: 5, postMin: 5, packageGrams: '',
      finishPerUnit: '', packagingPerUnit: '', extrasPerUnit: '', failurePct: '', materialOnly: false, noMachine: false,
    };
  }

  return { defaults, sampleJob, blankJob, mlModel, ML_SHIP, SETTINGS_VERSION, NEW_PRINTERS: ['crhi', 'u1'] };
});
