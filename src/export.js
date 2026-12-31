/**
 * Formatting, receipt text, CSV export, and JSON backup utilities.
 */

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

/**
 * Generates an RFC-4180 CSV string for the given orders.
 */
export function ordersToCsv(orders, currency = '₹') {
  const headers = [
    'Bill Number',
    'Date',
    'Time',
    'Status',
    'Payment Method',
    'Cash Amount',
    'UPI Amount',
    'Subtotal',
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

    return [
      formatBillNumber(order.billNumber),
      order.dateKey,
      formatTime(order.createdAt),
      order.status || 'paid',
      String(order.paymentMethod || 'cash').toUpperCase(),
      Number(order.cashAmount || 0).toFixed(2),
      Number(order.upiAmount || 0).toFixed(2),
      Number(order.subtotal || 0).toFixed(2),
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
  const lines = [
    `${stallName}`,
    `Bill ${formatBillNumber(order.billNumber)} • ${order.dateKey} ${formatTime(order.createdAt)}`,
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
  if (Number(order.discountAmount) > 0) {
    lines.push(`Subtotal: ${formatMoney(order.subtotal, currency)}`);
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
