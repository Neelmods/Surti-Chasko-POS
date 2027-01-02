import {
  DEFAULT_SETTINGS,
  deleteMenuItem,
  loadInitialData,
  replaceAllData,
  saveMenuItem,
  saveOrder,
  saveSettings,
} from './db.js';
import {
  buildBackupPayload,
  formatBillNumber,
  formatBillText,
  formatMoney,
  ordersToCsv,
  parseBackupPayload,
} from './export.js';
import {
  buildCartLine,
  computeTotals,
  getBusinessDateKey,
  getOrderBusinessDateKey,
  normalizeCutoffHour,
  roundMoney,
  summarizeOrders,
} from './pricing.js';
import { renderBillsView } from './views/billsView.js';
import { renderMenuView } from './views/menuView.js';
import { renderOrderView } from './views/orderView.js';
import {
  renderCheckoutSheet,
  renderHeldOrdersSheet,
  renderItemCustomizeSheet,
  renderMenuEditorSheet,
  renderReceiptSheet,
  renderSettingsSheet,
} from './views/sheets.js';
import { renderSummaryView } from './views/summaryView.js';

const DRAFT_KEY = 'foodstall_pos_draft_v1';
const HELD_KEY = 'foodstall_pos_held_v1';

function loadJsonStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveJsonStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

const initialDraft = loadJsonStorage(DRAFT_KEY, {
  cart: [],
  discount: { type: 'flat', value: 0 },
  orderType: 'dine_in',
  parcelCharge: 0,
  extraCharge: 0,
  extraChargeLabel: '',
});
const todayKey = getBusinessDateKey(new Date(), DEFAULT_SETTINGS.dayCutoffHour);

const state = {
  tab: 'order',
  menu: [],
  orders: [],
  settings: { ...DEFAULT_SETTINGS },
  cart: Array.isArray(initialDraft.cart) ? initialDraft.cart : [],
  discount: initialDraft.discount || { type: 'flat', value: 0 },
  orderType: initialDraft.orderType === 'parcel' ? 'parcel' : 'dine_in',
  parcelCharge: Number(initialDraft.parcelCharge || 0),
  extraCharge: Number(initialDraft.extraCharge || 0),
  extraChargeLabel: initialDraft.extraChargeLabel || '',
  heldOrders: loadJsonStorage(HELD_KEY, []),
  searchQuery: '',
  selectedCategory: 'All',
  billsDateFilter: todayKey,
  billsMethodFilter: 'all',
  summaryDate: todayKey,
  summaryAllTime: false,
};

const els = {
  stallTitle: document.getElementById('stall-title'),
  offlinePill: document.getElementById('offline-pill'),
  todayStat: document.getElementById('today-quick-stat'),
  heldBtn: document.getElementById('held-orders-btn'),
  heldCount: document.getElementById('held-count'),
  main: document.getElementById('main-content'),
  cartBar: document.getElementById('cart-bar'),
  cartCount: document.getElementById('cart-bar-count'),
  cartTotal: document.getElementById('cart-bar-total'),
  holdCartBtn: document.getElementById('hold-cart-btn'),
  openBillBtn: document.getElementById('open-bill-btn'),
  navBtns: document.querySelectorAll('.nav-btn'),
  sheetBackdrop: document.getElementById('sheet-backdrop'),
  sheetContainer: document.getElementById('sheet-container'),
  toastContainer: document.getElementById('toast-container'),
};

function showToast(message) {
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = message;
  els.toastContainer.appendChild(toast);
  setTimeout(() => toast.remove(), 2400);
}

function persistDraft() {
  saveJsonStorage(DRAFT_KEY, {
    cart: state.cart,
    discount: state.discount,
    orderType: state.orderType,
    parcelCharge: state.parcelCharge,
    extraCharge: state.extraCharge,
    extraChargeLabel: state.extraChargeLabel,
  });
}

function getCurrentChargeOpts() {
  return {
    orderType: state.orderType,
    parcelCharge: state.parcelCharge,
    extraCharge: state.extraCharge,
    extraChargeLabel: state.extraChargeLabel,
  };
}

