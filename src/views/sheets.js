import { formatBillNumber, formatBillText, formatCutoffHour, formatMoney, formatTime } from '../export.js';
import { buildCartLine, computePaymentSplit, computeTotals } from '../pricing.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function uid(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Sheet 1: Variant & Add-on Picker
 */
export function renderItemCustomizeSheet(container, item, currency, { onAdd, onClose }) {
  const variants = Array.isArray(item.variants) ? item.variants : [];
  const addons = Array.isArray(item.addons) ? item.addons : [];

  let selectedVariantId = variants.length > 0 ? variants[0].id : null;
  const selectedAddons = new Set();
  let qty = 1;
  let note = '';

  function draw() {
    const previewLine = buildCartLine(item, {
      variantId: selectedVariantId,
      addonIds: Array.from(selectedAddons),
      qty,
      note,
    });

    container.innerHTML = `
      <div class="sheet-header">
        <div>
          <h3 class="sheet-title">${escapeHtml(item.name)}</h3>
          <div style="font-size: 12px; color: var(--ink-soft);">${escapeHtml(item.category || 'General')}</div>
        </div>
        <button class="close-btn" id="sheet-close-btn" type="button" aria-label="Close">×</button>
      </div>

      ${
        variants.length > 0
          ? `<div class="option-group">
              <span class="option-label">Choose Size / Variant</span>
              <div class="option-grid">
                ${variants
                  .map(
                    (v) => `
                    <button
                      type="button"
                      class="option-pill ${selectedVariantId === v.id ? 'selected' : ''}"
                      data-variant-id="${escapeHtml(v.id)}"
                    >
                      <span>${escapeHtml(v.name)}</span>
                      <strong>${escapeHtml(formatMoney(v.price, currency))}</strong>
                    </button>`
                  )
                  .join('')}
              </div>
            </div>`
          : ''
      }

      ${
        addons.length > 0
          ? `<div class="option-group">
              <span class="option-label">Add-ons (Optional)</span>
              <div class="option-grid">
                ${addons
                  .map(
                    (a) => `
                    <button
                      type="button"
                      class="option-pill ${selectedAddons.has(a.id) ? 'selected' : ''}"
                      data-addon-id="${escapeHtml(a.id)}"
                    >
                      <span>${escapeHtml(a.name)}</span>
                      <strong>+${escapeHtml(formatMoney(a.price, currency))}</strong>
                    </button>`
                  )
                  .join('')}
              </div>
            </div>`
          : ''
      }

      <div class="form-field">
        <label class="option-label" for="custom-note-input">Kitchen Note (Optional)</label>
        <input
          id="custom-note-input"
          class="input"
          type="text"
          placeholder="e.g. Less spicy, no onion..."
          value="${escapeHtml(note)}"
        />
      </div>

      <div style="display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 14px;">
        <div class="stepper">
          <button class="stepper-btn" id="cust-qty-dec" type="button">−</button>
          <span class="stepper-val">${qty}</span>
          <button class="stepper-btn" id="cust-qty-inc" type="button">+</button>
        </div>
        <button id="cust-add-btn" class="btn btn-primary" style="flex: 1;" type="button">
          Add to Bill • ${escapeHtml(formatMoney(previewLine.lineTotal, currency))}
        </button>
      </div>
    `;

    container.querySelector('#sheet-close-btn')?.addEventListener('click', onClose);
    container.querySelectorAll('[data-variant-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedVariantId = btn.getAttribute('data-variant-id');
        draw();
      });
    });
    container.querySelectorAll('[data-addon-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-addon-id');
        if (selectedAddons.has(id)) selectedAddons.delete(id);
        else selectedAddons.add(id);
        draw();
      });
    });
    container.querySelector('#custom-note-input')?.addEventListener('input', (e) => {
      note = e.target.value;
    });
    container.querySelector('#cust-qty-dec')?.addEventListener('click', () => {
      if (qty > 1) {
        qty -= 1;
        draw();
      }
    });
    container.querySelector('#cust-qty-inc')?.addEventListener('click', () => {
      qty += 1;
      draw();
    });
    container.querySelector('#cust-add-btn')?.addEventListener('click', () => {
      onAdd(previewLine);
    });
  }

  draw();
}

/**
 * Sheet 2: Itemized Bill & Checkout Payment Sheet
 */
