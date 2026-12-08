/**
 * ============================================================================
 * Taquería VESO — Capa de Datos en Tiempo Real (Firestore + Fallback Local)
 * ============================================================================
 * Colecciones: menu_items, orders, inventory, audit_logs, meta
 * Sincronización local multi-pestaña: localStorage + BroadcastChannel
 */

import { initFirebaseServices } from './firebase-config.js';

const STORAGE_KEYS = {
  menu: 'veso_menu_items_v1',
  orders: 'veso_orders_v1',
  inventory: 'veso_inventory_v1',
  audit: 'veso_audit_logs_v1',
  counter: 'veso_folio_counter_v1',
};

export const CATEGORIES = ['Todos', 'Tacos', 'Tortas', 'Gringas', 'Volcanes', 'Indios', 'Bebidas'];
export const PROTEINS = ['Bistec', 'Chorizo', 'Pastor', 'Barbacoa', 'Tripa'];
export const PREPARATIONS = [
  'Con Todo',
  'Sin cebolla',
  'Sin cilantro',
  'Sin verdura',
  'Solo carne',
  'Bien dorado',
];

/* ==========================================================================
   Aritmética Monetaria Exacta (Centavos enteros para cero errores flotantes)
   ========================================================================== */
export function toCents(amount) {
  return Math.round(Number(amount || 0) * 100);
}

export function fromCents(cents) {
  return Number(cents || 0) / 100;
}

export function formatMXN(centsOrPesos, isCents = true) {
  const value = isCents ? fromCents(centsOrPesos) : Number(centsOrPesos || 0);
  return `$${value.toFixed(2)}`;
}

export function calcItemUnitCents(item, includeExtra = false) {
  const base = Number(item.priceCents || toCents(item.price));
  const extra = includeExtra && item.extraPriceCents ? Number(item.extraPriceCents) : 0;
  return base + extra;
}

export function calcLineTotalCents(unitCents, quantity) {
  return Math.max(0, Math.round(Number(unitCents)) * Math.max(1, Math.round(Number(quantity))));
}

/* ==========================================================================
   Catálogo Base Semilla (Precios y Platillos Oficiales de Taquería VESO)
   ========================================================================== */