function resetDraftOrder() {
  state.cart = [];
  state.discount = { type: 'flat', value: 0 };
  state.orderType = 'dine_in';
  state.parcelCharge = Number(state.settings.defaultParcelCharge || 0);
  state.extraCharge = 0;
  state.extraChargeLabel = '';
}

function persistHeld() {
  saveJsonStorage(HELD_KEY, state.heldOrders);
}

function openSheet(renderFn) {
  els.sheetBackdrop.classList.remove('hidden');
  els.sheetContainer.classList.remove('hidden');
  renderFn(els.sheetContainer);
}

function closeSheet() {
  els.sheetBackdrop.classList.add('hidden');
  els.sheetContainer.classList.add('hidden');
  els.sheetContainer.innerHTML = '';
}

function addLineToCart(newLine) {
  const existing = state.cart.find((l) => l.lineKey === newLine.lineKey);
  if (existing) {
    existing.qty += newLine.qty;
    existing.lineTotal = roundMoney(existing.unitPrice * existing.qty);
  } else {
    state.cart.push(newLine);
  }
  persistDraft();
  renderChrome();
  if (state.tab === 'order') renderActiveView();
}

function updateCartLineQty(lineKey, delta) {
  const idx = state.cart.findIndex((l) => l.lineKey === lineKey);
  if (idx === -1) return;
  const nextQty = state.cart[idx].qty + delta;
  if (nextQty <= 0) {
    state.cart.splice(idx, 1);
  } else {
    state.cart[idx].qty = nextQty;
    state.cart[idx].lineTotal = roundMoney(state.cart[idx].unitPrice * nextQty);
  }
  if (state.cart.length === 0) {
    state.discount = { type: 'flat', value: 0 };
    state.extraCharge = 0;
    state.extraChargeLabel = '';
  }
  persistDraft();
  renderChrome();
  if (state.tab === 'order') renderActiveView();
}

function getCutoffHour() {
  return normalizeCutoffHour(state.settings.dayCutoffHour);
}

function getNextDailyBillNumber(dateKey) {
  const cutoff = getCutoffHour();
  const sameDay = state.orders.filter((o) => getOrderBusinessDateKey(o, cutoff) === dateKey);
  const maxNum = sameDay.reduce((max, o) => Math.max(max, Number(o.billNumber || 0)), 0);
  return maxNum + 1;
}

function downloadFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function voidOrderById(id) {
  const target = state.orders.find((o) => o.id === id);
  if (!target || target.status === 'void') return;
  if (!window.confirm(`Void Bill ${formatBillNumber(target.billNumber)}?`)) return;
  target.status = 'void';
  target.voidedAt = new Date().toISOString();
  await saveOrder(target);
  closeSheet();
  renderChrome();
  renderActiveView();
  showToast(`Bill ${formatBillNumber(target.billNumber)} voided`);
}

