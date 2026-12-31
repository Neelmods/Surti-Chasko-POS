import { formatBillNumber, formatMoney, formatTime } from '../export.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getMethodPill(order) {
  if (order.status === 'void') return '<span class="pill pill-void">VOID</span>';
  if (order.paymentMethod === 'upi') return '<span class="pill pill-upi">UPI / QR</span>';
  if (order.paymentMethod === 'split') return '<span class="pill pill-split">SPLIT</span>';
  return '<span class="pill pill-cash">CASH</span>';
}

export function renderBillsView(container, state, actions) {
  const currency = state.settings.currency || '₹';
  const dateFilter = state.billsDateFilter;
  const methodFilter = state.billsMethodFilter || 'all';

  const scoped = state.orders.filter((o) => {
    const matchDate = !dateFilter || o.dateKey === dateFilter;
    const matchMethod =
      methodFilter === 'all' ||
      (methodFilter === 'void' ? o.status === 'void' : o.status !== 'void' && o.paymentMethod === methodFilter);
    return matchDate && matchMethod;
  });

  container.innerHTML = `
    <div class="card">
      <div class="section-header">
        <h2 class="section-title">Order Bills</h2>
        <input
          id="bills-date-input"
          class="input"
          style="width: auto; min-height: 38px; padding: 6px 10px;"
          type="date"
          value="${escapeHtml(dateFilter)}"
        />
      </div>
      <div class="chips-scroll" style="margin-bottom: 0; padding-bottom: 2px;">
        ${['all', 'cash', 'upi', 'split', 'void']
          .map(
            (m) => `
            <button class="chip ${methodFilter === m ? 'active' : ''}" data-bill-filter="${m}" type="button">
              ${m === 'all' ? 'All' : m.toUpperCase()}
            </button>`
          )
          .join('')}
      </div>
    </div>

    ${
      scoped.length === 0
        ? `<div class="empty-state">
            <div class="empty-state-icon">📋</div>
            <div>No bills recorded for this selection.</div>
          </div>`
        : `<div class="card" style="padding: 4px 14px;">
            ${scoped
              .map((order) => {
                const itemCount = (order.items || []).reduce((s, l) => s + Number(l.qty || 0), 0);
                const preview = (order.items || [])
                  .slice(0, 2)
                  .map((l) => `${l.qty}× ${l.name}`)
                  .join(', ');
                const extra = (order.items || []).length > 2 ? ` +${order.items.length - 2} more` : '';
                return `
                  <div class="list-row" data-order-id="${escapeHtml(order.id)}" style="cursor: pointer;">
                    <div style="min-width: 0;">
                      <div style="display: flex; align-items: center; gap: 8px;">
                        <strong>${escapeHtml(formatBillNumber(order.billNumber))}</strong>
                        ${getMethodPill(order)}
                        <span style="font-size: 12px; color: var(--ink-soft);">${escapeHtml(
                          formatTime(order.createdAt)
                        )}</span>
                      </div>
                      <div style="font-size: 13px; color: var(--ink-muted); margin-top: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                        ${escapeHtml(preview + extra)} (${itemCount} items)
                      </div>
                    </div>
                    <div style="text-align: right; flex-shrink: 0;">
                      <div style="font-size: 16px; font-weight: 800; ${
                        order.status === 'void' ? 'text-decoration: line-through; color: var(--ink-soft);' : ''
                      }">
                        ${escapeHtml(formatMoney(order.total, currency))}
                      </div>
                      <div style="font-size: 11px; color: var(--primary-dark); font-weight: 700;">View Bill →</div>
                    </div>
                  </div>`;
              })
              .join('')}
          </div>`
    }
  `;

  container.querySelector('#bills-date-input')?.addEventListener('change', (e) => {
    actions.setBillsDateFilter(e.target.value);
  });

  container.querySelectorAll('[data-bill-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      actions.setBillsMethodFilter(btn.getAttribute('data-bill-filter'));
    });
  });

  container.querySelectorAll('[data-order-id]').forEach((row) => {
    row.addEventListener('click', () => {
      actions.openOrderReceipt(row.getAttribute('data-order-id'));
    });
  });
}
