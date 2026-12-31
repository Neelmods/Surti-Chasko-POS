import { formatMoney } from '../export.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getDisplayPrice(item, currency) {
  if (Array.isArray(item.variants) && item.variants.length > 0) {
    const prices = item.variants.map((v) => Number(v.price || 0));
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    return min === max ? formatMoney(min, currency) : `${formatMoney(min, currency)}–${formatMoney(max, currency)}`;
  }
  return formatMoney(item.basePrice, currency);
}

export function renderOrderView(container, state, actions) {
  const currency = state.settings.currency || '₹';
  const categories = ['All', ...new Set(state.menu.map((m) => m.category || 'General'))];
  const query = (state.searchQuery || '').trim().toLowerCase();

  const filteredMenu = state.menu.filter((item) => {
    const matchesCat = state.selectedCategory === 'All' || (item.category || 'General') === state.selectedCategory;
    const matchesSearch = !query || item.name.toLowerCase().includes(query);
    return matchesCat && matchesSearch;
  });

  // Sort available items first so fast-moving menu items stay at thumb level
  filteredMenu.sort((a, b) => Number(b.available) - Number(a.available));

  const cartQtyByMenuId = new Map();
  for (const line of state.cart) {
    cartQtyByMenuId.set(line.menuId, (cartQtyByMenuId.get(line.menuId) || 0) + line.qty);
  }

  const defaultParcel = Number(state.settings.defaultParcelCharge || 0);

  container.innerHTML = `
    <div class="order-type-bar" role="group" aria-label="Order type">
      <button
        type="button"
        class="order-type-btn ${state.orderType !== 'parcel' ? 'active' : ''}"
        data-order-type="dine_in"
      >
        🍽️ Dine-In
      </button>
      <button
        type="button"
        class="order-type-btn ${state.orderType === 'parcel' ? 'active' : ''}"
        data-order-type="parcel"
      >
        📦 Parcel${defaultParcel > 0 ? ` (+${escapeHtml(formatMoney(defaultParcel, currency))})` : ''}
      </button>
    </div>

    <div class="search-row">
      <input
        id="menu-search-input"
        class="input"
        type="search"
        placeholder="Search items (e.g. Momos, Chai)..."
        value="${escapeHtml(state.searchQuery)}"
      />
    </div>
    <div class="chips-scroll" role="tablist" aria-label="Menu categories">
      ${categories
        .map(
          (cat) => `
          <button
            class="chip ${state.selectedCategory === cat ? 'active' : ''}"
            data-category="${escapeHtml(cat)}"
            type="button"
          >
            ${escapeHtml(cat)}
          </button>`
        )
        .join('')}
    </div>
    ${
      filteredMenu.length === 0
        ? `<div class="empty-state">
            <div class="empty-state-icon">🍽️</div>
            <div>No menu items match your filter.</div>
          </div>`
        : `<div class="menu-grid">
            ${filteredMenu
              .map((item) => {
                const qty = cartQtyByMenuId.get(item.id) || 0;
                const hasCustom = (item.variants?.length || 0) > 0 || (item.addons?.length || 0) > 0;
                return `
                  <button
                    class="menu-card ${qty > 0 ? 'in-cart' : ''} ${!item.available ? 'sold-out' : ''}"
                    data-menu-id="${escapeHtml(item.id)}"
                    type="button"
                    ${!item.available ? 'disabled' : ''}
                  >
                    <div>
                      <div class="menu-card-cat">${escapeHtml(item.category || 'General')}</div>
                      <div class="menu-card-name">${escapeHtml(item.name)}</div>
                      ${
                        hasCustom
                          ? `<div class="menu-card-sub">Tap to choose ${
                              item.variants?.length ? 'size' : ''
                            }${item.variants?.length && item.addons?.length ? ' & ' : ''}${
                              item.addons?.length ? 'add-ons' : ''
                            }</div>`
                          : ''
                      }
                    </div>
                    <div class="menu-card-footer">
                      <span class="menu-card-price">${escapeHtml(getDisplayPrice(item, currency))}</span>
                      ${
                        !item.available
                          ? '<span class="sold-badge">Sold Out</span>'
                          : qty > 0
                            ? `<span class="qty-badge">${qty}</span>`
                            : ''
                      }
                    </div>
                  </button>`;
              })
              .join('')}
          </div>`
    }
  `;

  container.querySelectorAll('[data-order-type]').forEach((btn) => {
    btn.addEventListener('click', () => {
      actions.setOrderType(btn.getAttribute('data-order-type'));
    });
  });

  const searchInput = container.querySelector('#menu-search-input');
  searchInput?.addEventListener('input', (e) => {
    actions.setSearchQuery(e.target.value);
  });

  container.querySelectorAll('[data-category]').forEach((btn) => {
    btn.addEventListener('click', () => {
      actions.setCategory(btn.getAttribute('data-category'));
    });
  });

  container.querySelectorAll('[data-menu-id]').forEach((card) => {
    card.addEventListener('click', () => {
      const id = card.getAttribute('data-menu-id');
      actions.onTapMenuItem(id);
    });
  });
}
