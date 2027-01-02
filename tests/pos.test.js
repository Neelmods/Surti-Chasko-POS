import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildCartLine,
  computePaymentSplit,
  computeTotals,
  getBusinessDateKey,
  getLocalDateKey,
  getOrderBusinessDateKey,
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

  const parcelBill = computeTotals(items, { type: 'flat', value: 10 }, {
    orderType: 'parcel',
    parcelCharge: 15,
    extraCharge: 20,
    extraChargeLabel: 'Container',
  });
  assert.equal(parcelBill.orderType, 'parcel');
  assert.equal(parcelBill.parcelCharge, 15);
  assert.equal(parcelBill.extraCharge, 20);
  assert.equal(parcelBill.extraChargeLabel, 'Container');
  assert.equal(parcelBill.total, 275);

  const dineInIgnoresParcel = computeTotals(items, { type: 'flat', value: 0 }, {
    orderType: 'dine_in',
    parcelCharge: 15,
    extraCharge: 10,
  });
  assert.equal(dineInIgnoresParcel.parcelCharge, 0);
  assert.equal(dineInIgnoresParcel.total, 260);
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
      orderType: 'dine_in',
      status: 'paid',
      paymentMethod: 'cash',
      cashAmount: 100,
      upiAmount: 0,
      parcelCharge: 0,
      extraCharge: 0,
      discountAmount: 0,
      total: 100,
      items: [{ name: 'Vada Pav', variantName: 'Classic', category: 'Snacks', qty: 4, lineTotal: 100 }],
    },
    {
      id: '2',
      billNumber: 2,
      dateKey,
      orderType: 'parcel',
      status: 'paid',
      paymentMethod: 'split',
      cashAmount: 65,
      upiAmount: 100,
      parcelCharge: 10,
      extraCharge: 5,
      discountAmount: 10,
      total: 165,
      items: [{ name: 'Pav Bhaji', variantName: 'Full Plate', category: 'Mains', qty: 1, lineTotal: 160 }],
    },
    {
      id: '3',
      billNumber: 3,
      dateKey,
      orderType: 'parcel',
      status: 'void',
      paymentMethod: 'upi',
      cashAmount: 0,
      upiAmount: 90,
      parcelCharge: 10,
      extraCharge: 0,
      discountAmount: 0,
      total: 90,
      items: [{ name: 'Paneer Kathi Roll', variantName: null, category: 'Mains', qty: 1, lineTotal: 90 }],
    },
  ];

  const summary = summarizeOrders(orders, dateKey);
  assert.equal(summary.orderCount, 2);
  assert.equal(summary.voidCount, 1);
  assert.equal(summary.totalSales, 265);
  assert.equal(summary.cashTotal, 165);
  assert.equal(summary.upiTotal, 100);
  assert.equal(summary.discountTotal, 10);
  assert.equal(summary.parcelChargeTotal, 10);
  assert.equal(summary.extraChargeTotal, 5);
  assert.equal(summary.dineInCount, 1);
  assert.equal(summary.dineInSales, 100);
  assert.equal(summary.parcelCount, 1);
  assert.equal(summary.parcelSales, 165);
  assert.equal(summary.avgOrderValue, 132.5);
  assert.equal(summary.topItems[0].name, 'Vada Pav (Classic)');
  assert.equal(summary.topItems[0].qty, 4);
});

test('ordersToCsv, formatBillText, and JSON backup round-trip work properly', () => {
  const order = {
    id: 'ord_1',
    billNumber: 7,
    dateKey: '2026-12-31',
    createdAt: '2026-12-31T12:30:00.000Z',
    orderType: 'parcel',
    status: 'paid',
    paymentMethod: 'upi',
    cashAmount: 0,
    upiAmount: 105,
    subtotal: 85,
    parcelCharge: 10,
    extraCharge: 10,
    extraChargeLabel: 'Extra Dip',
    discountAmount: 0,
    total: 105,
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
  assert.match(csv, /Parcel/);
  assert.match(csv, /"1x Momos, Steamed \(Full\) \+ Extra Mayo"/);

  const text = formatBillText(order, { stallName: 'Test Stall', currency: '₹' });
  assert.match(text, /Test Stall/);
  assert.match(text, /\(Parcel\)/);
  assert.match(text, /Parcel Charge: \+₹10/);
  assert.match(text, /Extra Dip: \+₹10/);
  assert.match(text, /TOTAL: ₹105/);

  const payload = buildBackupPayload({ menu: [SAMPLE_ITEM], orders: [order], settings: { stallName: 'Test Stall' } });
  const restored = parseBackupPayload(JSON.stringify(payload));
  assert.equal(restored.menu.length, 1);
  assert.equal(restored.orders.length, 1);
  assert.equal(restored.settings.stallName, 'Test Stall');
});

test('getBusinessDateKey and summarizeOrders keep 9 PM to 4 AM session under one business date', () => {
  const ninePm = new Date(2027, 0, 2, 21, 15, 0); // Jan 2, 9:15 PM local
  const oneThirtyAm = new Date(2027, 0, 3, 1, 30, 0); // Jan 3, 1:30 AM local
  const threeFortyFiveAm = new Date(2027, 0, 3, 3, 45, 0); // Jan 3, 3:45 AM local
  const sixAm = new Date(2027, 0, 3, 6, 0, 0); // Jan 3, 6:00 AM local

  assert.equal(getBusinessDateKey(ninePm, 6), '2027-01-02');
  assert.equal(getBusinessDateKey(oneThirtyAm, 6), '2027-01-02');
  assert.equal(getBusinessDateKey(threeFortyFiveAm, 6), '2027-01-02');
  assert.equal(getBusinessDateKey(sixAm, 6), '2027-01-03');
  assert.equal(getBusinessDateKey(oneThirtyAm, 0), '2027-01-03');

  const nightOrders = [
    {
      id: 'n1',
      billNumber: 1,
      dateKey: '2027-01-02',
      createdAt: ninePm.toISOString(),
      orderType: 'dine_in',
      status: 'paid',
      paymentMethod: 'cash',
      cashAmount: 120,
      upiAmount: 0,
      total: 120,
      items: [{ name: 'Pav Bhaji', category: 'Mains', qty: 1, lineTotal: 120 }],
    },
    {
      id: 'n2',
      billNumber: 2,
      dateKey: '2027-01-03', // even if previously saved with calendar midnight date
      createdAt: threeFortyFiveAm.toISOString(),
      orderType: 'parcel',
      status: 'paid',
      paymentMethod: 'upi',
      cashAmount: 0,
      upiAmount: 80,
      total: 80,
      items: [{ name: 'Momos', category: 'Snacks', qty: 1, lineTotal: 80 }],
    },
  ];

  assert.equal(getOrderBusinessDateKey(nightOrders[1], 6), '2027-01-02');

  const shiftSummary = summarizeOrders(nightOrders, '2027-01-02', 6);
  assert.equal(shiftSummary.orderCount, 2);
  assert.equal(shiftSummary.totalSales, 200);
  assert.equal(shiftSummary.cashTotal, 120);
  assert.equal(shiftSummary.upiTotal, 80);

  const csv = ordersToCsv([nightOrders[1]], '₹', 6);
  assert.match(csv, /2027-01-02,2027-01-03/);
});
