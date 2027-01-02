/**
 * Pure pricing, payment, and daily summary calculation helpers.
 */

export function roundMoney(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * Returns local calendar date key as YYYY-MM-DD so daily reports align with stall local time.
 */
export function getLocalDateKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function normalizeCutoffHour(hour) {
  if (hour === null || hour === undefined || hour === '') return 6;
  const n = Number(hour);
  if (!Number.isFinite(n)) return 6;
  return Math.max(0, Math.min(11, Math.floor(n)));
}

/**
 * Maps a timestamp to its stall business date (YYYY-MM-DD), keeping late-night
 * orders before cutoffHour (e.g. 9 PM to 4 AM with 6 AM cutoff) under the same session date.
 */
export function getBusinessDateKey(date = new Date(), cutoffHour = 6) {
  const d = date instanceof Date ? date : new Date(date);
  const cutoff = normalizeCutoffHour(cutoffHour);
  if (cutoff === 0) return getLocalDateKey(d);
  const shifted = new Date(
    d.getFullYear(),
    d.getMonth(),
    d.getDate(),
    d.getHours() - cutoff,
    d.getMinutes(),
    d.getSeconds()
  );
  return getLocalDateKey(shifted);
}

/**
 * Resolves an order's business date from its exact timestamp (or falls back to stored dateKey).
 */
export function getOrderBusinessDateKey(order, cutoffHour = 6) {
  if (order?.createdAt) {
    const d = new Date(order.createdAt);
    if (!Number.isNaN(d.getTime())) {
      return getBusinessDateKey(d, cutoffHour);
    }
  }
  return order?.dateKey || '';
}

/**
 * Builds a unique cart key for a menu item + selected variant + sorted add-ons + note.
 */
export function getCartLineKey(menuId, variantId = '', addonIds = [], note = '') {
  const sortedAddons = [...addonIds].sort().join(',');
  const cleanNote = String(note || '').trim().toLowerCase();
  return `${menuId}::${variantId || ''}::${sortedAddons}::${cleanNote}`;
}

/**
 * Computes unit price and snapshot for a menu item with optional variant & add-ons.
 */
export function buildCartLine(menuItem, { variantId = null, addonIds = [], qty = 1, note = '' } = {}) {
  const safeQty = Math.max(1, Math.floor(Number(qty) || 1));
  const variants = Array.isArray(menuItem.variants) ? menuItem.variants : [];
  const addons = Array.isArray(menuItem.addons) ? menuItem.addons : [];

  let chosenVariant = null;
  if (variants.length > 0) {
    chosenVariant = variants.find((v) => v.id === variantId) || variants[0];
  }

  const baseUnitPrice = chosenVariant ? Number(chosenVariant.price) : Number(menuItem.basePrice);
  const chosenAddons = addons.filter((a) => addonIds.includes(a.id));
  const addonsTotal = chosenAddons.reduce((sum, a) => sum + Number(a.price || 0), 0);

  const unitPrice = roundMoney(baseUnitPrice + addonsTotal);
  const lineTotal = roundMoney(unitPrice * safeQty);
  const cleanNote = String(note || '').trim();

  return {
    lineKey: getCartLineKey(
      menuItem.id,
      chosenVariant ? chosenVariant.id : '',
      chosenAddons.map((a) => a.id),
      cleanNote
    ),
    menuId: menuItem.id,
    name: menuItem.name,
    category: menuItem.category || 'General',
    variantId: chosenVariant ? chosenVariant.id : null,
    variantName: chosenVariant ? chosenVariant.name : null,
    addons: chosenAddons.map((a) => ({
      id: a.id,
      name: a.name,
      price: roundMoney(a.price),
    })),
    note: cleanNote,
    unitPrice,
    qty: safeQty,
    lineTotal,
  };
}

/**
 * Recomputes subtotal, parcel/extra charges, discountAmount, and grand total for a cart or order.
 */
export function computeTotals(items, discount = { type: 'flat', value: 0 }, charges = {}) {
  const subtotal = roundMoney(
    (items || []).reduce((sum, item) => sum + roundMoney(Number(item.unitPrice) * Number(item.qty)), 0)
  );

  const orderType = charges?.orderType === 'parcel' ? 'parcel' : 'dine_in';
  const parcelCharge =
    orderType === 'parcel' ? roundMoney(Math.max(0, Number(charges?.parcelCharge) || 0)) : 0;
  const extraCharge = roundMoney(Math.max(0, Number(charges?.extraCharge) || 0));
  const extraChargeLabel = String(charges?.extraChargeLabel || '').trim() || 'Extra Charges';

  const rawValue = Math.max(0, Number(discount?.value) || 0);
  let discountAmount = 0;

  if (discount?.type === 'percent') {
    const pct = Math.min(100, rawValue);
    discountAmount = roundMoney((subtotal * pct) / 100);
  } else {
    discountAmount = roundMoney(Math.min(subtotal + parcelCharge + extraCharge, rawValue));
  }

  const total = roundMoney(Math.max(0, subtotal + parcelCharge + extraCharge - discountAmount));

  return {
    orderType,
    subtotal,
    parcelCharge,
    extraCharge,
    extraChargeLabel,
    discountType: discount?.type === 'percent' ? 'percent' : 'flat',
    discountValue: rawValue,
    discountAmount,
    total,
  };
}

/**
 * Resolves cash/UPI breakdown and change due for a bill payment.
 */
export function computePaymentSplit({ total, method = 'cash', cashReceived = null, upiAmount = null }) {
  const billTotal = roundMoney(Math.max(0, Number(total) || 0));

  if (method === 'upi') {
    return {
      valid: true,
      method: 'upi',
      cashAmount: 0,
      upiAmount: billTotal,
      cashReceived: 0,
      changeDue: 0,
    };
  }

  if (method === 'split') {
    const upi = roundMoney(Math.max(0, Math.min(billTotal, Number(upiAmount) || 0)));
    const remainingCash = roundMoney(billTotal - upi);
    const tendered = cashReceived === null || cashReceived === '' ? remainingCash : roundMoney(Number(cashReceived) || 0);
    const valid = tendered >= remainingCash;
    return {
      valid,
      method: 'split',
      cashAmount: remainingCash,
      upiAmount: upi,
      cashReceived: tendered,
      changeDue: valid ? roundMoney(tendered - remainingCash) : 0,
    };
  }

  const tendered = cashReceived === null || cashReceived === '' ? billTotal : roundMoney(Number(cashReceived) || 0);
  const valid = tendered >= billTotal;
  return {
    valid,
    method: 'cash',
    cashAmount: billTotal,
    upiAmount: 0,
    cashReceived: tendered,
    changeDue: valid ? roundMoney(tendered - billTotal) : 0,
  };
}

/**
 * Aggregates paid & void orders for a given dateKey (or all orders if dateKey is null/empty).
 */
export function summarizeOrders(orders, dateKey = null, cutoffHour = 6) {
  const scoped = dateKey
    ? (orders || []).filter((o) => getOrderBusinessDateKey(o, cutoffHour) === dateKey)
    : (orders || []);
  const paidOrders = scoped.filter((o) => o.status !== 'void');
  const voidOrders = scoped.filter((o) => o.status === 'void');

  let totalSales = 0;
  let cashTotal = 0;
  let upiTotal = 0;
  let discountTotal = 0;
  let parcelChargeTotal = 0;
  let extraChargeTotal = 0;
  let dineInCount = 0;
  let dineInSales = 0;
  let parcelCount = 0;
  let parcelSales = 0;
  let itemsSoldCount = 0;

  const itemMap = new Map();
  const categoryMap = new Map();

  for (const order of paidOrders) {
    const orderTotal = Number(order.total || 0);
    totalSales = roundMoney(totalSales + orderTotal);
    cashTotal = roundMoney(cashTotal + Number(order.cashAmount || 0));
    upiTotal = roundMoney(upiTotal + Number(order.upiAmount || 0));
    discountTotal = roundMoney(discountTotal + Number(order.discountAmount || 0));
    parcelChargeTotal = roundMoney(parcelChargeTotal + Number(order.parcelCharge || 0));
    extraChargeTotal = roundMoney(extraChargeTotal + Number(order.extraCharge || 0));

    if (order.orderType === 'parcel') {
      parcelCount += 1;
      parcelSales = roundMoney(parcelSales + orderTotal);
    } else {
      dineInCount += 1;
      dineInSales = roundMoney(dineInSales + orderTotal);
    }

    for (const line of order.items || []) {
      const qty = Number(line.qty || 0);
      const revenue = Number(line.lineTotal || 0);
      itemsSoldCount += qty;

      const label = line.variantName ? `${line.name} (${line.variantName})` : line.name;
      const existingItem = itemMap.get(label) || { name: label, qty: 0, revenue: 0 };
      existingItem.qty += qty;
      existingItem.revenue = roundMoney(existingItem.revenue + revenue);
      itemMap.set(label, existingItem);

      const cat = line.category || 'General';
      const existingCat = categoryMap.get(cat) || { category: cat, qty: 0, revenue: 0 };
      existingCat.qty += qty;
      existingCat.revenue = roundMoney(existingCat.revenue + revenue);
      categoryMap.set(cat, existingCat);
    }
  }

  const orderCount = paidOrders.length;
  const avgOrderValue = orderCount > 0 ? roundMoney(totalSales / orderCount) : 0;

  const topItems = Array.from(itemMap.values()).sort((a, b) => b.qty - a.qty || b.revenue - a.revenue);
  const categoryBreakdown = Array.from(categoryMap.values()).sort((a, b) => b.revenue - a.revenue);

  return {
    dateKey: dateKey || 'all',
    orderCount,
    voidCount: voidOrders.length,
    itemsSoldCount,
    totalSales,
    cashTotal,
    upiTotal,
    discountTotal,
    parcelChargeTotal,
    extraChargeTotal,
    dineInCount,
    dineInSales,
    parcelCount,
    parcelSales,
    avgOrderValue,
    topItems,
    categoryBreakdown,
  };
}