function buildSeedMenu() {
  const items = [];
  let seq = 1;
  const add = (data) => {
    items.push({
      id: `item_${String(seq++).padStart(3, '0')}`,
      available: true,
      extraLabel: '',
      extraPriceCents: 0,
      isDrink: false,
      ...data,
    });
  };

  // 1. Tacos ($18.00 c/u, Extra Queso +$5.00 -> $23.00)
  const tacoDescs = {
    Bistec: 'Bistec jugoso picado a la plancha en doble tortilla de maíz.',
    Chorizo: 'Chorizo artesanal dorado al punto exacto con especias de la casa.',
    Pastor: 'Carne al pastor recién cortada del trompo con toque de piña.',
    Barbacoa: 'Barbacoa suave y aromática cocida lentamente.',
    Tripa: 'Tripa de res doradita y crujiente a la plancha.',
  };
  PROTEINS.forEach((protein) => {
    add({
      name: `Taco de ${protein}`,
      category: 'Tacos',
      protein,
      priceCents: toCents(18),
      extraLabel: 'Con Queso',
      extraPriceCents: toCents(5),
      icon: '🌮',
      description: tacoDescs[protein],
    });
  });

  // 2. Tortas ($70.00 c/u)
  PROTEINS.forEach((protein) => {
    add({
      name: `Torta de ${protein}`,
      category: 'Tortas',
      protein,
      priceCents: toCents(70),
      icon: '🥖',
      description: `Telera dorada a la plancha con abundante ${protein.toLowerCase()}, aguacate y queso.`,
    });
  });

  // 3. Gringas ($70.00 c/u, Extra Especial +$10.00 -> $80.00)
  PROTEINS.forEach((protein) => {
    add({
      name: `Gringa de ${protein}`,
      category: 'Gringas',
      protein,
      priceCents: toCents(70),
      extraLabel: 'Gringa Especial',
      extraPriceCents: toCents(10),
      icon: '🧀',
      description: `Tortilla de harina grande rellena de queso fundido y ${protein.toLowerCase()} al momento.`,
    });
  });

  // 4. Volcanes ($22.00 c/u)
  PROTEINS.forEach((protein) => {
    add({
      name: `Volcán de ${protein}`,
      category: 'Volcanes',
      protein,
      priceCents: toCents(22),
      icon: '🌋',
      description: `Tostada crujiente a la plancha con cama de queso fundido y ${protein.toLowerCase()}.`,
    });
  });

  // 5. Indios ($22.00 c/u)
  PROTEINS.forEach((protein) => {
    add({
      name: `Indio de ${protein}`,
      category: 'Indios',
      protein,
      priceCents: toCents(22),
      icon: '🔥',
      description: `Especialidad dorada de la casa con queso gratinado y ${protein.toLowerCase()}.`,
    });
  });

  // 6. Bebidas — Aguas Frescas
  const aguas = [
    { name: 'Agua de Jamaica', price: 25, desc: 'Agua fresca natural de flor de jamaica (500ml).' },
    { name: 'Agua de Limón', price: 25, desc: 'Refrescante agua de limón recién exprimido (500ml).' },
    { name: 'Agua de Horchata', price: 25, desc: 'Horchata cremosa con canela estilo tradicional (500ml).' },
    { name: 'Agua Natural', price: 20, desc: 'Agua purificada fresca (500ml).' },
  ];
  aguas.forEach((b) => {
    add({
      name: b.name,
      category: 'Bebidas',
      protein: 'Aguas Frescas',
      priceCents: toCents(b.price),
      icon: '🥤',
      isDrink: true,
      description: b.desc,
    });
  });

  // 7. Bebidas — Refrescos 600ml ($25)
  const refrescos = [
    'Pepsi 600ml',
    'Pepsi Black 600ml',
    'Manzanita Sol 600ml',
    'Mirinda 600ml',
    '7UP 600ml',
    'Squirt 600ml',
    'Agua Epura 600ml',
    'Jarritos Mandarina 600ml',
    'Jarritos Tamarindo 600ml',
    'Jarritos Limón 600ml',
    'Jarritos Toronja 600ml',
  ];
  refrescos.forEach((name) => {
    add({
      name,
      category: 'Bebidas',
      protein: 'Refrescos 600ml',
      priceCents: toCents(25),
      icon: '🍾',
      isDrink: true,
      description: 'Bien frío, presentación de 600 ml.',
    });
  });

  // 8. Bebidas — Boing 500ml ($25)
  const boings = ['Mango', 'Guayaba', 'Fresa', 'Manzana'];
  boings.forEach((flavor) => {
    add({
      name: `Boing de ${flavor} 500ml`,
      category: 'Bebidas',
      protein: 'Boing 500ml',
      priceCents: toCents(25),
      icon: '🧃',
      isDrink: true,
      description: `Bebida de fruta Boing sabor ${flavor.toLowerCase()} de 500 ml.`,
    });
  });

  return items;
}

function buildSeedInventory() {
  return [
    { id: 'inv_bistec', name: 'Bistec', proteinKey: 'Bistec', level: 85, unit: 'Plancha', updatedAt: Date.now() },
    { id: 'inv_pastor', name: 'Pastor (Trompo)', proteinKey: 'Pastor', level: 90, unit: 'Trompo', updatedAt: Date.now() },
    { id: 'inv_chorizo', name: 'Chorizo', proteinKey: 'Chorizo', level: 75, unit: 'Plancha', updatedAt: Date.now() },
    { id: 'inv_barbacoa', name: 'Barbacoa', proteinKey: 'Barbacoa', level: 65, unit: 'Vaporera', updatedAt: Date.now() },
    { id: 'inv_tripa', name: 'Tripa', proteinKey: 'Tripa', level: 55, unit: 'Plancha', updatedAt: Date.now() },
    { id: 'inv_tortillas', name: 'Tortillas (Maíz/Harina)', proteinKey: '', level: 95, unit: 'Base', updatedAt: Date.now() },
  ];
}

/* ==========================================================================
   Utilidades UI Compartidas (Toasts y Modal de Confirmación sin alert/confirm)
   ========================================================================== */
export function escapeHTML(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function showToast(title, message = '', type = 'info', duration = 3800) {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.innerHTML = `
    <div>
      <div class="toast-title">${escapeHTML(title)}</div>
      ${message ? `<div class="toast-msg">${escapeHTML(message)}</div>` : ''}
    </div>
    <button type="button" style="color:var(--text-muted);font-weight:700;padding:2px 6px;" aria-label="Cerrar">✕</button>
  `;

  const remove = () => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateX(20px)';
    toast.style.transition = '0.18s ease';
    setTimeout(() => toast.remove(), 180);
  };

  toast.querySelector('button').addEventListener('click', remove);
  container.appendChild(toast);
  setTimeout(remove, duration);
}