export function renderCheckoutSheet(
  container,
  state,
  { onUpdateQty, onClearCart, onSetDiscount, onSetOrderType, onSetCharges, onCompleteOrder, onClose }
) {
  const currency = state.settings.currency || '₹';
  let paymentMethod = 'cash';
  let cashReceived = '';
  let splitUpi = '';
  let showDiscount = state.discount.value > 0;
  let showExtraCharge = Number(state.extraCharge || 0) > 0;

  function currentChargeOpts() {
    return {
      orderType: state.orderType,
      parcelCharge: state.parcelCharge,
      extraCharge: state.extraCharge,
      extraChargeLabel: state.extraChargeLabel,
    };
  }

  function draw() {
    const totals = computeTotals(state.cart, state.discount, currentChargeOpts());
    const payment = computePaymentSplit({
      total: totals.total,
      method: paymentMethod,
      cashReceived,
      upiAmount: splitUpi,
    });

    const quickAmounts = Array.from(
      new Set([
        totals.total,
        Math.ceil(totals.total / 50) * 50,
        Math.ceil(totals.total / 100) * 100,
        200,
        500,
      ])
    )
      .filter((amt) => amt >= totals.total && amt > 0)
      .sort((a, b) => a - b)
      .slice(0, 4);

    container.innerHTML = `
      <div class="sheet-header">
        <div>
          <h3 class="sheet-title">Itemized Bill</h3>
          <div style="font-size: 12px; color: var(--ink-soft);">${escapeHtml(state.settings.stallName || 'My Food Stall')}</div>
        </div>
        <div style="display: flex; align-items: center; gap: 8px;">
          <button class="btn btn-danger btn-sm" id="clear-bill-btn" type="button">Clear</button>
          <button class="close-btn" id="sheet-close-btn" type="button" aria-label="Close">×</button>
        </div>
      </div>

      ${
        state.cart.length === 0
          ? `<div class="empty-state">Your bill is empty. Add items from the menu.</div>`
          : `
            <div class="order-type-bar" style="margin-bottom: 12px;">
              <button
                type="button"
                class="order-type-btn ${state.orderType !== 'parcel' ? 'active' : ''}"
                data-checkout-order-type="dine_in"
              >
                🍽️ Dine-In
              </button>
              <button
                type="button"
                class="order-type-btn ${state.orderType === 'parcel' ? 'active' : ''}"
                data-checkout-order-type="parcel"
              >
                📦 Parcel
              </button>
            </div>

            <div class="receipt-box">
              ${state.cart
                .map(
                  (line) => `
                  <div class="receipt-line">
                    <div style="min-width: 0; flex: 1;">
                      <div style="font-weight: 700;">
                        ${escapeHtml(line.name)}${line.variantName ? ` (${escapeHtml(line.variantName)})` : ''}
                      </div>
                      ${
                        line.addons?.length
                          ? `<div style="font-size: 12px; color: var(--ink-muted);">+ ${escapeHtml(
                              line.addons.map((a) => a.name).join(', ')
                            )}</div>`
                          : ''
                      }
                      ${line.note ? `<div style="font-size: 12px; color: var(--primary-dark);">Note: ${escapeHtml(line.note)}</div>` : ''}
                      <div style="font-size: 12px; color: var(--ink-soft); margin-top: 2px;">
                        ${escapeHtml(formatMoney(line.unitPrice, currency))} × ${line.qty}
                      </div>
                    </div>
                    <div style="display: flex; flex-direction: column; align-items: flex-end; gap: 6px;">
                      <strong>${escapeHtml(formatMoney(line.lineTotal, currency))}</strong>
                      <div class="stepper">
                        <button class="stepper-btn" data-line-dec="${escapeHtml(line.lineKey)}" type="button">−</button>
                        <span class="stepper-val">${line.qty}</span>
                        <button class="stepper-btn" data-line-inc="${escapeHtml(line.lineKey)}" type="button">+</button>
                      </div>
                    </div>
                  </div>`
                )
                .join('')}

              <div style="margin-top: 10px; display: flex; justify-content: space-between; align-items: center;">
                <span style="font-size: 13px; color: var(--ink-muted);">Subtotal</span>
                <strong>${escapeHtml(formatMoney(totals.subtotal, currency))}</strong>
              </div>

              ${
                totals.parcelCharge > 0
                  ? `<div style="margin-top: 4px; display: flex; justify-content: space-between; align-items: center;">
                      <span style="font-size: 13px; color: var(--ink-muted);">Parcel Charges</span>
                      <strong>+${escapeHtml(formatMoney(totals.parcelCharge, currency))}</strong>
                    </div>`
                  : ''
              }

              ${
                totals.extraCharge > 0
                  ? `<div style="margin-top: 4px; display: flex; justify-content: space-between; align-items: center;">
                      <span style="font-size: 13px; color: var(--ink-muted);">${escapeHtml(totals.extraChargeLabel)}</span>
                      <strong>+${escapeHtml(formatMoney(totals.extraCharge, currency))}</strong>
                    </div>`
                  : ''
              }

              ${
                totals.discountAmount > 0
                  ? `<div style="margin-top: 4px; display: flex; justify-content: space-between; align-items: center; color: var(--cash);">
                      <span style="font-size: 13px;">Discount (${
                        totals.discountType === 'percent' ? `${totals.discountValue}%` : formatMoney(totals.discountValue, currency)
                      })</span>
                      <strong>−${escapeHtml(formatMoney(totals.discountAmount, currency))}</strong>
                    </div>`
                  : ''
              }

              <div class="receipt-total-row">
                <span>Grand Total</span>
                <span>${escapeHtml(formatMoney(totals.total, currency))}</span>
              </div>
            </div>

            ${
              state.orderType === 'parcel'
                ? `<div class="form-field" style="display: flex; align-items: center; justify-content: space-between; gap: 10px; background: var(--surface-muted); padding: 8px 12px; border-radius: 10px;">
                    <label class="option-label" for="parcel-charge-input" style="margin: 0;">📦 Parcel Charges (${escapeHtml(currency)})</label>
                    <input
                      id="parcel-charge-input"
                      class="input"
                      style="width: 110px; min-height: 38px;"
                      type="number"
                      min="0"
                      step="any"
                      placeholder="0"
                      value="${state.parcelCharge || ''}"
                    />
                  </div>`
                : ''
            }

            <div style="margin-bottom: 12px;">
              <div style="display: flex; flex-wrap: wrap; gap: 8px;">
                <button id="toggle-extra-btn" class="btn btn-secondary btn-sm" type="button">
                  ${showExtraCharge ? 'Hide Extra Charge' : '+ Extra Charges'}
                </button>
                <button id="toggle-discount-btn" class="btn btn-secondary btn-sm" type="button">
                  ${showDiscount ? 'Hide Discount' : '+ Add Discount'}
                </button>
              </div>
              ${
                showExtraCharge
                  ? `<div style="display: grid; grid-template-columns: 1fr 110px; gap: 8px; margin-top: 8px;">
                      <input
                        id="extra-label-input"
                        class="input"
                        type="text"
                        placeholder="Label (e.g. Container, Delivery)"
                        value="${escapeHtml(state.extraChargeLabel)}"
                      />
                      <input
                        id="extra-val-input"
                        class="input"
                        type="number"
                        min="0"
                        step="any"
                        placeholder="0"
                        value="${state.extraCharge || ''}"
                      />
                    </div>`
                  : ''
              }
              ${
                showDiscount
                  ? `<div style="display: flex; gap: 8px; margin-top: 8px;">
                      <select id="discount-type-select" class="input" style="width: 110px;">
                        <option value="flat" ${state.discount.type === 'flat' ? 'selected' : ''}>Flat (${escapeHtml(currency)})</option>
                        <option value="percent" ${state.discount.type === 'percent' ? 'selected' : ''}>Percent (%)</option>
                      </select>
                      <input
                        id="discount-val-input"
                        class="input"
                        type="number"
                        min="0"
                        step="any"
                        placeholder="0"
                        value="${state.discount.value || ''}"
                      />
                    </div>`
                  : ''
              }
            </div>

            <div class="option-group">
              <span class="option-label">Payment Mode</span>
              <div class="pay-tabs">
                <button class="pay-tab ${paymentMethod === 'cash' ? 'active' : ''}" data-method="cash" type="button">💵 Cash</button>
                <button class="pay-tab ${paymentMethod === 'upi' ? 'active' : ''}" data-method="upi" type="button">📱 UPI / QR</button>
                <button class="pay-tab ${paymentMethod === 'split' ? 'active' : ''}" data-method="split" type="button">⚖️ Split</button>
              </div>

              ${
                paymentMethod === 'cash'
                  ? `<div>
                      <div class="option-grid" style="margin-bottom: 8px;">
                        ${quickAmounts
                          .map(
                            (amt) => `
                            <button class="option-pill ${Number(cashReceived) === amt ? 'selected' : ''}" data-quick-cash="${amt}" type="button">
                              ${amt === totals.total ? `Exact (${formatMoney(amt, currency)})` : formatMoney(amt, currency)}
                            </button>`
                          )
                          .join('')}
                      </div>
                      <div class="form-row-2">
                        <div>
                          <label class="option-label" for="cash-received-input">Cash Received</label>
                          <input
                            id="cash-received-input"
                            class="input"
                            type="number"
                            min="0"
                            step="any"
                            placeholder="${totals.total}"
                            value="${escapeHtml(cashReceived)}"
                          />
                        </div>
                        <div class="card" style="margin: 0; padding: 8px 12px; display: flex; flex-direction: column; justify-content: center;">
                          <span style="font-size: 11px; color: var(--ink-soft); font-weight: 600;">Change to Return</span>
                          <strong style="font-size: 18px; color: ${payment.valid ? 'var(--cash)' : 'var(--danger)'};">
                            ${payment.valid ? escapeHtml(formatMoney(payment.changeDue, currency)) : 'Short!'}
                          </strong>
                        </div>
                      </div>
                    </div>`
                  : ''
              }

              ${
                paymentMethod === 'upi'
                  ? `<div class="card" style="margin: 0; text-align: center; background: var(--upi-soft); border-color: #c7d2fe;">
                      <div style="font-weight: 700; color: var(--upi);">Collect ${escapeHtml(formatMoney(totals.total, currency))} via UPI / QR</div>
                      ${
                        state.settings.upiId
                          ? `<div style="font-size: 13px; margin-top: 4px;">UPI ID: <strong>${escapeHtml(state.settings.upiId)}</strong></div>`
                          : `<div style="font-size: 12px; color: var(--ink-muted); margin-top: 4px;">Tip: Add your UPI ID or QR image in Menu → Settings.</div>`
                      }
                      ${
                        state.settings.upiQrDataUrl
                          ? `<img class="upi-qr-preview" src="${state.settings.upiQrDataUrl}" alt="Stall UPI QR Code" />`
                          : ''
                      }
                    </div>`
                  : ''
              }

              ${
                paymentMethod === 'split'
                  ? `<div class="form-row-2">
                      <div>
                        <label class="option-label" for="split-upi-input">UPI Amount (${escapeHtml(currency)})</label>
                        <input
                          id="split-upi-input"
                          class="input"
                          type="number"
                          min="0"
                          max="${totals.total}"
                          step="any"
                          placeholder="0"
                          value="${escapeHtml(splitUpi)}"
                        />
                      </div>
                      <div class="card" style="margin: 0; padding: 8px 12px; display: flex; flex-direction: column; justify-content: center;">
                        <span style="font-size: 11px; color: var(--ink-soft); font-weight: 600;">Remaining Cash</span>
                        <strong style="font-size: 18px; color: var(--cash);">${escapeHtml(formatMoney(payment.cashAmount, currency))}</strong>
                      </div>
                    </div>`
                  : ''
              }
            </div>

            <button
              id="confirm-pay-btn"
              class="btn btn-cash btn-block"
              type="button"
              ${!payment.valid ? 'disabled' : ''}
            >
              Confirm Paid • ${escapeHtml(formatMoney(totals.total, currency))}
            </button>
          `
      }
    `;

    container.querySelector('#sheet-close-btn')?.addEventListener('click', onClose);
    container.querySelector('#clear-bill-btn')?.addEventListener('click', () => {
      onClearCart();
      onClose();
    });

    container.querySelectorAll('[data-line-dec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        onUpdateQty(btn.getAttribute('data-line-dec'), -1);
        draw();
      });
    });

    container.querySelectorAll('[data-line-inc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        onUpdateQty(btn.getAttribute('data-line-inc'), 1);
        draw();
      });
    });

    container.querySelectorAll('[data-checkout-order-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        onSetOrderType(btn.getAttribute('data-checkout-order-type'));
        draw();
      });
    });

    container.querySelector('#parcel-charge-input')?.addEventListener('input', (e) => {
      onSetCharges({ parcelCharge: Math.max(0, Number(e.target.value || 0)) });
      const nextTotals = computeTotals(state.cart, state.discount, currentChargeOpts());
      const btn = container.querySelector('#confirm-pay-btn');
      if (btn) btn.textContent = `Confirm Paid • ${formatMoney(nextTotals.total, currency)}`;
    });
    container.querySelector('#parcel-charge-input')?.addEventListener('blur', () => draw());

    container.querySelector('#toggle-extra-btn')?.addEventListener('click', () => {
      showExtraCharge = !showExtraCharge;
      if (!showExtraCharge) onSetCharges({ extraCharge: 0, extraChargeLabel: '' });
      draw();
    });

    container.querySelector('#extra-label-input')?.addEventListener('input', (e) => {
      onSetCharges({ extraChargeLabel: e.target.value });
    });

    container.querySelector('#extra-val-input')?.addEventListener('input', (e) => {
      onSetCharges({ extraCharge: Math.max(0, Number(e.target.value || 0)) });
      const nextTotals = computeTotals(state.cart, state.discount, currentChargeOpts());
      const btn = container.querySelector('#confirm-pay-btn');
      if (btn) btn.textContent = `Confirm Paid • ${formatMoney(nextTotals.total, currency)}`;
    });
    container.querySelector('#extra-val-input')?.addEventListener('blur', () => draw());

    container.querySelector('#toggle-discount-btn')?.addEventListener('click', () => {
      showDiscount = !showDiscount;
      if (!showDiscount) onSetDiscount({ type: 'flat', value: 0 });
      draw();
    });

    container.querySelector('#discount-type-select')?.addEventListener('change', (e) => {
      onSetDiscount({ type: e.target.value, value: state.discount.value });
      draw();
    });

    container.querySelector('#discount-val-input')?.addEventListener('input', (e) => {
      onSetDiscount({ type: state.discount.type, value: Number(e.target.value || 0) });
      // Update total without stealing input focus
      const nextTotals = computeTotals(state.cart, { type: state.discount.type, value: Number(e.target.value || 0) }, currentChargeOpts());
      const btn = container.querySelector('#confirm-pay-btn');
      if (btn) btn.textContent = `Confirm Paid • ${formatMoney(nextTotals.total, currency)}`;
    });

    container.querySelector('#discount-val-input')?.addEventListener('blur', () => draw());

    container.querySelectorAll('[data-method]').forEach((btn) => {
      btn.addEventListener('click', () => {
        paymentMethod = btn.getAttribute('data-method');
        draw();
      });
    });

    container.querySelectorAll('[data-quick-cash]').forEach((btn) => {
      btn.addEventListener('click', () => {
        cashReceived = btn.getAttribute('data-quick-cash');
        draw();
      });
    });

    container.querySelector('#cash-received-input')?.addEventListener('input', (e) => {
      cashReceived = e.target.value;
      const nextPay = computePaymentSplit({ total: totals.total, method: 'cash', cashReceived });
      const confirmBtn = container.querySelector('#confirm-pay-btn');
      if (confirmBtn) confirmBtn.disabled = !nextPay.valid;
    });

    container.querySelector('#cash-received-input')?.addEventListener('blur', () => draw());

    container.querySelector('#split-upi-input')?.addEventListener('input', (e) => {
      splitUpi = e.target.value;
    });
    container.querySelector('#split-upi-input')?.addEventListener('blur', () => draw());

    container.querySelector('#confirm-pay-btn')?.addEventListener('click', () => {
      const finalTotals = computeTotals(state.cart, state.discount, currentChargeOpts());
      const finalPay = computePaymentSplit({
        total: finalTotals.total,
        method: paymentMethod,
        cashReceived,
        upiAmount: splitUpi,
      });
      if (!finalPay.valid) return;
      onCompleteOrder({ totals: finalTotals, payment: finalPay });
    });
  }

  draw();
}