async function copyOrShareText(text) {
  if (navigator.share) {
    try {
      await navigator.share({ text });
      return;
    } catch {
      // User cancelled or share unsupported; fall back to clipboard
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    showToast('Bill copied to clipboard');
  } catch {
    showToast('Copy unavailable in this browser');
  }
}

const actions = {
  setOrderType(orderType) {
    state.orderType = orderType === 'parcel' ? 'parcel' : 'dine_in';
    if (state.orderType === 'parcel' && !state.parcelCharge) {
      state.parcelCharge = Number(state.settings.defaultParcelCharge || 0);
    }
    persistDraft();
    renderChrome();
    if (state.tab === 'order') renderActiveView();
  },
  setSearchQuery(val) {
    state.searchQuery = val;
    renderActiveView();
    const inp = document.getElementById('menu-search-input');
    if (inp) {
      inp.focus();
      inp.setSelectionRange(val.length, val.length);
    }
  },
  setCategory(cat) {
    state.selectedCategory = cat;
    renderActiveView();
  },
  onTapMenuItem(menuId) {
    const item = state.menu.find((m) => m.id === menuId);
    if (!item || !item.available) return;

    const hasCustom = (item.variants?.length || 0) > 0 || (item.addons?.length || 0) > 0;
    if (!hasCustom) {
      addLineToCart(buildCartLine(item, { qty: 1 }));
      showToast(`Added ${item.name}`);
      return;
    }

    openSheet((container) =>
      renderItemCustomizeSheet(container, item, state.settings.currency || '₹', {
        onAdd: (line) => {
          addLineToCart(line);
          closeSheet();
          showToast(`Added ${item.name}`);
        },
        onClose: closeSheet,
      })
    );
  },
  setBillsDateFilter(dateKey) {
    state.billsDateFilter = dateKey;
    renderActiveView();
  },
  setBillsMethodFilter(method) {
    state.billsMethodFilter = method;
    renderActiveView();
  },
  openOrderReceipt(orderId) {
    const order = state.orders.find((o) => o.id === orderId);
    if (!order) return;
    openSheet((container) =>
      renderReceiptSheet(container, order, state.settings, {
        onCopy: copyOrShareText,
        onVoid: voidOrderById,
        onClose: closeSheet,
      })
    );
  },
  toggleSummaryAllTime() {
    state.summaryAllTime = !state.summaryAllTime;
    renderActiveView();
  },
  setSummaryDate(dateKey) {
    state.summaryDate = dateKey || getBusinessDateKey(new Date(), getCutoffHour());
    renderActiveView();
  },
  exportCsv(scopeDate) {
    const cutoff = getCutoffHour();
    const scoped = scopeDate
      ? state.orders.filter((o) => getOrderBusinessDateKey(o, cutoff) === scopeDate)
      : state.orders;
    if (scoped.length === 0) {
      showToast('No orders to export');
      return;
    }
    const csv = ordersToCsv(scoped, state.settings.currency || '₹', cutoff);
    const suffix = scopeDate || 'all-time';
    downloadFile(`foodstall-sales-${suffix}.csv`, csv, 'text/csv;charset=utf-8');
    showToast(`Exported ${scoped.length} bills to CSV`);
  },
  exportJsonBackup() {
    const payload = buildBackupPayload({
      menu: state.menu,
      orders: state.orders,
      settings: state.settings,
    });
    downloadFile(
      `foodstall-backup-${getBusinessDateKey(new Date(), getCutoffHour())}.json`,
      JSON.stringify(payload, null, 2),
      'application/json'
    );
    showToast('Backup downloaded');
  },
  async importJsonBackup(file) {
    try {
      const text = await file.text();
      const restored = parseBackupPayload(text);
      await replaceAllData(restored);
      const fresh = await loadInitialData();
      state.menu = fresh.menu;
      state.orders = fresh.orders;
      state.settings = fresh.settings;
      renderChrome();
      renderActiveView();
      showToast(`Restored ${fresh.menu.length} items & ${fresh.orders.length} bills`);
    } catch (err) {
      showToast(err.message || 'Could not restore backup');
    }
  },
  async toggleItemAvailability(itemId) {
    const item = state.menu.find((m) => m.id === itemId);
    if (!item) return;
    item.available = !item.available;
    await saveMenuItem(item);
    renderActiveView();
    showToast(`${item.name}: ${item.available ? 'In Stock' : 'Sold Out'}`);
  },
  openMenuEditor(itemId) {
    const existing = itemId ? state.menu.find((m) => m.id === itemId) : null;
    openSheet((container) =>
      renderMenuEditorSheet(container, existing, state.settings.currency || '₹', {
        onSave: async (savedItem) => {
          await saveMenuItem(savedItem);
          const idx = state.menu.findIndex((m) => m.id === savedItem.id);
          if (idx >= 0) state.menu[idx] = savedItem;
          else state.menu.push(savedItem);
          closeSheet();
          renderActiveView();
          showToast(`Saved ${savedItem.name}`);
        },
        onDelete: async (id) => {
          if (!window.confirm('Delete this menu item?')) return;
          await deleteMenuItem(id);
          state.menu = state.menu.filter((m) => m.id !== id);
          closeSheet();
          renderActiveView();
          showToast('Item deleted');
        },
        onClose: closeSheet,
      })
    );
  },
  openSettingsSheet() {
    openSheet((container) =>
      renderSettingsSheet(container, state.settings, {
        onSave: async (nextSettings) => {
          const prevCutoff = getCutoffHour();
          state.settings = await saveSettings(nextSettings);
          const nextCutoff = getCutoffHour();
          if (prevCutoff !== nextCutoff) {
            const businessToday = getBusinessDateKey(new Date(), nextCutoff);
            state.billsDateFilter = businessToday;
            state.summaryDate = businessToday;
          }
          if (state.cart.length === 0 || state.orderType !== 'parcel') {
            state.parcelCharge = Number(state.settings.defaultParcelCharge || 0);
          }
          persistDraft();
          closeSheet();
          renderChrome();
          renderActiveView();
          showToast('Settings saved');
        },
        onClose: closeSheet,
      })
    );
  },
};

function openCheckout() {
  openSheet((container) =>
    renderCheckoutSheet(container, state, {
      onUpdateQty: updateCartLineQty,
      onClearCart: () => {
        resetDraftOrder();
        persistDraft();
        renderChrome();
        renderActiveView();
      },
      onSetDiscount: (discount) => {
        state.discount = discount;
        persistDraft();
        renderChrome();
      },
      onSetOrderType: (orderType) => {
        actions.setOrderType(orderType);
      },
      onSetCharges: (patch) => {
        if ('parcelCharge' in patch) state.parcelCharge = patch.parcelCharge;
        if ('extraCharge' in patch) state.extraCharge = patch.extraCharge;
        if ('extraChargeLabel' in patch) state.extraChargeLabel = patch.extraChargeLabel;
        persistDraft();
        renderChrome();
      },
      onCompleteOrder: async ({ totals, payment }) => {
        const now = new Date();
        const dateKey = getBusinessDateKey(now, getCutoffHour());
        const order = {
          id: `ord_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          billNumber: getNextDailyBillNumber(dateKey),
          dateKey,
          createdAt: now.toISOString(),
          orderType: totals.orderType,
          items: structuredClone(state.cart),
          subtotal: totals.subtotal,
          parcelCharge: totals.parcelCharge,
          extraCharge: totals.extraCharge,
          extraChargeLabel: totals.extraChargeLabel,
          discountType: totals.discountType,
          discountValue: totals.discountValue,
          discountAmount: totals.discountAmount,
          total: totals.total,
          paymentMethod: payment.method,
          cashAmount: payment.cashAmount,
          upiAmount: payment.upiAmount,
          cashReceived: payment.cashReceived,
          changeDue: payment.changeDue,
          status: 'paid',
        };

        await saveOrder(order);
        state.orders.unshift(order);
        resetDraftOrder();
        persistDraft();
        renderChrome();
        renderActiveView();
        showToast(`Bill ${formatBillNumber(order.billNumber)} Paid!`);

        openSheet((receiptContainer) =>
          renderReceiptSheet(receiptContainer, order, state.settings, {
            onCopy: copyOrShareText,
            onVoid: voidOrderById,
            onClose: closeSheet,
          })
        );
      },
      onClose: closeSheet,
    })
  );
}

function renderChrome() {
  const currency = state.settings.currency || '₹';
  els.stallTitle.textContent = state.settings.stallName || 'My Food Stall';

  const cutoff = getCutoffHour();
  const todaySummary = summarizeOrders(state.orders, getBusinessDateKey(new Date(), cutoff), cutoff);
  els.todayStat.textContent = `Today: ${formatMoney(todaySummary.totalSales, currency)} (${todaySummary.orderCount})`;

  const itemCount = state.cart.reduce((s, l) => s + l.qty, 0);
  const totals = computeTotals(state.cart, state.discount, getCurrentChargeOpts());

  if (state.tab === 'order' && itemCount > 0) {
    els.cartBar.classList.remove('hidden');
    const modeTag = state.orderType === 'parcel' ? '📦 Parcel' : '🍽️ Dine-In';
    els.cartCount.textContent = `${modeTag} • ${itemCount} ${itemCount === 1 ? 'item' : 'items'}`;
    els.cartTotal.textContent = formatMoney(totals.total, currency);
  } else {
    els.cartBar.classList.add('hidden');
  }

  if (state.heldOrders.length > 0) {
    els.heldBtn.classList.remove('hidden');
    els.heldCount.textContent = String(state.heldOrders.length);
  } else {
    els.heldBtn.classList.add('hidden');
  }

  els.navBtns.forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-tab') === state.tab);
  });
}

function renderActiveView() {
  if (state.tab === 'order') renderOrderView(els.main, state, actions);
  else if (state.tab === 'bills') renderBillsView(els.main, state, actions);
  else if (state.tab === 'summary') renderSummaryView(els.main, state, actions);
  else if (state.tab === 'menu') renderMenuView(els.main, state, actions);
}

function updateNetworkStatus() {
  const online = navigator.onLine;
  els.offlinePill.textContent = online ? 'Offline Ready' : 'Offline Mode';
  els.offlinePill.className = `status-pill ${online ? 'status-online' : 'status-offline'}`;
}

function bindEvents() {
  els.navBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.tab = btn.getAttribute('data-tab');
      renderChrome();
      renderActiveView();
    });
  });

  els.openBillBtn.addEventListener('click', openCheckout);

  els.holdCartBtn.addEventListener('click', () => {
    if (state.cart.length === 0) return;
    const heldItem = {
      id: `hold_${Date.now().toString(36)}`,
      label: `Order #${state.heldOrders.length + 1}`,
      heldAt: new Date().toISOString(),
      cart: structuredClone(state.cart),
      discount: structuredClone(state.discount),
      orderType: state.orderType,
      parcelCharge: state.parcelCharge,
      extraCharge: state.extraCharge,
      extraChargeLabel: state.extraChargeLabel,
    };
    state.heldOrders.push(heldItem);
    resetDraftOrder();
    persistHeld();
    persistDraft();
    renderChrome();
    renderActiveView();
    showToast('Order placed on hold');
  });

  els.heldBtn.addEventListener('click', () => {
    openSheet((container) =>
      renderHeldOrdersSheet(container, state.heldOrders, state.settings.currency || '₹', {
        onResume: (id) => {
          const idx = state.heldOrders.findIndex((h) => h.id === id);
          if (idx === -1) return;
          const [resumed] = state.heldOrders.splice(idx, 1);
          if (state.cart.length > 0) {
            state.heldOrders.push({
              id: `hold_${Date.now().toString(36)}`,
              label: `Order #${state.heldOrders.length + 1}`,
              heldAt: new Date().toISOString(),
              cart: structuredClone(state.cart),
              discount: structuredClone(state.discount),
              orderType: state.orderType,
              parcelCharge: state.parcelCharge,
              extraCharge: state.extraCharge,
              extraChargeLabel: state.extraChargeLabel,
            });
          }
          state.cart = resumed.cart;
          state.discount = resumed.discount || { type: 'flat', value: 0 };
          state.orderType = resumed.orderType === 'parcel' ? 'parcel' : 'dine_in';
          state.parcelCharge = Number(resumed.parcelCharge || 0);
          state.extraCharge = Number(resumed.extraCharge || 0);
          state.extraChargeLabel = resumed.extraChargeLabel || '';
          persistHeld();
          persistDraft();
          closeSheet();
          state.tab = 'order';
          renderChrome();
          renderActiveView();
          showToast('Held order resumed');
        },
        onDelete: (id) => {
          state.heldOrders = state.heldOrders.filter((h) => h.id !== id);
          persistHeld();
          renderChrome();
          closeSheet();
          showToast('Held order dropped');
        },
        onClose: closeSheet,
      })
    );
  });

  els.sheetBackdrop.addEventListener('click', closeSheet);
  window.addEventListener('online', updateNetworkStatus);
  window.addEventListener('offline', updateNetworkStatus);
}

async function init() {
  bindEvents();
  updateNetworkStatus();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Service worker registration optional in non-HTTPS environments
    });
  }

  try {
    const data = await loadInitialData();
    state.menu = data.menu;
    state.orders = data.orders;
    state.settings = data.settings;
    const businessToday = getBusinessDateKey(new Date(), getCutoffHour());
    state.billsDateFilter = businessToday;
    state.summaryDate = businessToday;
    if (state.cart.length === 0 && state.orderType !== 'parcel') {
      state.parcelCharge = Number(state.settings.defaultParcelCharge || 0);
    }
  } catch (err) {
    showToast(`Storage error: ${err.message}`);
  }

  renderChrome();
  renderActiveView();
}

init();