export function showConfirmModal({ title, message, confirmText = 'Confirmar' }) {
  return new Promise((resolve) => {
    const modal = document.getElementById('modal-confirm');
    const titleEl = document.getElementById('confirm-title');
    const msgEl = document.getElementById('confirm-message');
    const okBtn = document.getElementById('btn-confirm-ok');

    if (!modal || !okBtn) {
      resolve(false);
      return;
    }

    titleEl.textContent = title;
    msgEl.textContent = message;
    okBtn.textContent = confirmText;
    modal.classList.remove('hidden');

    const cleanup = (result) => {
      modal.classList.add('hidden');
      okBtn.removeEventListener('click', onOk);
      modal.removeEventListener('click', onBackdrop);
      resolve(result);
    };

    const onOk = () => cleanup(true);
    const onBackdrop = (e) => {
      if (e.target === modal || e.target.closest('[data-close-modal="modal-confirm"]')) {
        cleanup(false);
      }
    };

    okBtn.addEventListener('click', onOk);
    modal.addEventListener('click', onBackdrop);
  });
}

/* ==========================================================================
   VesoStore — Motor de Estado y Persistencia Dual
   ========================================================================== */
class VesoStore {
  constructor() {
    this.mode = 'local'; // 'firebase' | 'local'
    this.fb = null;
    this.state = {
      menu: [],
      orders: [],
      inventory: [],
      audit: [],
    };
    this.listeners = new Set();
    this.readyPromise = null;
    this.channel = typeof BroadcastChannel !== 'undefined'
      ? new BroadcastChannel('veso_pos_sync')
      : null;
  }

  init() {
    if (this.readyPromise) return this.readyPromise;
    this.readyPromise = this._bootstrap();
    return this.readyPromise;
  }

  async _bootstrap() {
    this.fb = await initFirebaseServices();
    if (this.fb) {
      try {
        this.mode = 'firebase';
        await this._initFirebaseSync();
      } catch (err) {
        console.error('[VESO] Error conectando Firestore, usando respaldo local:', err);
        this.mode = 'local';
        this.fb = null;
        this._initLocalSync();
        showToast(
          'Aviso de Firestore',
          'Verifica que Cloud Firestore esté creado y con permisos de lectura/escritura. Operando en modo local.',
          'warn',
          6000
        );
      }
    } else {
      this.mode = 'local';
      this._initLocalSync();
    }
    this._emit('ready');
    return this.mode;
  }

  /* ---------- Modo Local (localStorage + BroadcastChannel) ---------- */
  _initLocalSync() {
    if (!localStorage.getItem(STORAGE_KEYS.menu)) {
      localStorage.setItem(STORAGE_KEYS.menu, JSON.stringify(buildSeedMenu()));
    }
    if (!localStorage.getItem(STORAGE_KEYS.inventory)) {
      localStorage.setItem(STORAGE_KEYS.inventory, JSON.stringify(buildSeedInventory()));
    }
    if (!localStorage.getItem(STORAGE_KEYS.orders)) {
      localStorage.setItem(STORAGE_KEYS.orders, JSON.stringify([]));
    }
    if (!localStorage.getItem(STORAGE_KEYS.audit)) {
      localStorage.setItem(STORAGE_KEYS.audit, JSON.stringify([]));
    }
    if (!localStorage.getItem(STORAGE_KEYS.counter)) {
      localStorage.setItem(STORAGE_KEYS.counter, '0');
    }

    this._loadLocalState();

    if (this.channel) {
      this.channel.onmessage = (event) => {
        if (event.data && event.data.type === 'sync') {
          this._loadLocalState();
          this._emit(event.data.reason || 'sync', event.data.payload);
        }
      };
    }

    window.addEventListener('storage', (e) => {
      if (Object.values(STORAGE_KEYS).includes(e.key)) {
        this._loadLocalState();
        this._emit('sync');
      }
    });
  }

  _loadLocalState() {
    const parse = (key, fallback) => {
      try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
      } catch {
        return fallback;
      }
    };

