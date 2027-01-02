/**
 * Formatting, receipt text, CSV export, and JSON backup utilities.
 */
import { getLocalDateKey, getOrderBusinessDateKey } from './pricing.js';

export function formatCutoffHour(hour) {
  const h = Number(hour ?? 6);
  if (h === 0) return '12:00 AM (Midnight)';
  return `${h}:00 AM`;
}

export function formatMoney(amount, currency = '₹') {
  const num = Number(amount || 0);
  const fixed = Number.isInteger(num) ? String(num) : num.toFixed(2);
  return `${currency}${fixed}`;
}

export function formatTime(isoString) {
  const d = new Date(isoString);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatBillNumber(num) {
  return `#${String(num || 0).padStart(3, '0')}`;
}

function escapeCsvCell(value) {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function formatOrderTypeLabel(orderType) {
  return orderType === 'parcel' ? 'Parcel' : 'Dine-In';
}

/**
 * Generates an RFC-4180 CSV string for the given orders.
 */
export function ordersToCsv(orders, currency = '₹', cutoffHour = 6) {
  const headers = [
    'Bill Number',
    'Shift Date',
    'Calendar Date',
    'Time',
    'Order Type',
    'Status',
    'Payment Method',
    'Cash Amount',
    'UPI Amount',
    'Subtotal',
    'Parcel Charge',
    'Extra Charge',
    'Discount',
    'Total',
    'Currency',
    'Items',
  ];

  const rows = (orders || []).map((order) => {
    const itemsSummary = (order.items || [])
      .map((line) => {
        const variant = line.variantName ? ` (${line.variantName})` : '';
        const addons = line.addons?.length ? ` + ${line.addons.map((a) => a.name).join(', ')}` : '';
        return `${line.qty}x ${line.name}${variant}${addons}`;
      })
      .join(' | ');

    const shiftDate = getOrderBusinessDateKey(order, cutoffHour);
    const calendarDate = order.createdAt ? getLocalDateKey(new Date(order.createdAt)) : order.dateKey;

    return [
      formatBillNumber(order.billNumber),
      shiftDate,
      calendarDate,
      formatTime(order.createdAt),
      formatOrderTypeLabel(order.orderType),
      order.status || 'paid',
      String(order.paymentMethod || 'cash').toUpperCase(),
      Number(order.cashAmount || 0).toFixed(2),
      Number(order.upiAmount || 0).toFixed(2),
      Number(order.subtotal || 0).toFixed(2),
      Number(order.parcelCharge || 0).toFixed(2),
      Number(order.extraCharge || 0).toFixed(2),
      Number(order.discountAmount || 0).toFixed(2),
      Number(order.total || 0).toFixed(2),
      currency,
      itemsSummary,
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  return [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
}

/**
 * Formats a plain-text itemized bill suitable for copying or sharing.
 */
export function formatBillText(order, settings = {}) {
  const stallName = settings.stallName || 'My Food Stall';
  const currency = settings.currency || '₹';
  const orderTypeLabel = formatOrderTypeLabel(order.orderType);
  const lines = [
    `${stallName}`,
    `Bill ${formatBillNumber(order.billNumber)} (${orderTypeLabel}) • ${order.dateKey} ${formatTime(order.createdAt)}`,
    '--------------------------------',
  ];

  for (const item of order.items || []) {
    const variant = item.variantName ? ` (${item.variantName})` : '';
    lines.push(`${item.qty}x ${item.name}${variant} - ${formatMoney(item.lineTotal, currency)}`);
    if (item.addons?.length) {
      lines.push(`   + ${item.addons.map((a) => a.name).join(', ')}`);
    }
    if (item.note) {
      lines.push(`   Note: ${item.note}`);
    }
  }

  lines.push('--------------------------------');
  const hasAdjustments =
    Number(order.parcelCharge) > 0 || Number(order.extraCharge) > 0 || Number(order.discountAmount) > 0;
  if (hasAdjustments) {
    lines.push(`Subtotal: ${formatMoney(order.subtotal, currency)}`);
  }
  if (Number(order.parcelCharge) > 0) {
    lines.push(`Parcel Charge: +${formatMoney(order.parcelCharge, currency)}`);
  }
  if (Number(order.extraCharge) > 0) {
    lines.push(`${order.extraChargeLabel || 'Extra Charges'}: +${formatMoney(order.extraCharge, currency)}`);
  }
  if (Number(order.discountAmount) > 0) {
    lines.push(`Discount: -${formatMoney(order.discountAmount, currency)}`);
  }
  lines.push(`TOTAL: ${formatMoney(order.total, currency)}`);
  lines.push(`Paid via: ${String(order.paymentMethod || 'cash').toUpperCase()}`);
  if (order.status === 'void') {
    lines.push('*** VOIDED BILL ***');
  }
  lines.push('Thank you! Visit again.');

  return lines.join('\n');
}

export function buildBackupPayload({ menu, orders, settings }) {
  return {
    app: 'foodstall-pos',
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: settings || {},
    menu: Array.isArray(menu) ? menu : [],
    orders: Array.isArray(orders) ? orders : [],
  };
}

export function parseBackupPayload(jsonText) {
  const parsed = JSON.parse(jsonText);
  if (!parsed || parsed.app !== 'foodstall-pos' || !Array.isArray(parsed.menu) || !Array.isArray(parsed.orders)) {
    throw new Error('Invalid FoodStall POS backup file.');
  }
  return {
    settings: parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : {},
    menu: parsed.menu,
    orders: parsed.orders,
  };
}