/**
 * Sheet 3: Paid / Stored Bill Viewer
 */
export function renderReceiptSheet(container, order, settings, { onCopy, onVoid, onClose }) {
  const currency = settings.currency || '₹';
  const isParcel = order.orderType === 'parcel';
  const hasAdjustments =
    Number(order.parcelCharge) > 0 || Number(order.extraCharge) > 0 || Number(order.discountAmount) > 0;

  container.innerHTML = `
    <div class="sheet-header">
      <div>
        <div style="display: flex; align-items: center; gap: 8px;">
          <h3 class="sheet-title">Bill ${escapeHtml(formatBillNumber(order.billNumber))}</h3>
          <span class="pill ${isParcel ? 'pill-parcel' : 'pill-dinein'}">${isParcel ? '📦 Parcel' : '🍽️ Dine-In'}</span>
        </div>
        <div style="font-size: 12px; color: var(--ink-soft);">
          ${escapeHtml(order.dateKey)} • ${escapeHtml(formatTime(order.createdAt))}
          ${order.status === 'void' ? ' • VOIDED' : ''}
        </div>
      </div>
      <button class="close-btn" id="sheet-close-btn" type="button" aria-label="Close">×</button>
    </div>

    <div class="receipt-box">
      <div style="text-align: center; font-weight: 800; margin-bottom: 8px;">
        ${escapeHtml(settings.stallName || 'My Food Stall')}
      </div>
      ${(order.items || [])
        .map(
          (line) => `
          <div class="receipt-line">
            <div>
              <div style="font-weight: 700;">
                ${line.qty}× ${escapeHtml(line.name)}${line.variantName ? ` (${escapeHtml(line.variantName)})` : ''}
              </div>
              ${
                line.addons?.length
                  ? `<div style="font-size: 12px; color: var(--ink-muted);">+ ${escapeHtml(
                      line.addons.map((a) => a.name).join(', ')
                    )}</div>`
                  : ''
              }
              ${line.note ? `<div style="font-size: 12px; color: var(--primary-dark);">Note: ${escapeHtml(line.note)}</div>` : ''}
            </div>
            <strong>${escapeHtml(formatMoney(line.lineTotal, currency))}</strong>
          </div>`
        )
        .join('')}

      ${
        hasAdjustments
          ? `<div style="margin-top: 8px; display: flex; justify-content: space-between; font-size: 13px;">
              <span>Subtotal</span><span>${escapeHtml(formatMoney(order.subtotal, currency))}</span>
            </div>`
          : ''
      }
      ${
        Number(order.parcelCharge) > 0
          ? `<div style="display: flex; justify-content: space-between; font-size: 13px;">
              <span>Parcel Charges</span><span>+${escapeHtml(formatMoney(order.parcelCharge, currency))}</span>
            </div>`
          : ''
      }
      ${
        Number(order.extraCharge) > 0
          ? `<div style="display: flex; justify-content: space-between; font-size: 13px;">
              <span>${escapeHtml(order.extraChargeLabel || 'Extra Charges')}</span><span>+${escapeHtml(
                formatMoney(order.extraCharge, currency)
              )}</span>
            </div>`
          : ''
      }
      ${
        Number(order.discountAmount) > 0
          ? `<div style="display: flex; justify-content: space-between; font-size: 13px; color: var(--cash);">
              <span>Discount</span><span>−${escapeHtml(formatMoney(order.discountAmount, currency))}</span>
            </div>`
          : ''
      }

      <div class="receipt-total-row">
        <span>Total (${escapeHtml(String(order.paymentMethod || 'cash').toUpperCase())})</span>
        <span>${escapeHtml(formatMoney(order.total, currency))}</span>
      </div>

      ${
        order.paymentMethod === 'split'
          ? `<div style="font-size: 12px; color: var(--ink-muted); margin-top: 6px;">
              Cash: ${escapeHtml(formatMoney(order.cashAmount, currency))} • UPI: ${escapeHtml(
                formatMoney(order.upiAmount, currency)
              )}
            </div>`
          : ''
      }
      ${
        order.paymentMethod === 'cash' && Number(order.changeDue) > 0
          ? `<div style="font-size: 12px; color: var(--ink-muted); margin-top: 6px;">
              Cash Given: ${escapeHtml(formatMoney(order.cashReceived, currency))} • Change: ${escapeHtml(
                formatMoney(order.changeDue, currency)
              )}
            </div>`
          : ''
      }
    </div>

    <div style="display: grid; grid-template-columns: ${order.status !== 'void' ? '1fr 1fr' : '1fr'}; gap: 10px;">
      <button id="copy-bill-btn" class="btn btn-secondary" type="button">Copy / Share Bill</button>
      ${
        order.status !== 'void'
          ? `<button id="void-bill-btn" class="btn btn-danger" type="button">Void Bill</button>`
          : ''
      }
    </div>
  `;

  container.querySelector('#sheet-close-btn')?.addEventListener('click', onClose);
  container.querySelector('#copy-bill-btn')?.addEventListener('click', () => {
    onCopy(formatBillText(order, settings));
  });
  container.querySelector('#void-bill-btn')?.addEventListener('click', () => {
    onVoid(order.id);
  });
}

