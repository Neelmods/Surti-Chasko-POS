import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildCartLine,
  computePaymentSplit,
  computeTotals,
  getLocalDateKey,
  summarizeOrders,
} from '../src/pricing.js';
import {
  buildBackupPayload,
  formatBillText,
  ordersToCsv,
  parseBackupPayload,
} from '../src/export.js';

const SAMPLE_ITEM = {
  id: 'item_momos',
  name: 'Steamed Momos',
  category: 'Snacks',
  basePrice: 60,
  variants: [
    { id: 'v_half', name: 'Half (6 pcs)', price: 50 },
    { id: 'v_full', name: 'Full (10 pcs)', price: 80 },
  ],
  addons: [
    { id: 'a_fried', name: 'Crispy Fried', price: 15 },
    { id: 'a_mayo', name: 'Extra Mayo Dip', price: 10 },
  ],
};

test('buildCartLine computes variant + multiple addons + quantity', () => {
  const line = buildCartLine(SAMPLE_ITEM, {
    variantId: 'v_full',
    addonIds: ['a_fried', 'a_mayo'],
    qty: 2,
    note: 'Spicy chutney',
  });

  assert.equal(line.unitPrice, 105);
  assert.equal(line.lineTotal, 210);
  assert.equal(line.variantName, 'Full (10 pcs)');
  assert.equal(line.addons.length, 2);
  assert.equal(line.note, 'Spicy chutney');
});

test('computeTotals handles flat and percentage discounts safely', () => {
  const items = [{ unitPrice: 100, qty: 2 }, { unitPrice: 50, qty: 1 }];

  const flat = computeTotals(items, { type: 'flat', value: 30 });
  assert.equal(flat.subtotal, 250);
  assert.equal(flat.discountAmount, 30);
  assert.equal(flat.total, 220);

  const pct = computeTotals(items, { type: 'percent', value: 10 });
  assert.equal(pct.discountAmount, 25);
  assert.equal(pct.total, 225);

  const capped = computeTotals(items, { type: 'flat', value: 999 });
  assert.equal(capped.discountAmount, 250);
  assert.equal(capped.total, 0);
});

test('computePaymentSplit calculates cash change, UPI, and split payments', () => {
  const cashOk = computePaymentSplit({ total: 135, method: 'cash', cashReceived: 200 });
  assert.equal(cashOk.valid, true);
  assert.equal(cashOk.cashAmount, 135);
  assert.equal(cashOk.upiAmount, 0);
  assert.equal(cashOk.changeDue, 65);

  const cashShort = computePaymentSplit({ total: 135, method: 'cash', cashReceived: 100 });
  assert.equal(cashShort.valid, false);

  const upi = computePaymentSplit({ total: 135, method: 'upi' });
  assert.equal(upi.valid, true);
  assert.equal(upi.upiAmount, 135);
  assert.equal(upi.cashAmount, 0);

  const split = computePaymentSplit({ total: 200, method: 'split', upiAmount: 120, cashReceived: 100 });
  assert.equal(split.valid, true);
  assert.equal(split.upiAmount, 120);
  assert.equal(split.cashAmount, 80);
  assert.equal(split.changeDue, 20);
});

test('summarizeOrders aggregates daily revenue, payment split, voids, and top items', () => {
  const dateKey = getLocalDateKey(new Date('2026-12-31T14:00:00'));
  const orders = [
    {
      id: '1',
      billNumber: 1,
      dateKey,
      status: 'paid',
      paymentMethod: 'cash',
      cashAmount: 100,
      upiAmount: 0,
      discountAmount: 0,
      total: 100,
      items: [{ name: 'Vada Pav', variantName: 'Classic', category: 'Snacks', qty: 4, lineTotal: 100 }],
    },
    {
      id: '2',
      billNumber: 2,
      dateKey,
      status: 'paid',
      paymentMethod: 'split',
      cashAmount: 50,
      upiAmount: 100,
      discountAmount: 10,
      total: 150,
      items: [{ name: 'Pav Bhaji', variantName: 'Full Plate', category: 'Mains', qty: 1, lineTotal: 160 }],
    },
    {
      id: '3',
      billNumber: 3,
      dateKey,
      status: 'void',
      paymentMethod: 'upi',
      cashAmount: 0,
      upiAmount: 90,
      discountAmount: 0,
      total: 90,
      items: [{ name: 'Paneer Kathi Roll', variantName: null, category: 'Mains', qty: 1, lineTotal: 90 }],
    },
  ];

  const summary = summarizeOrders(orders, dateKey);
  assert.equal(summary.orderCount, 2);
  assert.equal(summary.voidCount, 1);
  assert.equal(summary.totalSales, 250);
  assert.equal(summary.cashTotal, 150);
  assert.equal(summary.upiTotal, 100);
  assert.equal(summary.discountTotal, 10);
  assert.equal(summary.avgOrderValue, 125);
  assert.equal(summary.topItems[0].name, 'Vada Pav (Classic)');
  assert.equal(summary.topItems[0].qty, 4);
});

test('ordersToCsv, formatBillText, and JSON backup round-trip work properly', () => {
  const order = {
    id: 'ord_1',
    billNumber: 7,
    dateKey: '2026-12-31',
    createdAt: '2026-12-31T12:30:00.000Z',
    status: 'paid',
    paymentMethod: 'upi',
    cashAmount: 0,
    upiAmount: 85,
    subtotal: 85,
    discountAmount: 0,
    total: 85,
    items: [
      {
        name: 'Momos, Steamed',
        variantName: 'Full',
        addons: [{ name: 'Extra Mayo', price: 10 }],
        qty: 1,
        lineTotal: 85,
      },
    ],
  };

  const csv = ordersToCsv([order], '₹');
  assert.match(csv, /#007/);
  assert.match(csv, /"1x Momos, Steamed \(Full\) \+ Extra Mayo"/);

  const text = formatBillText(order, { stallName: 'Test Stall', currency: '₹' });
  assert.match(text, /Test Stall/);
  assert.match(text, /TOTAL: ₹85/);

  const payload = buildBackupPayload({ menu: [SAMPLE_ITEM], orders: [order], settings: { stallName: 'Test Stall' } });
  const restored = parseBackupPayload(JSON.stringify(payload));
  assert.equal(restored.menu.length, 1);
  assert.equal(restored.orders.length, 1);
  assert.equal(restored.settings.stallName, 'Test Stall');
});