    this.state.menu = parse(STORAGE_KEYS.menu, buildSeedMenu());
    this.state.orders = parse(STORAGE_KEYS.orders, []).sort((a, b) => b.createdAt - a.createdAt);
    this.state.inventory = parse(STORAGE_KEYS.inventory, buildSeedInventory());
    this.state.audit = parse(STORAGE_KEYS.audit, []).sort((a, b) => b.timestamp - a.timestamp);
  }

  _saveLocal(key, data, reason = 'sync', payload = null) {
    localStorage.setItem(key, JSON.stringify(data));
    this._loadLocalState();
    this._emit(reason, payload);
    if (this.channel) {
      this.channel.postMessage({ type: 'sync', reason, payload });
    }
  }

  /* ---------- Modo Firebase Firestore en Tiempo Real ---------- */
  async _initFirebaseSync() {
    const { db, fs } = this.fb;

    // Seed inicial rápido con writeBatch si menu_items está vacía
    const menuSnap = await fs.getDocs(fs.collection(db, 'menu_items'));
    if (menuSnap.empty) {
      const seedMenu = buildSeedMenu();
      const batch = fs.writeBatch(db);
      seedMenu.forEach((item) => {
        batch.set(fs.doc(db, 'menu_items', item.id), item);
      });
      await batch.commit();
      this.state.menu = seedMenu;
    } else {
      this.state.menu = menuSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => String(a.id).localeCompare(String(b.id)));
    }

    const invSnap = await fs.getDocs(fs.collection(db, 'inventory'));
    if (invSnap.empty) {
      const seedInv = buildSeedInventory();
      const batch = fs.writeBatch(db);
      seedInv.forEach((inv) => {
        batch.set(fs.doc(db, 'inventory', inv.id), inv);
      });
      await batch.commit();
      this.state.inventory = seedInv;
    } else {
      this.state.inventory = invSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    }

    const onErr = (col) => (err) => {
      console.error(`[VESO Firestore ${col}]`, err);
    };

    fs.onSnapshot(
      fs.collection(db, 'menu_items'),
      (snap) => {
        this.state.menu = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => String(a.id).localeCompare(String(b.id)));
        this._emit('menu');
      },
      onErr('menu_items')
    );

    let ordersInitialized = false;
    fs.onSnapshot(
      fs.collection(db, 'orders'),
      (snap) => {
        const prevIds = new Set(this.state.orders.map((o) => o.id));
        const orders = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        const newest = ordersInitialized
          ? orders.find((o) => !prevIds.has(o.id) && o.status === 'pending')
          : null;
        ordersInitialized = true;
        this.state.orders = orders;
        this._emit(newest ? 'new_order' : 'orders', newest || null);
      },
      onErr('orders')
    );

    fs.onSnapshot(
      fs.collection(db, 'inventory'),
      (snap) => {
        this.state.inventory = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        this._emit('inventory');
      },
      onErr('inventory')
    );

    fs.onSnapshot(
      fs.collection(db, 'audit_logs'),
      (snap) => {
        this.state.audit = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
          .slice(0, 120);
        this._emit('audit');
      },
      onErr('audit_logs')
    );
  }

  /* ---------- Suscripción reactiva ---------- */
  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  _emit(reason, payload = null) {
    this.listeners.forEach((fn) => {
      try {
        fn(this.state, reason, payload);
      } catch (err) {
        console.error('[VESO Store listener error]', err);
      }
    });
  }

  /* ---------- Operaciones de Pedidos (orders) ---------- */
  async _nextFolio() {
    if (this.mode === 'firebase') {
      const { db, fs } = this.fb;
      const counterRef = fs.doc(db, 'meta', 'order_counter');
      const nextNum = await fs.runTransaction(db, async (tx) => {
        const snap = await tx.get(counterRef);
        const current = snap.exists() ? Number(snap.data().seq || 0) : 0;
        const next = current + 1;
        tx.set(counterRef, { seq: next }, { merge: true });
        return next;
      });
      return `#VESO-${String(nextNum).padStart(3, '0')}`;
    }

    const current = Number(localStorage.getItem(STORAGE_KEYS.counter) || '0');
    const next = current + 1;
    localStorage.setItem(STORAGE_KEYS.counter, String(next));
    return `#VESO-${String(next).padStart(3, '0')}`;
  }

  async createOrder({ customerName, modality, tableNumber, paymentMethod, items }) {
    const cleanItems = items.map((line) => {
      const unitCents = Math.round(Number(line.unitCents));
      const quantity = Math.max(1, Math.round(Number(line.quantity)));
      return {
        itemId: line.itemId,
        name: line.name,
        category: line.category,
        quantity,
        unitCents,
        lineTotalCents: calcLineTotalCents(unitCents, quantity),
        extraLabel: line.extraLabel || '',
        preparation: line.preparation || '',
        notes: (line.notes || '').trim(),
      };
    });

    const totalCents = cleanItems.reduce((sum, i) => sum + i.lineTotalCents, 0);
    const folio = await this._nextFolio();
    const now = Date.now();
    const order = {
      id: `ord_${now}_${Math.random().toString(36).slice(2, 6)}`,
      folio,
      customerName: customerName.trim(),
      modality,
      tableNumber: modality === 'Para Aquí' ? (tableNumber || '').trim() : '',
      paymentMethod,
      items: cleanItems,
      totalCents,
      status: 'pending', // pending | preparing | ready | delivered | cancelled
      kitchenNote: '',
      cancelReason: '',
      createdAt: now,
      startedAt: null,
      readyAt: null,
      completedAt: null,
      cancelledAt: null,
    };

    if (this.mode === 'firebase') {
      const { db, fs } = this.fb;
      await fs.setDoc(fs.doc(db, 'orders', order.id), order);
    } else {
      const orders = [order, ...this.state.orders];
      this._saveLocal(STORAGE_KEYS.orders, orders, 'new_order', order);
    }

    return order;
  }

  async updateOrderStatus(orderId, newStatus, { actorRole = 'Cocina', cancelReason = '' } = {}) {
    const existing = this.state.orders.find((o) => o.id === orderId);
    if (!existing) return null;

    const now = Date.now();
    const patch = { status: newStatus };
    if (newStatus === 'preparing' && !existing.startedAt) patch.startedAt = now;
    if (newStatus === 'ready' && !existing.readyAt) patch.readyAt = now;
    if (newStatus === 'delivered') patch.completedAt = now;
    if (newStatus === 'cancelled') {
      patch.cancelledAt = now;
      patch.cancelReason = cancelReason.trim() || 'Cancelado por cocina';
    }

    if (this.mode === 'firebase') {
      const { db, fs } = this.fb;
      await fs.updateDoc(fs.doc(db, 'orders', orderId), patch);
    } else {
      const updated = this.state.orders.map((o) => (o.id === orderId ? { ...o, ...patch } : o));
      this._saveLocal(STORAGE_KEYS.orders, updated, 'orders');
    }

    await this.addAuditLog(
      actorRole,
      `Pedido ${newStatus}`,
      `${existing.folio} (${existing.customerName})${cancelReason ? ` — Motivo: ${cancelReason}` : ''}`
    );
    return { ...existing, ...patch };
  }

  async updateKitchenNote(orderId, note, actorRole = 'Cocina') {
    const existing = this.state.orders.find((o) => o.id === orderId);
    if (!existing) return;

    const cleanNote = note.trim();
    if (this.mode === 'firebase') {
      const { db, fs } = this.fb;
      await fs.updateDoc(fs.doc(db, 'orders', orderId), { kitchenNote: cleanNote });
    } else {
      const updated = this.state.orders.map((o) =>
        o.id === orderId ? { ...o, kitchenNote: cleanNote } : o
      );
      this._saveLocal(STORAGE_KEYS.orders, updated, 'orders');
    }

    await this.addAuditLog(actorRole, 'Nota de cocina', `${existing.folio}: ${cleanNote || '(eliminada)'}`);
  }

  /* ---------- Operaciones de Menú (menu_items) ---------- */
  async toggleMenuItemAvailability(itemId, available, actorRole = 'Cocina') {
    const item = this.state.menu.find((m) => m.id === itemId);
    if (!item) return;

    if (this.mode === 'firebase') {
      const { db, fs } = this.fb;
      await fs.updateDoc(fs.doc(db, 'menu_items', itemId), { available: Boolean(available) });
    } else {
      const updated = this.state.menu.map((m) =>
        m.id === itemId ? { ...m, available: Boolean(available) } : m
      );
      this._saveLocal(STORAGE_KEYS.menu, updated, 'menu');
    }

    await this.addAuditLog(
      actorRole,
      available ? 'Producto reactivado' : 'Producto agotado (86)',
      item.name
    );
  }

  async toggleProteinAvailability(protein, available, actorRole = 'Cocina') {
    const targets = this.state.menu.filter(
      (m) => (m.protein || '').toLowerCase() === protein.toLowerCase()
    );
    if (!targets.length) return;

    if (this.mode === 'firebase') {
      const { db, fs } = this.fb;
      for (const m of targets) {
        await fs.updateDoc(fs.doc(db, 'menu_items', m.id), { available: Boolean(available) });
      }
    } else {
      const targetIds = new Set(targets.map((t) => t.id));
      const updated = this.state.menu.map((m) =>
        targetIds.has(m.id) ? { ...m, available: Boolean(available) } : m
      );
      this._saveLocal(STORAGE_KEYS.menu, updated, 'menu');
    }

    await this.addAuditLog(
      actorRole,
      available ? 'Proteína reactivada' : 'Proteína agotada (86)',
      `${protein} (${targets.length} platillos)`
    );
  }

  async saveMenuItem(data, actorRole = 'Admin') {
    const isEdit = Boolean(data.id);
    const id = data.id || `item_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    const existing = this.state.menu.find((m) => m.id === id);

    const record = {
      id,
      name: data.name.trim(),
      category: data.category,
      protein: (data.protein || '').trim(),
      priceCents: toCents(data.price),
      extraLabel: (data.extraLabel || '').trim(),
      extraPriceCents: toCents(data.extraPrice || 0),
      icon: (data.icon || '🌮').trim() || '🌮',
      description: (data.description || '').trim(),
      isDrink: data.category === 'Bebidas',
      available: existing ? existing.available : true,
    };

    if (this.mode === 'firebase') {
      const { db, fs } = this.fb;
      await fs.setDoc(fs.doc(db, 'menu_items', id), record, { merge: true });
    } else {
      const updated = isEdit
        ? this.state.menu.map((m) => (m.id === id ? record : m))
        : [...this.state.menu, record];
      this._saveLocal(STORAGE_KEYS.menu, updated, 'menu');
    }

    await this.addAuditLog(
      actorRole,
      isEdit ? 'Menú editado' : 'Menú creado',
      `${record.name} (${formatMXN(record.priceCents)})`
    );
    return record;
  }

  async deleteMenuItem(itemId, actorRole = 'Admin') {
    const existing = this.state.menu.find((m) => m.id === itemId);
    if (!existing) return;

    if (this.mode === 'firebase') {
      const { db, fs } = this.fb;
      await fs.deleteDoc(fs.doc(db, 'menu_items', itemId));
    } else {
      const updated = this.state.menu.filter((m) => m.id !== itemId);
      this._saveLocal(STORAGE_KEYS.menu, updated, 'menu');
    }

    await this.addAuditLog(actorRole, 'Menú eliminado', existing.name);
  }

  /* ---------- Operaciones de Inventario (inventory) ---------- */
  async updateInventoryLevel(invId, newLevel, actorRole = 'Cocina') {
    const level = Math.max(0, Math.min(100, Math.round(Number(newLevel))));
    const item = this.state.inventory.find((i) => i.id === invId);
    if (!item) return;

    const now = Date.now();
    if (this.mode === 'firebase') {
      const { db, fs } = this.fb;
      await fs.updateDoc(fs.doc(db, 'inventory', invId), { level, updatedAt: now });
    } else {
      const updated = this.state.inventory.map((i) =>
        i.id === invId ? { ...i, level, updatedAt: now } : i
      );
      this._saveLocal(STORAGE_KEYS.inventory, updated, 'inventory');
    }

    await this.addAuditLog(actorRole, 'Insumo actualizado', `${item.name}: ${level}%`);
  }

  /* ---------- Auditoría (audit_logs) ---------- */
  async addAuditLog(role, action, detail) {
    const entry = {
      id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
      role,
      action,
      detail,
    };

    if (this.mode === 'firebase') {
      const { db, fs } = this.fb;
      await fs.setDoc(fs.doc(db, 'audit_logs', entry.id), entry);
    } else {
      const logs = [entry, ...this.state.audit].slice(0, 120);
      this._saveLocal(STORAGE_KEYS.audit, logs, 'audit');
    }
  }
}

export const store = new VesoStore();