/**
 * Sheet 4: Held Orders Drawer
 */
export function renderHeldOrdersSheet(container, heldOrders, currency, { onResume, onDelete, onClose }) {
  container.innerHTML = `
    <div class="sheet-header">
      <h3 class="sheet-title">Held Orders (${heldOrders.length})</h3>
      <button class="close-btn" id="sheet-close-btn" type="button" aria-label="Close">×</button>
    </div>
    ${
      heldOrders.length === 0
        ? `<div class="empty-state">No held orders right now.</div>`
        : heldOrders
            .map((h) => {
              const totals = computeTotals(h.cart, h.discount, {
                orderType: h.orderType,
                parcelCharge: h.parcelCharge,
                extraCharge: h.extraCharge,
                extraChargeLabel: h.extraChargeLabel,
              });
              const count = h.cart.reduce((s, i) => s + i.qty, 0);
              const modeLabel = h.orderType === 'parcel' ? '📦 Parcel' : '🍽️ Dine-In';
              return `
                <div class="list-row">
                  <div>
                    <strong>${escapeHtml(h.label)}</strong>
                    <span class="pill ${h.orderType === 'parcel' ? 'pill-parcel' : 'pill-dinein'}" style="margin-left: 6px;">${modeLabel}</span>
                    <div style="font-size: 12px; color: var(--ink-soft);">
                      ${count} items • ${escapeHtml(formatMoney(totals.total, currency))} • ${escapeHtml(
                        formatTime(h.heldAt)
                      )}
                    </div>
                  </div>
                  <div style="display: flex; gap: 6px;">
                    <button class="btn btn-primary btn-sm" data-resume-held="${escapeHtml(h.id)}" type="button">Resume</button>
                    <button class="btn btn-danger btn-sm" data-delete-held="${escapeHtml(h.id)}" type="button">Drop</button>
                  </div>
                </div>`;
            })
            .join('')
    }
  `;

  container.querySelector('#sheet-close-btn')?.addEventListener('click', onClose);
  container.querySelectorAll('[data-resume-held]').forEach((btn) => {
    btn.addEventListener('click', () => onResume(btn.getAttribute('data-resume-held')));
  });
  container.querySelectorAll('[data-delete-held]').forEach((btn) => {
    btn.addEventListener('click', () => onDelete(btn.getAttribute('data-delete-held')));
  });
}

