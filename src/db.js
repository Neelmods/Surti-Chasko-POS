/**
 * Offline IndexedDB storage layer for FoodStall POS.
 */

const DB_NAME = 'foodstall_pos_db';
const DB_VERSION = 1;

export const DEFAULT_SETTINGS = {
  id: 'app_settings',
  stallName: 'Spice Street Stall',
  currency: '₹',
  defaultParcelCharge: 0,
  dayCutoffHour: 6,
  upiId: '',
  upiQrDataUrl: '',
  seeded: false,
};

export const SAMPLE_MENU = [
  {
    id: 'item_vada_pav',
    name: 'Vada Pav',
    category: 'Snacks',
    basePrice: 25,
    available: true,
    variants: [
      { id: 'v_regular', name: 'Classic', price: 25 },
      { id: 'v_butter', name: 'Butter', price: 35 },
    ],
    addons: [
      { id: 'a_cheese', name: 'Extra Cheese', price: 15 },
      { id: 'a_chutney', name: 'Dry Garlic Chutney', price: 5 },
    ],
    sortOrder: 1,
  },
  {
    id: 'item_pav_bhaji',
    name: 'Pav Bhaji',
    category: 'Mains',
    basePrice: 80,
    available: true,
    variants: [
      { id: 'v_half', name: 'Half Plate', price: 60 },
      { id: 'v_full', name: 'Full Plate', price: 100 },
    ],
    addons: [
      { id: 'a_extra_pav', name: 'Extra Pav (2 pcs)', price: 20 },
      { id: 'a_cheese', name: 'Amul Cheese', price: 25 },
    ],
    sortOrder: 2,
  },
  {
    id: 'item_momos',
    name: 'Steamed Momos',
    category: 'Snacks',
    basePrice: 60,
    available: true,
    variants: [
      { id: 'v_half', name: 'Half (6 pcs)', price: 50 },
      { id: 'v_full', name: 'Full (10 pcs)', price: 80 },
    ],
    addons: [
      { id: 'a_fried', name: 'Crispy Fried', price: 15 },
      { id: 'a_mayo', name: 'Extra Mayo Dip', price: 10 },
    ],
    sortOrder: 3,
  },
  {
    id: 'item_roll',
    name: 'Paneer Kathi Roll',
    category: 'Mains',
    basePrice: 90,
    available: true,
    variants: [],
    addons: [
      { id: 'a_double_paneer', name: 'Extra Paneer', price: 30 },
      { id: 'a_cheese', name: 'Cheese Slice', price: 20 },
    ],
    sortOrder: 4,
  },
  {
    id: 'item_masala_chai',
    name: 'Masala Chai',
    category: 'Drinks',
    basePrice: 15,
    available: true,
    variants: [
      { id: 'v_cutting', name: 'Cutting', price: 15 },
      { id: 'v_full', name: 'Full Cup', price: 25 },
    ],
    addons: [],
    sortOrder: 5,
  },
  {
    id: 'item_nimbu_soda',
    name: 'Fresh Lime Soda',
    category: 'Drinks',
    basePrice: 30,
    available: true,
    variants: [],
    addons: [],
    sortOrder: 6,
  },
];

let dbPromise = null;

export function openDb() {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('menu')) {
        db.createObjectStore('menu', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('orders')) {
        const orderStore = db.createObjectStore('orders', { keyPath: 'id' });
        orderStore.createIndex('by_date', 'dateKey', { unique: false });
      }
      if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings', { keyPath: 'id' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  return dbPromise;
}

function txRequest(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txComplete(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
  });
}

export async function loadInitialData() {
  const db = await openDb();
  const tx = db.transaction(['menu', 'orders', 'settings'], 'readonly');
  const menu = await txRequest(tx.objectStore('menu').getAll());
  const orders = await txRequest(tx.objectStore('orders').getAll());
  const storedSettings = await txRequest(tx.objectStore('settings').get(DEFAULT_SETTINGS.id));
  await txComplete(tx);

  let settings = { ...DEFAULT_SETTINGS, ...(storedSettings || {}) };
  let finalMenu = menu;

  if (!settings.seeded && menu.length === 0) {
    settings.seeded = true;
    finalMenu = SAMPLE_MENU.map((item) => structuredClone(item));
    const seedTx = db.transaction(['menu', 'settings'], 'readwrite');
    for (const item of finalMenu) {
      seedTx.objectStore('menu').put(item);
    }
    seedTx.objectStore('settings').put(settings);
    await txComplete(seedTx);
  }

  finalMenu.sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999) || a.name.localeCompare(b.name));
  orders.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  return { menu: finalMenu, orders, settings };
}

export async function saveMenuItem(item) {
  const db = await openDb();
  const tx = db.transaction('menu', 'readwrite');
  tx.objectStore('menu').put(item);
  await txComplete(tx);
  return item;
}

export async function deleteMenuItem(id) {
  const db = await openDb();
  const tx = db.transaction('menu', 'readwrite');
  tx.objectStore('menu').delete(id);
  await txComplete(tx);
}

export async function saveOrder(order) {
  const db = await openDb();
  const tx = db.transaction('orders', 'readwrite');
  tx.objectStore('orders').put(order);
  await txComplete(tx);
  return order;
}

export async function saveSettings(settings) {
  const db = await openDb();
  const merged = { ...DEFAULT_SETTINGS, ...settings, id: DEFAULT_SETTINGS.id };
  const tx = db.transaction('settings', 'readwrite');
  tx.objectStore('settings').put(merged);
  await txComplete(tx);
  return merged;
}

export async function replaceAllData({ menu, orders, settings }) {
  const db = await openDb();
  const tx = db.transaction(['menu', 'orders', 'settings'], 'readwrite');
  const menuStore = tx.objectStore('menu');
  const orderStore = tx.objectStore('orders');
  const settingsStore = tx.objectStore('settings');

  menuStore.clear();
  orderStore.clear();

  for (const item of menu || []) {
    menuStore.put(item);
  }
  for (const order of orders || []) {
    orderStore.put(order);
  }
  settingsStore.put({ ...DEFAULT_SETTINGS, ...(settings || {}), id: DEFAULT_SETTINGS.id, seeded: true });

  await txComplete(tx);
}
