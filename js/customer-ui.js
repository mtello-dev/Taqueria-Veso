/**
 * ============================================================================
 * Taquería VESO — Módulo A: Interfaz Pública para Clientes
 * ============================================================================
 */

import { APP_CONFIG } from './firebase-config.js';
import {
  store,
  CATEGORIES,
  PREPARATIONS,
  formatMXN,
  calcItemUnitCents,
  calcLineTotalCents,
  escapeHTML,
  showToast,
} from './store.js';

const CART_KEY = 'veso_customer_cart_v1';
const ACTIVE_ORDER_KEY = 'veso_active_order_id_v1';

const uiState = {
  selectedCategory: 'Todos',
  searchQuery: '',
  hideSoldOut: false,
  cart: loadCart(),
  modality: 'Para Aquí',
  paymentMethod: 'Efectivo',
  activeConfigItem: null,
  configQty: 1,
  configExtra: false,
  configPrep: 'Con Todo',
  trackedOrderId: localStorage.getItem(ACTIVE_ORDER_KEY) || null,
};

function loadCart() {
  try {
    const raw = localStorage.getItem(CART_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveCart() {
  localStorage.setItem(CART_KEY, JSON.stringify(uiState.cart));
}

/* ==========================================================================
   Inicialización
   ========================================================================== */
async function initCustomerUI() {
  const yearEl = document.getElementById('footer-year');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  bindEvents();
  renderCategoryTabs();

  const mode = await store.init();
  const syncLabel = document.getElementById('customer-sync-label');
  if (syncLabel) {
    syncLabel.textContent = mode === 'firebase' ? 'Firestore en vivo' : 'En vivo (Local)';
  }

  renderMenu();
  renderCartUI();
  renderActiveOrderBanner();

  store.subscribe((state, reason) => {
    if (reason === 'menu' || reason === 'sync' || reason === 'ready') {
      renderMenu();
    }
    if (reason === 'orders' || reason === 'new_order' || reason === 'sync' || reason === 'ready') {
      renderActiveOrderBanner();
      const trackerModal = document.getElementById('modal-order-tracker');
      if (trackerModal && !trackerModal.classList.contains('hidden') && uiState.trackedOrderId) {
        renderOrderTrackerModal(uiState.trackedOrderId);
      }
    }
  });
}

/* ==========================================================================
   Renderizado de Categorías y Menú Interactivo
   ========================================================================== */
function renderCategoryTabs() {
  const container = document.getElementById('category-tabs');
  if (!container) return;

  container.innerHTML = CATEGORIES.map(
    (cat) => `
      <button
        type="button"
        class="tab-btn ${uiState.selectedCategory === cat ? 'active' : ''}"
        data-category="${escapeHTML(cat)}"
        role="tab"
        aria-selected="${uiState.selectedCategory === cat}"
      >
        ${escapeHTML(cat)}
      </button>
    `
  ).join('');
}

function renderMenu() {
  const grid = document.getElementById('menu-grid');
  const statsBadge = document.getElementById('menu-stats-badge');
  if (!grid) return;

  const query = uiState.searchQuery.trim().toLowerCase();
  const allItems = store.state.menu || [];
  const availableCount = allItems.filter((i) => i.available).length;

  if (statsBadge) {
    statsBadge.textContent = `${availableCount} de ${allItems.length} disponibles`;
  }

  const filtered = allItems.filter((item) => {
    if (uiState.selectedCategory !== 'Todos' && item.category !== uiState.selectedCategory) {
      return false;
    }
    if (uiState.hideSoldOut && !item.available) {
      return false;
    }
    if (query) {
      const haystack = `${item.name} ${item.category} ${item.protein || ''} ${item.description || ''}`.toLowerCase();
      return haystack.includes(query);
    }
    return true;
  });

  if (!filtered.length) {
    grid.innerHTML = `
      <div style="grid-column:1/-1;text-align:center;padding:40px 20px;background:var(--bg-surface);border:1px solid var(--border-subtle);border-radius:var(--radius-md);">
        <div style="font-size:2rem;margin-bottom:8px;">🌮</div>
        <strong>No encontramos platillos con ese filtro</strong>
        <p style="color:var(--text-secondary);font-size:0.88rem;margin-top:4px;">Prueba otra categoría o limpia tu búsqueda.</p>
      </div>
    `;
    return;
  }

  grid.innerHTML = filtered
    .map((item) => {
      const soldOut = !item.available;
      const hasExtra = Boolean(item.extraLabel && item.extraPriceCents > 0);
      return `
        <article class="menu-card ${soldOut ? 'sold-out' : ''}" data-item-id="${escapeHTML(item.id)}">
          <div>
            <div class="menu-card-top">
              <div class="menu-card-icon">${escapeHTML(item.icon || '🌮')}</div>
              <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px;">
                <span class="badge ${soldOut ? 'badge-danger' : 'badge-muted'}">
                  ${soldOut ? 'Agotado' : escapeHTML(item.category)}
                </span>
                ${item.protein && !soldOut ? `<span style="font-size:0.72rem;color:var(--text-muted);">${escapeHTML(item.protein)}</span>` : ''}
              </div>
            </div>
            <h3 class="menu-card-title" style="margin-top:10px;">${escapeHTML(item.name)}</h3>
            <p class="menu-card-desc">${escapeHTML(item.description || 'Preparado al momento.')}</p>
          </div>

          <div class="menu-card-footer">
            <div>
              <span class="price-tag">${formatMXN(item.priceCents)}</span>
              ${hasExtra ? `<span class="price-extra-hint">+ ${escapeHTML(item.extraLabel)} (${formatMXN(item.extraPriceCents)})</span>` : ''}
            </div>
            <button
              type="button"
              class="btn btn-sm ${soldOut ? 'btn-secondary' : 'btn-primary'}"
              data-open-config="${escapeHTML(item.id)}"
              ${soldOut ? 'disabled' : ''}
            >
              ${soldOut ? 'Agotado' : '+ Agregar'}
            </button>
          </div>
        </article>
      `;
    })
    .join('');
}

/* ==========================================================================
   Configurador de Producto
   ========================================================================== */
function openProductConfigurator(itemId) {
  const item = store.state.menu.find((m) => m.id === itemId);
  if (!item || !item.available) {
    showToast('Producto agotado', 'Este platillo se encuentra pausado en cocina.', 'warn');
    return;
  }

  uiState.activeConfigItem = item;
  uiState.configQty = 1;
  uiState.configExtra = false;
  uiState.configPrep = item.isDrink ? '' : 'Con Todo';

  document.getElementById('config-modal-title').textContent = `${item.icon || '🌮'} ${item.name}`;
  document.getElementById('config-modal-subtitle').textContent = `${item.category} • Precio base ${formatMXN(item.priceCents)}`;
  document.getElementById('config-qty-value').textContent = '1';
  document.getElementById('config-notes').value = '';

  // Extra opcional
  const extraSec = document.getElementById('config-extra-section');
  const extraToggle = document.getElementById('config-extra-toggle');
  if (item.extraLabel && item.extraPriceCents > 0) {
    extraSec.classList.remove('hidden');
    extraToggle.classList.remove('active');
    document.getElementById('config-extra-name').textContent = item.extraLabel;
    document.getElementById('config-extra-price').textContent = `+${formatMXN(item.extraPriceCents)}`;
  } else {
    extraSec.classList.add('hidden');
  }

  // Preparación (solo alimentos)
  const prepSec = document.getElementById('config-prep-section');
  const prepChips = document.getElementById('config-prep-chips');
  if (item.isDrink) {
    prepSec.classList.add('hidden');
  } else {
    prepSec.classList.remove('hidden');
    prepChips.innerHTML = PREPARATIONS.map(
      (prep) => `
        <button type="button" class="chip ${prep === 'Con Todo' ? 'selected' : ''}" data-prep="${escapeHTML(prep)}">
          ${escapeHTML(prep)}
        </button>
      `
    ).join('');
  }

  updateConfigSubtotal();
  document.getElementById('modal-product-config').classList.remove('hidden');
}

function updateConfigSubtotal() {
  const item = uiState.activeConfigItem;
  if (!item) return;
  const unitCents = calcItemUnitCents(item, uiState.configExtra);
  const lineTotal = calcLineTotalCents(unitCents, uiState.configQty);
  document.getElementById('config-subtotal').textContent = formatMXN(lineTotal);
}

function confirmAddToCart() {
  const item = uiState.activeConfigItem;
  if (!item) return;

  // Revalidar disponibilidad en tiempo real
  const freshItem = store.state.menu.find((m) => m.id === item.id);
  if (!freshItem || !freshItem.available) {
    showToast('Producto agotado', 'Cocina acaba de agotar este platillo.', 'error');
    document.getElementById('modal-product-config').classList.add('hidden');
    return;
  }

  const notes = document.getElementById('config-notes').value.trim();
  const unitCents = calcItemUnitCents(freshItem, uiState.configExtra);
  const extraLabel = uiState.configExtra ? freshItem.extraLabel : '';
  const preparation = freshItem.isDrink ? '' : uiState.configPrep;

  // Fusionar si existe línea idéntica en el carrito
  const existingIdx = uiState.cart.findIndex(
    (c) =>
      c.itemId === freshItem.id &&
      c.extraLabel === extraLabel &&
      c.preparation === preparation &&
      c.notes === notes
  );

  if (existingIdx >= 0) {
    uiState.cart[existingIdx].quantity += uiState.configQty;
  } else {
    uiState.cart.push({
      cartLineId: `line_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      itemId: freshItem.id,
      name: freshItem.name,
      category: freshItem.category,
      quantity: uiState.configQty,
      unitCents,
      extraLabel,
      preparation,
      notes,
    });
  }

  saveCart();
  renderCartUI();
  document.getElementById('modal-product-config').classList.add('hidden');
  showToast('Agregado al pedido', `${uiState.configQty}x ${freshItem.name}`, 'success', 2400);
}

/* ==========================================================================
   Carrito Inteligente y Envío Dual (KDS + WhatsApp)
   ========================================================================== */
function getCartTotals() {
  const totalCount = uiState.cart.reduce((sum, i) => sum + i.quantity, 0);
  const totalCents = uiState.cart.reduce((sum, i) => sum + calcLineTotalCents(i.unitCents, i.quantity), 0);
  return { totalCount, totalCents };
}

function renderCartUI() {
  const { totalCount, totalCents } = getCartTotals();

  // Contadores en navbar y barra flotante
  const navCount = document.getElementById('nav-cart-count');
  if (navCount) navCount.textContent = String(totalCount);

  const floatingBar = document.getElementById('floating-cart-bar');
  if (floatingBar) {
    if (totalCount > 0) {
      floatingBar.classList.remove('hidden');
      document.getElementById('floating-cart-summary').textContent =
        `🛒 ${totalCount} ${totalCount === 1 ? 'artículo' : 'artículos'}`;
      document.getElementById('floating-cart-total').textContent = `${formatMXN(totalCents)} →`;
    } else {
      floatingBar.classList.add('hidden');
    }
  }

  // Contenido del Drawer
  const itemsEl = document.getElementById('cart-items-container');
  const formEl = document.getElementById('cart-checkout-form');
  const totalEl = document.getElementById('cart-total-display');
  const submitBtn = document.getElementById('btn-submit-order');

  if (totalEl) totalEl.textContent = formatMXN(totalCents);

  if (!uiState.cart.length) {
    if (itemsEl) {
      itemsEl.innerHTML = `
        <div style="text-align:center;padding:36px 12px;color:var(--text-secondary);">
          <div style="font-size:2.4rem;margin-bottom:8px;">🛒</div>
          <strong style="color:var(--text-primary);">Tu pedido está vacío</strong>
          <p style="font-size:0.86rem;margin-top:4px;">Agrega tacos, tortas, gringas o bebidas desde el menú.</p>
        </div>
      `;
    }
    if (formEl) formEl.classList.add('hidden');
    if (submitBtn) submitBtn.disabled = true;
    return;
  }

  if (formEl) formEl.classList.remove('hidden');
  if (submitBtn) submitBtn.disabled = false;

  if (itemsEl) {
    itemsEl.innerHTML = uiState.cart
      .map((line) => {
        const lineTotal = calcLineTotalCents(line.unitCents, line.quantity);
        const tags = [
          line.extraLabel ? `⭐ ${line.extraLabel}` : '',
          line.preparation ? line.preparation : '',
          line.notes ? `Nota: "${line.notes}"` : '',
        ].filter(Boolean);

        return `
          <div class="cart-item" data-line-id="${escapeHTML(line.cartLineId)}">
            <div class="cart-item-top">
              <div>
                <strong>${escapeHTML(line.name)}</strong>
                ${tags.length ? `<div class="cart-item-meta">${escapeHTML(tags.join(' • '))}</div>` : ''}
              </div>
              <button type="button" style="color:var(--status-cancelled);font-size:0.85rem;font-weight:700;" data-cart-remove="${escapeHTML(line.cartLineId)}" aria-label="Eliminar">✕</button>
            </div>
            <div class="cart-item-bottom">
              <div class="qty-stepper" style="padding:2px 6px;gap:8px;">
                <button type="button" data-cart-dec="${escapeHTML(line.cartLineId)}">−</button>
                <span>${line.quantity}</span>
                <button type="button" data-cart-inc="${escapeHTML(line.cartLineId)}">+</button>
              </div>
              <strong style="font-family:var(--font-mono);color:var(--accent-lime);">${formatMXN(lineTotal)}</strong>
            </div>
          </div>
        `;
      })
      .join('');
  }
}

async function submitCustomerOrder() {
  if (!uiState.cart.length) return;

  const nameInput = document.getElementById('checkout-name');
  const tableInput = document.getElementById('checkout-table');
  const customerName = nameInput.value.trim();

  if (!customerName) {
    showToast('Falta tu nombre', 'Por favor escribe tu nombre para identificar tu comanda.', 'warn');
    nameInput.focus();
    return;
  }

  // Verificar que ningún producto del carrito se haya agotado justo antes de enviar
  const soldOutItems = uiState.cart.filter((line) => {
    const m = store.state.menu.find((item) => item.id === line.itemId);
    return m && !m.available;
  });
  if (soldOutItems.length) {
    showToast(
      'Producto agotado',
      `Elimina los productos agotados antes de enviar: ${soldOutItems.map((s) => s.name).join(', ')}`,
      'error',
      5000
    );
    return;
  }

  const submitBtn = document.getElementById('btn-submit-order');
  submitBtn.disabled = true;
  submitBtn.textContent = 'Enviando a cocina...';

  try {
    const order = await store.createOrder({
      customerName,
      modality: uiState.modality,
      tableNumber: tableInput.value.trim(),
      paymentMethod: uiState.paymentMethod,
      items: uiState.cart,
    });

    uiState.cart = [];
    saveCart();
    renderCartUI();

    uiState.trackedOrderId = order.id;
    localStorage.setItem(ACTIVE_ORDER_KEY, order.id);

    document.getElementById('drawer-cart').classList.add('hidden');
    renderActiveOrderBanner();
    renderOrderTrackerModal(order.id);
    document.getElementById('modal-order-tracker').classList.remove('hidden');

    showToast('¡Pedido enviado a cocina!', `Tu folio es ${order.folio}`, 'success', 4500);
  } catch (err) {
    console.error(err);
    showToast('Error al enviar', 'No se pudo registrar el pedido. Intenta nuevamente.', 'error');
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = '🔥 Enviar Pedido a Cocina';
  }
}

/* ==========================================================================
   Seguimiento en Vivo del Pedido y Comprobante WhatsApp
   ========================================================================== */
const STATUS_META = {
  pending: { label: 'Pendiente en Cocina', badge: 'badge-fire', step: 1 },
  preparing: { label: 'En Preparación 🔥', badge: 'badge-gold', step: 2 },
  ready: { label: '¡Listo para Entregar!', badge: 'badge-lime', step: 3 },
  delivered: { label: 'Entregado', badge: 'badge-muted', step: 4 },
  cancelled: { label: 'Cancelado', badge: 'badge-danger', step: 0 },
};

function renderActiveOrderBanner() {
  const banner = document.getElementById('active-order-banner');
  if (!banner) return;

  if (!uiState.trackedOrderId) {
    banner.classList.add('hidden');
    return;
  }

  const order = store.state.orders.find((o) => o.id === uiState.trackedOrderId);
  if (!order) {
    banner.classList.add('hidden');
    return;
  }

  const meta = STATUS_META[order.status] || STATUS_META.pending;
  document.getElementById('banner-order-folio').textContent = order.folio;
  const statusEl = document.getElementById('banner-order-status');
  statusEl.className = `badge ${meta.badge}`;
  statusEl.textContent = meta.label;
  banner.classList.remove('hidden');
}

function renderOrderTrackerModal(orderId) {
  const order = store.state.orders.find((o) => o.id === orderId);
  const body = document.getElementById('tracker-modal-body');
  const title = document.getElementById('tracker-folio-title');
  const waBtn = document.getElementById('btn-tracker-whatsapp');
  if (!order || !body) return;

  title.textContent = `${order.folio} — ${order.customerName}`;
  const meta = STATUS_META[order.status] || STATUS_META.pending;

  const steps = [
    { key: 'pending', label: '1. Recibido', num: 1 },
    { key: 'preparing', label: '2. Plancha', num: 2 },
    { key: 'ready', label: '3. Listo', num: 3 },
    { key: 'delivered', label: '4. Entregado', num: 4 },
  ];

  const stepsHtml =
    order.status === 'cancelled'
      ? `<div class="kds-note-box" style="border-color:var(--status-cancelled);color:var(--status-cancelled);background:rgba(239,83,80,0.12);">
           ❌ Pedido cancelado${order.cancelReason ? `: ${escapeHTML(order.cancelReason)}` : ''}.
         </div>`
      : `<div class="tracker-steps">
          ${steps
            .map((s) => {
              const cls =
                meta.step > s.num ? 'done' : meta.step === s.num ? 'current' : '';
              return `<div class="tracker-step ${cls}">${s.label}</div>`;
            })
            .join('')}
        </div>`;

  const itemsHtml = order.items
    .map((i) => {
      const details = [i.extraLabel, i.preparation, i.notes].filter(Boolean).join(' • ');
      return `
        <div style="display:flex;justify-content:space-between;gap:10px;padding:6px 0;border-bottom:1px dashed var(--border-subtle);font-size:0.88rem;">
          <div>
            <strong>${i.quantity}x ${escapeHTML(i.name)}</strong>
            ${details ? `<div style="font-size:0.78rem;color:var(--text-secondary);">${escapeHTML(details)}</div>` : ''}
          </div>
          <span style="font-family:var(--font-mono);color:var(--accent-lime);">${formatMXN(i.lineTotalCents)}</span>
        </div>
      `;
    })
    .join('');

  body.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
      <span class="badge ${meta.badge}">${meta.label}</span>
      <span style="font-size:0.82rem;color:var(--text-secondary);">
        ${escapeHTML(order.modality)}${order.tableNumber ? ` (${escapeHTML(order.tableNumber)})` : ''} • ${escapeHTML(order.paymentMethod)}
      </span>
    </div>
    ${stepsHtml}
    <div>
      <strong style="font-size:0.85rem;color:var(--text-secondary);display:block;margin-bottom:6px;">Detalle de tu orden</strong>
      ${itemsHtml}
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;padding-top:6px;">
      <strong>Total</strong>
      <strong class="price-tag">${formatMXN(order.totalCents)}</strong>
    </div>
  `;

  if (waBtn) {
    waBtn.onclick = () => openWhatsAppReceipt(order);
  }
}

function openWhatsAppReceipt(order) {
  const lines = [
    `🌮 *PEDIDO ${APP_CONFIG.restaurantName.toUpperCase()}*`,
    `*Folio:* ${order.folio}`,
    `*Cliente:* ${order.customerName}`,
    `*Modalidad:* ${order.modality}${order.tableNumber ? ` (${order.tableNumber})` : ''}`,
    `*Pago estimado:* ${order.paymentMethod}`,
    `────────────────────`,
    ...order.items.map((i) => {
      const extra = i.extraLabel ? ` [${i.extraLabel}]` : '';
      const prep = i.preparation ? ` (${i.preparation})` : '';
      const note = i.notes ? ` — Nota: ${i.notes}` : '';
      return `• ${i.quantity}x ${i.name}${extra}${prep}${note} = ${formatMXN(i.lineTotalCents)}`;
    }),
    `────────────────────`,
    `*TOTAL: ${formatMXN(order.totalCents)}*`,
    `¡Gracias por tu pedido en Taquería VESO! 🔥`,
  ];

  const url = `https://wa.me/${APP_CONFIG.whatsappNumber}?text=${encodeURIComponent(lines.join('\n'))}`;
  window.open(url, '_blank', 'noopener,noreferrer');
}

/* ==========================================================================
   Eventos del DOM (Cliente)
   ========================================================================== */
function bindEvents() {
  // Categorías
  document.getElementById('category-tabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-category]');
    if (!btn) return;
    uiState.selectedCategory = btn.dataset.category;
    renderCategoryTabs();
    renderMenu();
  });

  // Búsqueda y ocultar agotados
  document.getElementById('menu-search-input')?.addEventListener('input', (e) => {
    uiState.searchQuery = e.target.value;
    renderMenu();
  });

  document.getElementById('toggle-hide-soldout')?.addEventListener('change', (e) => {
    uiState.hideSoldOut = e.target.checked;
    renderMenu();
  });

  // Abrir configurador al hacer clic en tarjeta del menú
  document.getElementById('menu-grid')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-open-config]');
    if (!btn || btn.disabled) return;
    openProductConfigurator(btn.dataset.openConfig);
  });

  // Controles del configurador
  document.getElementById('config-qty-minus')?.addEventListener('click', () => {
    if (uiState.configQty > 1) {
      uiState.configQty--;
      document.getElementById('config-qty-value').textContent = String(uiState.configQty);
      updateConfigSubtotal();
    }
  });

  document.getElementById('config-qty-plus')?.addEventListener('click', () => {
    if (uiState.configQty < 50) {
      uiState.configQty++;
      document.getElementById('config-qty-value').textContent = String(uiState.configQty);
      updateConfigSubtotal();
    }
  });

  document.getElementById('config-extra-toggle')?.addEventListener('click', (e) => {
    uiState.configExtra = !uiState.configExtra;
    e.currentTarget.classList.toggle('active', uiState.configExtra);
    updateConfigSubtotal();
  });

  document.getElementById('config-prep-chips')?.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-prep]');
    if (!chip) return;
    uiState.configPrep = chip.dataset.prep;
    document.querySelectorAll('#config-prep-chips .chip').forEach((c) => {
      c.classList.toggle('selected', c === chip);
    });
  });

  document.getElementById('btn-confirm-add-cart')?.addEventListener('click', confirmAddToCart);

  // Abrir carrito
  const openCart = () => document.getElementById('drawer-cart')?.classList.remove('hidden');
  document.getElementById('btn-open-cart-nav')?.addEventListener('click', openCart);
  document.getElementById('floating-cart-bar')?.addEventListener('click', openCart);
  document.getElementById('btn-hero-order')?.addEventListener('click', () => {
    if (uiState.cart.length > 0) {
      openCart();
    } else {
      document.getElementById('menu')?.scrollIntoView({ behavior: 'smooth' });
    }
  });

  // Acciones dentro del carrito
  document.getElementById('cart-items-container')?.addEventListener('click', (e) => {
    const inc = e.target.closest('[data-cart-inc]');
    const dec = e.target.closest('[data-cart-dec]');
    const rem = e.target.closest('[data-cart-remove]');

    if (inc) {
      const line = uiState.cart.find((c) => c.cartLineId === inc.dataset.cartInc);
      if (line && line.quantity < 50) {
        line.quantity++;
        saveCart();
        renderCartUI();
      }
    } else if (dec) {
      const line = uiState.cart.find((c) => c.cartLineId === dec.dataset.cartDec);
      if (line) {
        line.quantity--;
        if (line.quantity <= 0) {
          uiState.cart = uiState.cart.filter((c) => c.cartLineId !== line.cartLineId);
        }
        saveCart();
        renderCartUI();
      }
    } else if (rem) {
      uiState.cart = uiState.cart.filter((c) => c.cartLineId !== rem.dataset.cartRemove);
      saveCart();
      renderCartUI();
    }
  });

  // Modalidad y Pago
  document.getElementById('checkout-modality-chips')?.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-modality]');
    if (!chip) return;
    uiState.modality = chip.dataset.modality;
    document.querySelectorAll('#checkout-modality-chips .chip').forEach((c) => {
      c.classList.toggle('selected', c === chip);
    });
    document.getElementById('checkout-table-group').classList.toggle('hidden', uiState.modality !== 'Para Aquí');
  });

  document.getElementById('checkout-payment-chips')?.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-payment]');
    if (!chip) return;
    uiState.paymentMethod = chip.dataset.payment;
    document.querySelectorAll('#checkout-payment-chips .chip').forEach((c) => {
      c.classList.toggle('selected', c === chip);
    });
  });

  document.getElementById('btn-submit-order')?.addEventListener('click', submitCustomerOrder);

  // Seguimiento de pedido activo y búsqueda por folio
  document.getElementById('btn-open-active-tracker')?.addEventListener('click', () => {
    if (!uiState.trackedOrderId) return;
    renderOrderTrackerModal(uiState.trackedOrderId);
    document.getElementById('modal-order-tracker').classList.remove('hidden');
  });

  document.getElementById('btn-track-folio')?.addEventListener('click', () => {
    document.getElementById('lookup-folio-input').value = '';
    document.getElementById('lookup-folio-error').textContent = '';
    document.getElementById('modal-folio-lookup').classList.remove('hidden');
    document.getElementById('lookup-folio-input').focus();
  });

  document.getElementById('btn-confirm-lookup')?.addEventListener('click', () => {
    const raw = document.getElementById('lookup-folio-input').value.trim().toUpperCase();
    const errEl = document.getElementById('lookup-folio-error');
    if (!raw) {
      errEl.textContent = 'Ingresa un número de folio.';
      return;
    }
    const normalized = raw.startsWith('#VESO-')
      ? raw
      : `#VESO-${raw.replace(/\D/g, '').padStart(3, '0')}`;

    const found = store.state.orders.find((o) => o.folio.toUpperCase() === normalized);
    if (!found) {
      errEl.textContent = `No se encontró el pedido ${normalized}.`;
      return;
    }

    uiState.trackedOrderId = found.id;
    localStorage.setItem(ACTIVE_ORDER_KEY, found.id);
    document.getElementById('modal-folio-lookup').classList.add('hidden');
    renderActiveOrderBanner();
    renderOrderTrackerModal(found.id);
    document.getElementById('modal-order-tracker').classList.remove('hidden');
  });

  // Cierre genérico de modales / drawers
  document.addEventListener('click', (e) => {
    const closeTarget = e.target.closest('[data-close-modal]');
    if (closeTarget) {
      document.getElementById(closeTarget.dataset.closeModal)?.classList.add('hidden');
      return;
    }
    if (e.target.classList.contains('modal-backdrop') || e.target.classList.contains('drawer-backdrop')) {
      e.target.classList.add('hidden');
    }
  });
}

initCustomerUI();