/**
 * Sheet 5: Menu Item Editor
 */
export function renderMenuEditorSheet(container, existingItem, currency, { onSave, onDelete, onClose }) {
  const draft = existingItem
    ? structuredClone(existingItem)
    : {
        id: uid('item'),
        name: '',
        category: 'Snacks',
        basePrice: '',
        available: true,
        variants: [],
        addons: [],
        sortOrder: 99,
      };

  function draw() {
    container.innerHTML = `
      <div class="sheet-header">
        <h3 class="sheet-title">${existingItem ? 'Edit Menu Item' : 'Add Menu Item'}</h3>
        <button class="close-btn" id="sheet-close-btn" type="button" aria-label="Close">×</button>
      </div>

      <div class="form-field">
        <label class="option-label" for="edit-item-name">Item Name</label>
        <input id="edit-item-name" class="input" type="text" placeholder="e.g. Cheese Masala Maggi" value="${escapeHtml(draft.name)}" />
      </div>

      <div class="form-row-2 form-field">
        <div>
          <label class="option-label" for="edit-item-cat">Category</label>
          <input id="edit-item-cat" class="input" type="text" placeholder="Snacks" value="${escapeHtml(draft.category)}" />
        </div>
        <div>
          <label class="option-label" for="edit-item-price">Base Price (${escapeHtml(currency)})</label>
          <input id="edit-item-price" class="input" type="number" min="0" step="any" placeholder="50" value="${escapeHtml(draft.basePrice)}" />
        </div>
      </div>

      <div class="card" style="padding: 12px;">
        <div class="section-header">
          <span style="font-size: 13px; font-weight: 700;">Variants (e.g. Half / Full)</span>
          <button id="add-variant-btn" class="btn btn-secondary btn-sm" type="button">+ Variant</button>
        </div>
        ${
          draft.variants.length === 0
            ? '<div style="font-size: 12px; color: var(--ink-soft);">Optional. Leave empty for single-price items.</div>'
            : draft.variants
                .map(
                  (v, idx) => `
                  <div style="display: grid; grid-template-columns: 1fr 90px 36px; gap: 6px; margin-bottom: 6px;">
                    <input class="input" data-var-name="${idx}" type="text" placeholder="Half" value="${escapeHtml(v.name)}" />
                    <input class="input" data-var-price="${idx}" type="number" min="0" step="any" placeholder="60" value="${escapeHtml(v.price)}" />
                    <button class="btn btn-danger btn-sm" data-var-del="${idx}" type="button">×</button>
                  </div>`
                )
                .join('')
        }
      </div>

      <div class="card" style="padding: 12px;">
        <div class="section-header">
          <span style="font-size: 13px; font-weight: 700;">Add-ons (e.g. Extra Cheese)</span>
          <button id="add-addon-btn" class="btn btn-secondary btn-sm" type="button">+ Add-on</button>
        </div>
        ${
          draft.addons.length === 0
            ? '<div style="font-size: 12px; color: var(--ink-soft);">Optional extra toppings or sides.</div>'
            : draft.addons
                .map(
                  (a, idx) => `
                  <div style="display: grid; grid-template-columns: 1fr 90px 36px; gap: 6px; margin-bottom: 6px;">
                    <input class="input" data-addon-name="${idx}" type="text" placeholder="Cheese" value="${escapeHtml(a.name)}" />
                    <input class="input" data-addon-price="${idx}" type="number" min="0" step="any" placeholder="20" value="${escapeHtml(a.price)}" />
                    <button class="btn btn-danger btn-sm" data-addon-del="${idx}" type="button">×</button>
                  </div>`
                )
                .join('')
        }
      </div>

      <div style="display: grid; grid-template-columns: ${existingItem ? '1fr 2fr' : '1fr'}; gap: 10px;">
        ${existingItem ? `<button id="delete-item-btn" class="btn btn-danger" type="button">Delete</button>` : ''}
        <button id="save-item-btn" class="btn btn-primary" type="button">Save Item</button>
      </div>
    `;

    container.querySelector('#sheet-close-btn')?.addEventListener('click', onClose);
    container.querySelector('#edit-item-name')?.addEventListener('input', (e) => (draft.name = e.target.value));
    container.querySelector('#edit-item-cat')?.addEventListener('input', (e) => (draft.category = e.target.value));
    container.querySelector('#edit-item-price')?.addEventListener('input', (e) => (draft.basePrice = e.target.value));

    container.querySelector('#add-variant-btn')?.addEventListener('click', () => {
      draft.variants.push({ id: uid('var'), name: '', price: Number(draft.basePrice) || 0 });
      draw();
    });
    container.querySelector('#add-addon-btn')?.addEventListener('click', () => {
      draft.addons.push({ id: uid('add'), name: '', price: 15 });
      draw();
    });

    container.querySelectorAll('[data-var-name]').forEach((inp) => {
      inp.addEventListener('input', (e) => {
        draft.variants[Number(inp.getAttribute('data-var-name'))].name = e.target.value;
      });
    });
    container.querySelectorAll('[data-var-price]').forEach((inp) => {
      inp.addEventListener('input', (e) => {
        draft.variants[Number(inp.getAttribute('data-var-price'))].price = Number(e.target.value || 0);
      });
    });
    container.querySelectorAll('[data-var-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        draft.variants.splice(Number(btn.getAttribute('data-var-del')), 1);
        draw();
      });
    });

    container.querySelectorAll('[data-addon-name]').forEach((inp) => {
      inp.addEventListener('input', (e) => {
        draft.addons[Number(inp.getAttribute('data-addon-name'))].name = e.target.value;
      });
    });
    container.querySelectorAll('[data-addon-price]').forEach((inp) => {
      inp.addEventListener('input', (e) => {
        draft.addons[Number(inp.getAttribute('data-addon-price'))].price = Number(e.target.value || 0);
      });
    });
    container.querySelectorAll('[data-addon-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        draft.addons.splice(Number(btn.getAttribute('data-addon-del')), 1);
        draw();
      });
    });

    container.querySelector('#delete-item-btn')?.addEventListener('click', () => {
      onDelete(draft.id);
    });

    container.querySelector('#save-item-btn')?.addEventListener('click', () => {
      const cleanName = draft.name.trim();
      if (!cleanName) return;
      const cleanVariants = draft.variants
        .filter((v) => v.name.trim())
        .map((v) => ({ id: v.id, name: v.name.trim(), price: Math.max(0, Number(v.price) || 0) }));
      const cleanAddons = draft.addons
        .filter((a) => a.name.trim())
        .map((a) => ({ id: a.id, name: a.name.trim(), price: Math.max(0, Number(a.price) || 0) }));

      const basePrice =
        draft.basePrice !== '' && Number.isFinite(Number(draft.basePrice))
          ? Math.max(0, Number(draft.basePrice))
          : cleanVariants[0]?.price || 0;

      onSave({
        ...draft,
        name: cleanName,
        category: draft.category.trim() || 'General',
        basePrice,
        variants: cleanVariants,
        addons: cleanAddons,
      });
    });
  }

  draw();
}

