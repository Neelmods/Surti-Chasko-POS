import { formatCutoffHour, formatMoney } from '../export.js';
import { normalizeCutoffHour, summarizeOrders } from '../pricing.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderSummaryView(container, state, actions) {
  const currency = state.settings.currency || '₹';
  const cutoffHour = normalizeCutoffHour(state.settings.dayCutoffHour);
  const scopeDate = state.summaryAllTime ? null : state.summaryDate;
  const summary = summarizeOrders(state.orders, scopeDate, cutoffHour);

  const cashPct = summary.totalSales > 0 ? Math.round((summary.cashTotal / summary.totalSales) * 100) : 0;
  const upiPct = summary.totalSales > 0 ? 100 - cashPct : 0;

  container.innerHTML = `
    <div class="card">
      <div class="section-header" style="margin-bottom: 8px;">
        <div>
          <h2 class="section-title">Sales Summary</h2>
          ${
            !state.summaryAllTime && cutoffHour > 0
              ? `<div style="font-size: 11px; color: var(--ink-soft);">Includes orders up to ${escapeHtml(
                  formatCutoffHour(cutoffHour)
                )} next morning</div>`
              : ''
          }
        </div>
        <button id="toggle-alltime-btn" class="chip ${state.summaryAllTime ? 'active' : ''}" type="button">
          ${state.summaryAllTime ? 'All Time' : 'Single Day'}
        </button>
      </div>
      ${
        !state.summaryAllTime
          ? `<input id="summary-date-input" class="input" type="date" value="${escapeHtml(state.summaryDate)}" />`
          : `<div style="font-size: 13px; color: var(--ink-soft);">Showing totals across all recorded dates.</div>`
      }
    </div>

    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Total Sales</div>
        <div class="kpi-value" style="color: var(--primary-dark);">${escapeHtml(formatMoney(summary.totalSales, currency))}</div>
        <div class="kpi-sub">${summary.orderCount} paid bills${summary.voidCount ? ` • ${summary.voidCount} void` : ''}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Avg Bill Value</div>
        <div class="kpi-value">${escapeHtml(formatMoney(summary.avgOrderValue, currency))}</div>
        <div class="kpi-sub">${summary.itemsSoldCount} items sold</div>
      </div>
    </div>

    <div class="card">
      <div class="section-header">
        <h3 class="section-title">Cash vs UPI / QR</h3>
        ${
          summary.discountTotal > 0
            ? `<span style="font-size: 12px; color: var(--ink-soft);">Discounts: ${escapeHtml(
                formatMoney(summary.discountTotal, currency)
              )}</span>`
            : ''
        }
      </div>
      <div class="split-bar">
        <div class="split-cash" style="width: ${cashPct}%;"></div>
        <div class="split-upi" style="width: ${upiPct}%;"></div>
      </div>
      <div style="display: flex; justify-content: space-between; font-size: 14px; font-weight: 700;">
        <span style="color: var(--cash);">💵 Cash: ${escapeHtml(formatMoney(summary.cashTotal, currency))} (${cashPct}%)</span>
        <span style="color: var(--upi);">📱 UPI: ${escapeHtml(formatMoney(summary.upiTotal, currency))} (${upiPct}%)</span>
      </div>
    </div>

    <div class="card">
      <div class="section-header" style="margin-bottom: 8px;">
        <h3 class="section-title">Dine-In vs Parcel</h3>
        ${
          summary.parcelChargeTotal > 0 || summary.extraChargeTotal > 0
            ? `<span style="font-size: 12px; color: var(--ink-soft);">
                Charges: ${escapeHtml(formatMoney(summary.parcelChargeTotal + summary.extraChargeTotal, currency))}
              </span>`
            : ''
        }
      </div>
      <div class="form-row-2">
        <div style="background: #f0f9ff; padding: 10px 12px; border-radius: 10px;">
          <div style="font-size: 12px; font-weight: 700; color: #0369a1;">🍽️ Dine-In (${summary.dineInCount})</div>
          <div style="font-size: 17px; font-weight: 800; margin-top: 2px;">${escapeHtml(formatMoney(summary.dineInSales, currency))}</div>
        </div>
        <div style="background: #fffbeb; padding: 10px 12px; border-radius: 10px;">
          <div style="font-size: 12px; font-weight: 700; color: #b45309;">📦 Parcel (${summary.parcelCount})</div>
          <div style="font-size: 17px; font-weight: 800; margin-top: 2px;">${escapeHtml(formatMoney(summary.parcelSales, currency))}</div>
        </div>
      </div>
      ${
        summary.parcelChargeTotal > 0 || summary.extraChargeTotal > 0
          ? `<div style="display: flex; justify-content: space-between; font-size: 12px; color: var(--ink-muted); margin-top: 8px;">
              <span>Parcel Charges: ${escapeHtml(formatMoney(summary.parcelChargeTotal, currency))}</span>
              <span>Extra Charges: ${escapeHtml(formatMoney(summary.extraChargeTotal, currency))}</span>
            </div>`
          : ''
      }
    </div>

    <div class="card">
      <h3 class="section-title" style="margin-bottom: 8px;">Top Selling Items</h3>
      ${
        summary.topItems.length === 0
          ? `<div style="font-size: 13px; color: var(--ink-soft);">No items sold in this period yet.</div>`
          : summary.topItems
              .slice(0, 8)
              .map(
                (item, idx) => `
                <div class="list-row" style="padding: 8px 0;">
                  <div>
                    <span style="font-size: 12px; color: var(--ink-soft); font-weight: 700;">#${idx + 1}</span>
                    <strong style="margin-left: 6px;">${escapeHtml(item.name)}</strong>
                  </div>
                  <div style="text-align: right;">
                    <strong>${item.qty} sold</strong>
                    <div style="font-size: 12px; color: var(--ink-soft);">${escapeHtml(
                      formatMoney(item.revenue, currency)
                    )}</div>
                  </div>
                </div>`
              )
              .join('')
      }
    </div>

    <div class="card">
      <h3 class="section-title" style="margin-bottom: 10px;">Export &amp; Offline Backup</h3>
      <div style="display: grid; gap: 8px;">
        <button id="export-csv-btn" class="btn btn-primary btn-block" type="button">
          Export Orders CSV (${state.summaryAllTime ? 'All' : escapeHtml(state.summaryDate)})
        </button>
        <div class="form-row-2">
          <button id="export-json-btn" class="btn btn-secondary" type="button">Download JSON Backup</button>
          <label class="btn btn-secondary" style="margin: 0;">
            Restore JSON
            <input id="import-json-input" type="file" accept=".json,application/json" class="hidden" />
          </label>
        </div>
      </div>
    </div>
  `;

  container.querySelector('#toggle-alltime-btn')?.addEventListener('click', () => {
    actions.toggleSummaryAllTime();
  });

  container.querySelector('#summary-date-input')?.addEventListener('change', (e) => {
    actions.setSummaryDate(e.target.value);
  });

  container.querySelector('#export-csv-btn')?.addEventListener('click', () => {
    actions.exportCsv(scopeDate);
  });

  container.querySelector('#export-json-btn')?.addEventListener('click', () => {
    actions.exportJsonBackup();
  });

  container.querySelector('#import-json-input')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) actions.importJsonBackup(file);
  });
}
