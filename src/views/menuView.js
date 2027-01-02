import { formatCutoffHour, formatMoney } from '../export.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderMenuView(container, state, actions) {
  const currency = state.settings.currency || '₹';

  container.innerHTML = `
    <div class="card">
      <div class="section-header" style="margin-bottom: 6px;">
        <div>
          <h2 class="section-title">Stall &amp; Payment Settings</h2>
          <div style="font-size: 12px; color: var(--ink-soft);">
            ${escapeHtml(state.settings.stallName || 'My Food Stall')} • Currency: ${escapeHtml(currency)} • Day ends: ${escapeHtml(
              formatCutoffHour(state.settings.dayCutoffHour)
            )}
            ${Number(state.settings.defaultParcelCharge) > 0 ? ` • Parcel: ${escapeHtml(formatMoney(state.settings.defaultParcelCharge, currency))}` : ''}
            ${state.settings.upiId ? ` • UPI: ${escapeHtml(state.settings.upiId)}` : ''}
          </div>
        </div>
        <button id="open-settings-btn" class="btn btn-secondary btn-sm" type="button">Edit</button>
      </div>
    </div>

    <div class="card">
      <div class="section-header">
        <h2 class="section-title">Menu Items (${state.menu.length})</h2>
        <button id="add-menu-item-btn" class="btn btn-primary btn-sm" type="button">+ Add Item</button>
      </div>

      ${
        state.menu.length === 0
          ? `<div class="empty-state">
              <div class="empty-state-icon">🍔</div>
              <div>Your menu is empty. Tap "+ Add Item" to create your first dish.</div>
            </div>`
          : state.menu
              .map((item) => {
                const variantCount = item.variants?.length || 0;
                const addonCount = item.addons?.length || 0;
                const meta = [
                  item.category || 'General',
                  variantCount ? `${variantCount} variants` : null,
                  addonCount ? `${addonCount} add-ons` : null,
                ]
                  .filter(Boolean)
                  .join(' • ');

                return `
                  <div class="list-row">
                    <div style="min-width: 0;">
                      <div style="font-weight: 700; ${!item.available ? 'text-decoration: line-through; color: var(--ink-soft);' : ''}">
                        ${escapeHtml(item.name)}
                      </div>
                      <div style="font-size: 12px; color: var(--ink-soft); margin-top: 2px;">
                        ${escapeHtml(meta)} • <strong>${escapeHtml(formatMoney(item.basePrice, currency))}</strong>
                      </div>
                    </div>
                    <div style="display: flex; align-items: center; gap: 6px; flex-shrink: 0;">
                      <button
                        class="btn btn-sm ${item.available ? 'btn-secondary' : 'btn-danger'}"
                        data-toggle-avail="${escapeHtml(item.id)}"
                        type="button"
                      >
                        ${item.available ? 'In Stock' : 'Sold Out'}
                      </button>
                      <button
                        class="btn btn-sm btn-secondary"
                        data-edit-item="${escapeHtml(item.id)}"
                        type="button"
                      >
                        Edit
                      </button>
                    </div>
                  </div>`;
              })
              .join('')
      }
    </div>
  `;

  container.querySelector('#open-settings-btn')?.addEventListener('click', () => actions.openSettingsSheet());
  container.querySelector('#add-menu-item-btn')?.addEventListener('click', () => actions.openMenuEditor(null));

  container.querySelectorAll('[data-toggle-avail]').forEach((btn) => {
    btn.addEventListener('click', () => actions.toggleItemAvailability(btn.getAttribute('data-toggle-avail')));
  });

  container.querySelectorAll('[data-edit-item]').forEach((btn) => {
    btn.addEventListener('click', () => actions.openMenuEditor(btn.getAttribute('data-edit-item')));
  });
}