/**
 * Sheet 6: Stall & UPI QR Settings
 */
export function renderSettingsSheet(container, settings, { onSave, onClose }) {
  const draft = { ...settings };

  function draw() {
    container.innerHTML = `
      <div class="sheet-header">
        <h3 class="sheet-title">Stall Settings</h3>
        <button class="close-btn" id="sheet-close-btn" type="button" aria-label="Close">×</button>
      </div>

      <div class="form-field">
        <label class="option-label" for="set-stall-name">Food Stall Name</label>
        <input id="set-stall-name" class="input" type="text" value="${escapeHtml(draft.stallName)}" />
      </div>

      <div class="form-row-2 form-field">
        <div>
          <label class="option-label" for="set-currency">Currency Symbol</label>
          <input id="set-currency" class="input" type="text" maxlength="4" value="${escapeHtml(draft.currency)}" />
        </div>
        <div>
          <label class="option-label" for="set-parcel-charge">Default Parcel Charge (${escapeHtml(draft.currency || '₹')})</label>
          <input id="set-parcel-charge" class="input" type="number" min="0" step="any" placeholder="0" value="${escapeHtml(draft.defaultParcelCharge ?? 0)}" />
        </div>
      </div>

      <div class="form-row-2 form-field">
        <div>
          <label class="option-label" for="set-cutoff-hour">Business Day Ends At</label>
          <select id="set-cutoff-hour" class="input">
            ${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
              .map(
                (h) =>
                  `<option value="${h}" ${Number(draft.dayCutoffHour ?? 6) === h ? 'selected' : ''}>${escapeHtml(
                    formatCutoffHour(h)
                  )}</option>`
              )
              .join('')}
          </select>
        </div>
        <div>
          <label class="option-label" for="set-upi-id">UPI ID (Optional)</label>
          <input id="set-upi-id" class="input" type="text" placeholder="stall@upi" value="${escapeHtml(draft.upiId || '')}" />
        </div>
      </div>

      <div class="card" style="padding: 12px;">
        <label class="option-label" for="set-qr-file">Payment QR Image (Stored Offline)</label>
        <input id="set-qr-file" type="file" accept="image/*" style="width: 100%; font-size: 13px;" />
        ${
          draft.upiQrDataUrl
            ? `<div style="margin-top: 10px; text-align: center;">
                <img class="upi-qr-preview" src="${draft.upiQrDataUrl}" alt="Uploaded QR" />
                <button id="remove-qr-btn" class="btn btn-danger btn-sm" type="button">Remove QR Image</button>
              </div>`
            : `<div style="font-size: 12px; color: var(--ink-soft); margin-top: 6px;">Upload your GPay / PhonePe / Paytm QR photo once so customers can scan it offline at checkout.</div>`
        }
      </div>

      <button id="save-settings-btn" class="btn btn-primary btn-block" type="button">Save Settings</button>
    `;

    container.querySelector('#sheet-close-btn')?.addEventListener('click', onClose);
    container.querySelector('#set-stall-name')?.addEventListener('input', (e) => (draft.stallName = e.target.value));
    container.querySelector('#set-currency')?.addEventListener('input', (e) => (draft.currency = e.target.value));
    container.querySelector('#set-parcel-charge')?.addEventListener('input', (e) => (draft.defaultParcelCharge = Math.max(0, Number(e.target.value || 0))));
    container.querySelector('#set-cutoff-hour')?.addEventListener('change', (e) => (draft.dayCutoffHour = Number(e.target.value)));
    container.querySelector('#set-upi-id')?.addEventListener('input', (e) => (draft.upiId = e.target.value));

    container.querySelector('#set-qr-file')?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        draft.upiQrDataUrl = String(reader.result || '');
        draw();
      };
      reader.readAsDataURL(file);
    });

    container.querySelector('#remove-qr-btn')?.addEventListener('click', () => {
      draft.upiQrDataUrl = '';
      draw();
    });

    container.querySelector('#save-settings-btn')?.addEventListener('click', () => {
      onSave({
        ...draft,
        stallName: draft.stallName.trim() || 'My Food Stall',
        currency: draft.currency.trim() || '₹',
        defaultParcelCharge: Math.max(0, Number(draft.defaultParcelCharge) || 0),
        dayCutoffHour: Number(draft.dayCutoffHour ?? 6),
        upiId: (draft.upiId || '').trim(),
      });
    });
  }

  draw();
}
