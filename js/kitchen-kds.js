/**
 * ============================================================================
 * Taquería VESO — Módulo B: Panel Operativo KDS y Administración
 * ============================================================================
 */

import { APP_CONFIG } from './firebase-config.js';
import {
  store,
  PROTEINS,
  formatMXN,
  fromCents,
  escapeHTML,
  showToast,
  showConfirmModal,
} from './store.js';
import { audioAlerts } from './audio-alerts.js';

const SESSION_KEY = 'veso_staff_session_v1';

const kdsState = {
  session: loadSession(), // { role: 'Cocina' | 'Admin', loggedAt }
  activeTab: 'board',
  pinBuffer: '',
  showClosedOrders: false,
  menuSearch: '',
  menuCatFilter: 'Todos',
  analyticsDate: getLocalDateISO(new Date()),
  analyticsStatus: 'all',
  timerInterval: null,
  knownOrderIds: new Set(),
  slaAlertedIds: new Set(),
  promptCallback: null,
};

function loadSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveSession(session) {
  kdsState.session = session;
  if (session) {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } else {
    sessionStorage.removeItem(SESSION_KEY);
  }
}

function getLocalDateISO(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatTime(ts) {
  if (!ts) return '--:--';
  return new Date(ts).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
}

function formatDateTime(ts) {
  if (!ts) return '-';
  return new Date(ts).toLocaleString('es-MX', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDuration(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/* ==========================================================================
   Inicialización
   ========================================================================== */
async function initKDS() {
  bindKDSEvents();
  renderPinDots();
  updateSoundButton();

  const dateInput = document.getElementById('analytics-date-filter');
  if (dateInput) dateInput.value = kdsState.analyticsDate;

  const mode = await store.init();
  const syncEl = document.getElementById('kds-sync-status');
  if (syncEl) {
    syncEl.textContent =
      mode === 'firebase'
        ? 'Firebase Firestore conectado en tiempo real'
        : 'Modo Respaldo Local (Sync en tiempo real entre pestañas)';
  }

  // Registrar IDs iniciales para no disparar timbre por pedidos viejos al cargar
  store.state.orders.forEach((o) => kdsState.knownOrderIds.add(o.id));

  if (kdsState.session) {
    enterKDSView();
  }

  store.subscribe((state, reason, payload) => {
    // Detectar nuevo pedido entrante
    const newOrders = state.orders.filter(
      (o) => !kdsState.knownOrderIds.has(o.id) && o.status === 'pending'
    );
    state.orders.forEach((o) => kdsState.knownOrderIds.add(o.id));

    if ((reason === 'new_order' || newOrders.length > 0) && isKDSVisible()) {
      const latest = payload || newOrders[0];
      audioAlerts.playNewOrderAlert();
      showToast(
        '🔔 ¡Nueva Comanda!',
        latest ? `${latest.folio} — ${latest.customerName} (${formatMXN(latest.totalCents)})` : 'Nuevo pedido en cocina',
        'warn',
        5500
      );
    }

    if (isKDSVisible()) {
      renderAllKDS();
    }
  });
}

function isKDSVisible() {
  const view = document.getElementById('kds-view');
  return Boolean(view && !view.classList.contains('hidden'));
}

/* ==========================================================================
   Autenticación por PIN POS
   ========================================================================== */
function openPinModal() {
  if (kdsState.session) {
    enterKDSView();
    return;
  }
  kdsState.pinBuffer = '';
  renderPinDots();
  document.getElementById('pin-error-msg').textContent = '';
  document.getElementById('modal-pin').classList.remove('hidden');
}

function renderPinDots() {
  const container = document.getElementById('pin-dots');
  if (!container) return;
  const len = Math.max(4, kdsState.pinBuffer.length);
  const dots = [];
  for (let i = 0; i < Math.min(6, len); i++) {
    dots.push(`<span class="pin-dot ${i < kdsState.pinBuffer.length ? 'filled' : ''}"></span>`);
  }
  container.innerHTML = dots.join('');
}

function handlePinKey(key) {
  const errEl = document.getElementById('pin-error-msg');
  errEl.textContent = '';

  if (key === 'clear') {
    kdsState.pinBuffer = '';
    audioAlerts.playPinTone();
    renderPinDots();
    return;
  }
  if (key === 'back') {
    kdsState.pinBuffer = kdsState.pinBuffer.slice(0, -1);
    audioAlerts.playPinTone();
    renderPinDots();
    return;
  }
  if (/^\d$/.test(key) && kdsState.pinBuffer.length < 6) {
    kdsState.pinBuffer += key;
    audioAlerts.playPinTone();
    renderPinDots();
  }
}

function submitPin() {
  const pin = kdsState.pinBuffer;
  const errEl = document.getElementById('pin-error-msg');

  if (pin === APP_CONFIG.pins.admin) {
    saveSession({ role: 'Admin', loggedAt: Date.now() });
  } else if (pin === APP_CONFIG.pins.kitchen) {
    saveSession({ role: 'Cocina', loggedAt: Date.now() });
  } else {
    audioAlerts.playPinTone(true);
    errEl.textContent = 'PIN incorrecto. Intenta nuevamente.';
    kdsState.pinBuffer = '';
    renderPinDots();
    return;
  }

  document.getElementById('modal-pin').classList.add('hidden');
  kdsState.pinBuffer = '';
  renderPinDots();
  audioAlerts.playStatusChime();
  store.addAuditLog(kdsState.session.role, 'Inicio de sesión KDS', 'Acceso por PIN exitoso');
  enterKDSView();
}

function enterKDSView() {
  document.getElementById('customer-view').classList.add('hidden');
  document.getElementById('kds-view').classList.remove('hidden');

  const roleBadge = document.getElementById('kds-role-badge');
  if (roleBadge && kdsState.session) {
    roleBadge.textContent = kdsState.session.role;
    roleBadge.className = `badge ${kdsState.session.role === 'Admin' ? 'badge-lime' : 'badge-gold'}`;
  }

  renderAllKDS();
  startSLATimerLoop();
}

function exitKDSView(logout = false) {
  stopSLATimerLoop();
  if (logout) {
    if (kdsState.session) {
      store.addAuditLog(kdsState.session.role, 'Cierre de sesión KDS', 'Salida manual');
    }
    saveSession(null);
    showToast('Sesión cerrada', 'Has salido del panel operativo.', 'info', 2500);
  }
  document.getElementById('kds-view').classList.add('hidden');
  document.getElementById('customer-view').classList.remove('hidden');
}

function updateSoundButton() {
  const btn = document.getElementById('btn-kds-sound');
  if (!btn) return;
  const muted = audioAlerts.isMuted();
  btn.textContent = muted ? '🔇 Sonido: OFF' : '🔊 Sonido: ON';
}

/* ==========================================================================
   Renderizado General del KDS
   ========================================================================== */
function renderAllKDS() {
  renderKanbanBoard();
  if (kdsState.activeTab === 'menu') renderKDSMenuTab();
  if (kdsState.activeTab === 'inventory') renderInventoryTab();
  if (kdsState.activeTab === 'analytics') renderAnalyticsTab();
}

function switchKDSTab(tabName) {
  kdsState.activeTab = tabName;
  document.querySelectorAll('[data-kds-tab]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.kdsTab === tabName);
  });

  ['board', 'menu', 'inventory', 'analytics'].forEach((t) => {
    document.getElementById(`kds-tab-${t}`)?.classList.toggle('hidden', t !== tabName);
  });

  renderAllKDS();
}

/* ==========================================================================
   TAB 1: Tablero Kanban / KDS con Temporizadores SLA en Vivo
   ========================================================================== */
function getSLALevel(order) {
  if (!['pending', 'preparing', 'ready'].includes(order.status)) return 'normal';
  const mins = (Date.now() - order.createdAt) / 60000;
  if (mins >= APP_CONFIG.slaCriticalMinutes) return 'critical';
  if (mins >= APP_CONFIG.slaWarningMinutes) return 'warn';
  return 'normal';
}

function renderKanbanBoard() {
  const orders = store.state.orders || [];
  const todayISO = getLocalDateISO(new Date());

  const pending = orders.filter((o) => o.status === 'pending').sort((a, b) => a.createdAt - b.createdAt);
  const preparing = orders.filter((o) => o.status === 'preparing').sort((a, b) => a.createdAt - b.createdAt);
  const ready = orders.filter((o) => o.status === 'ready').sort((a, b) => a.createdAt - b.createdAt);
  const closedToday = orders.filter(
    (o) =>
      (o.status === 'delivered' || o.status === 'cancelled') &&
      getLocalDateISO(new Date(o.createdAt)) === todayISO
  );

  document.getElementById('kds-pending-badge').textContent = String(pending.length + preparing.length);
  document.getElementById('col-count-pending').textContent = String(pending.length);
  document.getElementById('col-count-preparing').textContent = String(preparing.length);
  document.getElementById('col-count-ready').textContent = String(ready.length);
  document.getElementById('kds-closed-count').textContent = String(closedToday.length);

  renderKanbanColumn('kanban-col-pending', pending, 'Sin comandas pendientes');
  renderKanbanColumn('kanban-col-preparing', preparing, 'Plancha libre por ahora');
  renderKanbanColumn('kanban-col-ready', ready, 'Sin pedidos esperando entrega');

  const closedPanel = document.getElementById('kds-closed-panel');
  const closedGrid = document.getElementById('kds-closed-grid');
  if (closedPanel && closedGrid) {
    closedPanel.classList.toggle('hidden', !kdsState.showClosedOrders);
    if (kdsState.showClosedOrders) {
      closedGrid.innerHTML = closedToday.length
        ? closedToday.map((o) => buildOrderCardHTML(o)).join('')
        : '<div style="color:var(--text-muted);font-size:0.88rem;">Aún no hay pedidos entregados o cancelados hoy.</div>';
    }
  }
}

function renderKanbanColumn(containerId, list, emptyMsg) {
  const el = document.getElementById(containerId);
  if (!el) return;
  if (!list.length) {
    el.innerHTML = `<div style="text-align:center;padding:28px 12px;color:var(--text-muted);font-size:0.85rem;border:1px dashed var(--border-subtle);border-radius:var(--radius-sm);">${escapeHTML(emptyMsg)}</div>`;
    return;
  }
  el.innerHTML = list.map((o) => buildOrderCardHTML(o)).join('');
}

function buildOrderCardHTML(order) {
  const sla = getSLALevel(order);
  const slaClass = sla === 'critical' ? 'sla-critical' : sla === 'warn' ? 'sla-warn' : '';
  const elapsedMs =
    order.status === 'delivered' && order.completedAt
      ? order.completedAt - order.createdAt
      : order.status === 'cancelled' && order.cancelledAt
      ? order.cancelledAt - order.createdAt
      : Date.now() - order.createdAt;

  const nextActionMap = {
    pending: { next: 'preparing', label: '🔥 Iniciar Preparación', cls: 'btn-gold' },
    preparing: { next: 'ready', label: '✅ Marcar Listo', cls: 'btn-lime' },
    ready: { next: 'delivered', label: '📦 Entregado', cls: 'btn-primary' },
  };
  const nextAct = nextActionMap[order.status];

  const itemsHtml = order.items
    .map((item) => {
      const subParts = [
        item.extraLabel ? `⭐ ${item.extraLabel}` : '',
        item.preparation || '',
        item.notes ? `📝 ${item.notes}` : '',
      ].filter(Boolean);
      return `
        <div class="kds-item-row">
          <div>
            <span class="kds-item-qty">${item.quantity}x</span>
            <strong>${escapeHTML(item.name)}</strong>
          </div>
          ${subParts.length ? `<div class="kds-item-sub">${escapeHTML(subParts.join(' • '))}</div>` : ''}
        </div>
      `;
    })
    .join('');

  return `
    <article class="kds-card status-${order.status} ${slaClass}" data-order-id="${escapeHTML(order.id)}">
      <div class="kds-card-head">
        <div>
          <div class="kds-folio">${escapeHTML(order.folio)}</div>
          <div style="font-size:0.88rem;font-weight:700;">${escapeHTML(order.customerName)}</div>
          <div style="font-size:0.76rem;color:var(--text-secondary);">
            ${escapeHTML(order.modality)}${order.tableNumber ? ` • ${escapeHTML(order.tableNumber)}` : ''} • ${escapeHTML(order.paymentMethod)} • ${formatTime(order.createdAt)}
          </div>
        </div>
        <div style="text-align:right;">
          <div class="kds-timer ${slaClass}" data-timer-order="${escapeHTML(order.id)}" data-created="${order.createdAt}" data-active="${['pending', 'preparing', 'ready'].includes(order.status)}">
            ⏱ ${formatDuration(elapsedMs)}
          </div>
          <div style="font-family:var(--font-mono);font-size:0.82rem;color:var(--accent-lime);margin-top:4px;font-weight:700;">
            ${formatMXN(order.totalCents)}
          </div>
        </div>
      </div>

      <div class="kds-items-list">${itemsHtml}</div>

      ${order.kitchenNote ? `<div class="kds-note-box">📌 Nota cocina: ${escapeHTML(order.kitchenNote)}</div>` : ''}
      ${order.cancelReason ? `<div class="kds-note-box" style="border-color:var(--status-cancelled);color:var(--status-cancelled);background:rgba(239,83,80,0.12);">❌ Cancelado: ${escapeHTML(order.cancelReason)}</div>` : ''}

      <div class="kds-card-actions">
        ${
          nextAct
            ? `<button type="button" class="btn btn-sm ${nextAct.cls}" style="flex:1;" data-advance-order="${escapeHTML(order.id)}" data-next-status="${nextAct.next}">${nextAct.label}</button>`
            : ''
        }
        <button type="button" class="btn btn-sm btn-secondary" data-print-order="${escapeHTML(order.id)}" title="Ver / Imprimir Comanda">🧾</button>
        ${
          nextAct
            ? `<button type="button" class="btn btn-sm btn-secondary" data-note-order="${escapeHTML(order.id)}" title="Nota interna">📝</button>
               <button type="button" class="btn btn-sm btn-danger" data-cancel-order="${escapeHTML(order.id)}" title="Cancelar pedido">✕</button>`
            : ''
        }
      </div>
    </article>
  `;
}

function startSLATimerLoop() {
  stopSLATimerLoop();
  kdsState.timerInterval = setInterval(() => {
    if (!isKDSVisible()) return;
    document.querySelectorAll('[data-timer-order][data-active="true"]').forEach((timerEl) => {
      const createdAt = Number(timerEl.dataset.created);
      const orderId = timerEl.dataset.timerOrder;
      const elapsedMs = Date.now() - createdAt;
      const mins = elapsedMs / 60000;

      timerEl.textContent = `⏱ ${formatDuration(elapsedMs)}`;

      const card = timerEl.closest('.kds-card');
      if (mins >= APP_CONFIG.slaCriticalMinutes) {
        timerEl.classList.remove('sla-warn');
        timerEl.classList.add('sla-critical');
        card?.classList.remove('sla-warn');
        card?.classList.add('sla-critical');
        if (!kdsState.slaAlertedIds.has(orderId)) {
          kdsState.slaAlertedIds.add(orderId);
          audioAlerts.playSlaAlert();
        }
      } else if (mins >= APP_CONFIG.slaWarningMinutes) {
        timerEl.classList.add('sla-warn');
        card?.classList.add('sla-warn');
      }
    });
  }, 1000);
}

function stopSLATimerLoop() {
  if (kdsState.timerInterval) {
    clearInterval(kdsState.timerInterval);
    kdsState.timerInterval = null;
  }
}

/* ==========================================================================
   Comanda Térmica (Vista Previa e Impresión)
   ========================================================================== */
function openThermalTicket(orderId) {
  const order = store.state.orders.find((o) => o.id === orderId);
  if (!order) return;

  const area = document.getElementById('thermal-print-area');
  area.innerHTML = `
    <div style="text-align:center;">
      <strong style="font-size:1.05rem;">TAQUERÍA VESO</strong><br />
      <span>COMANDA DE COCINA</span><br />
      <strong style="font-size:1.15rem;">${escapeHTML(order.folio)}</strong>
    </div>
    <hr />
    <div>
      <strong>Cliente:</strong> ${escapeHTML(order.customerName)}<br />
      <strong>Fecha:</strong> ${formatDateTime(order.createdAt)}<br />
      <strong>Modalidad:</strong> ${escapeHTML(order.modality)}${order.tableNumber ? ` (${escapeHTML(order.tableNumber)})` : ''}<br />
      <strong>Pago:</strong> ${escapeHTML(order.paymentMethod)}
    </div>
    <hr />
    ${order.items
      .map(
        (i) => `
      <div style="margin-bottom:6px;">
        <div style="display:flex;justify-content:space-between;">
          <strong>${i.quantity}x ${escapeHTML(i.name)}</strong>
          <span>${formatMXN(i.lineTotalCents)}</span>
        </div>
        ${i.extraLabel ? `<div style="padding-left:10px;">+ ${escapeHTML(i.extraLabel)}</div>` : ''}
        ${i.preparation ? `<div style="padding-left:10px;">Prep: ${escapeHTML(i.preparation)}</div>` : ''}
        ${i.notes ? `<div style="padding-left:10px;">Nota: ${escapeHTML(i.notes)}</div>` : ''}
      </div>
    `
      )
      .join('')}
    <hr />
    ${order.kitchenNote ? `<div><strong>Nota Cocina:</strong> ${escapeHTML(order.kitchenNote)}</div><hr />` : ''}
    <div style="display:flex;justify-content:space-between;font-size:1rem;">
      <strong>TOTAL</strong>
      <strong>${formatMXN(order.totalCents)}</strong>
    </div>
  `;

  document.getElementById('modal-thermal-ticket').classList.remove('hidden');
}

/* ==========================================================================
   TAB 2: Gestión de Menú, Precios y 86'd
   ========================================================================== */
function renderKDSMenuTab() {
  const proteinBar = document.getElementById('protein-86-bar');
  if (proteinBar) {
    proteinBar.innerHTML = PROTEINS.map((protein) => {
      const items = store.state.menu.filter(
        (m) => (m.protein || '').toLowerCase() === protein.toLowerCase()
      );
      const anyAvailable = items.some((m) => m.available);
      return `
        <button
          type="button"
          class="btn btn-sm ${anyAvailable ? 'btn-secondary' : 'btn-danger'}"
          data-toggle-protein="${escapeHTML(protein)}"
          data-next-avail="${!anyAvailable}"
        >
          ${anyAvailable ? '🟢' : '🔴'} ${escapeHTML(protein)} (${anyAvailable ? 'Activo' : '86 Agotado'})
        </button>
      `;
    }).join('');
  }

  const tbody = document.getElementById('kds-menu-tbody');
  if (!tbody) return;

  const q = kdsState.menuSearch.trim().toLowerCase();
  const filtered = store.state.menu.filter((m) => {
    if (kdsState.menuCatFilter !== 'Todos' && m.category !== kdsState.menuCatFilter) return false;
    if (q) {
      return `${m.name} ${m.category} ${m.protein || ''}`.toLowerCase().includes(q);
    }
    return true;
  });

  tbody.innerHTML = filtered
    .map(
      (item) => `
      <tr>
        <td>
          <label class="switch" title="${item.available ? 'Disponible' : 'Agotado (86)'}">
            <input type="checkbox" data-toggle-item="${escapeHTML(item.id)}" ${item.available ? 'checked' : ''} />
            <span class="switch-slider"></span>
          </label>
        </td>
        <td>
          <strong>${escapeHTML(item.icon || '🌮')} ${escapeHTML(item.name)}</strong>
          <div style="font-size:0.76rem;color:var(--text-secondary);">${escapeHTML(item.description || '')}</div>
        </td>
        <td><span class="badge badge-muted">${escapeHTML(item.category)}</span></td>
        <td style="font-family:var(--font-mono);color:var(--accent-lime);font-weight:700;">${formatMXN(item.priceCents)}</td>
        <td>${item.extraLabel && item.extraPriceCents ? `${escapeHTML(item.extraLabel)} (+${formatMXN(item.extraPriceCents)})` : '—'}</td>
        <td>
          <div style="display:flex;gap:6px;">
            <button type="button" class="btn btn-sm btn-secondary" data-edit-item="${escapeHTML(item.id)}">Editar</button>
            <button type="button" class="btn btn-sm btn-danger" data-delete-item="${escapeHTML(item.id)}">Eliminar</button>
          </div>
        </td>
      </tr>
    `
    )
    .join('');
}

function openMenuCrudModal(itemId = null) {
  const form = document.getElementById('form-menu-crud');
  form.reset();

  if (itemId) {
    const item = store.state.menu.find((m) => m.id === itemId);
    if (!item) return;
    document.getElementById('crud-modal-title').textContent = 'Editar Platillo / Bebida';
    document.getElementById('crud-item-id').value = item.id;
    document.getElementById('crud-name').value = item.name;
    document.getElementById('crud-category').value = item.category;
    document.getElementById('crud-price').value = fromCents(item.priceCents);
    document.getElementById('crud-protein').value = item.protein || '';
    document.getElementById('crud-icon').value = item.icon || '🌮';
    document.getElementById('crud-extra-label').value = item.extraLabel || '';
    document.getElementById('crud-extra-price').value = fromCents(item.extraPriceCents || 0);
    document.getElementById('crud-desc').value = item.description || '';
  } else {
    document.getElementById('crud-modal-title').textContent = 'Nuevo Platillo / Bebida';
    document.getElementById('crud-item-id').value = '';
    document.getElementById('crud-icon').value = '🌮';
    document.getElementById('crud-extra-price').value = '0';
  }

  document.getElementById('modal-menu-crud').classList.remove('hidden');
}

/* ==========================================================================
   TAB 3: Control de Insumos Críticos
   ========================================================================== */
function renderInventoryTab() {
  const grid = document.getElementById('kds-inventory-grid');
  if (!grid) return;

  grid.innerHTML = store.state.inventory
    .map((inv) => {
      const isCrit = inv.level <= 10;
      const isLow = inv.level > 10 && inv.level <= 25;
      const barColor = isCrit
        ? 'var(--status-cancelled)'
        : isLow
        ? 'var(--accent-gold)'
        : 'var(--accent-lime)';
      const statusBadge = isCrit
        ? '<span class="badge badge-danger">🔴 Crítico</span>'
        : isLow
        ? '<span class="badge badge-gold">🟡 Stock Bajo</span>'
        : '<span class="badge badge-lime">🟢 Óptimo</span>';

      return `
        <div class="inv-card ${isCrit ? 'critical-stock' : isLow ? 'low-stock' : ''}">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <div>
              <strong style="font-size:1.05rem;">${escapeHTML(inv.name)}</strong>
              <div style="font-size:0.76rem;color:var(--text-secondary);">Estación: ${escapeHTML(inv.unit)}</div>
            </div>
            ${statusBadge}
          </div>

          <div>
            <div style="display:flex;justify-content:space-between;font-size:0.84rem;margin-bottom:6px;">
              <span>Nivel actual</span>
              <strong style="font-family:var(--font-mono);color:${barColor};">${inv.level}%</strong>
            </div>
            <div class="progress-track">
              <div class="progress-fill" style="width:${inv.level}%;background:${barColor};"></div>
            </div>
          </div>

          <input
            type="range"
            min="0"
            max="100"
            step="5"
            value="${inv.level}"
            data-inv-slider="${escapeHTML(inv.id)}"
            style="width:100%;accent-color:var(--accent-fire);cursor:pointer;"
          />

          <div style="display:flex;flex-wrap:wrap;gap:6px;">
            <button type="button" class="btn btn-sm btn-secondary" data-inv-delta="${escapeHTML(inv.id)}" data-delta="-10">−10%</button>
            <button type="button" class="btn btn-sm btn-secondary" data-inv-delta="${escapeHTML(inv.id)}" data-delta="10">+10%</button>
            <button type="button" class="btn btn-sm btn-lime" data-inv-set="${escapeHTML(inv.id)}" data-level="100">Rellenar</button>
            <button type="button" class="btn btn-sm btn-danger" data-inv-set="${escapeHTML(inv.id)}" data-level="0" data-protein="${escapeHTML(inv.proteinKey || '')}">Agotado</button>
          </div>
        </div>
      `;
    })
    .join('');
}

/* ==========================================================================
   TAB 4: Métricas, Corte de Caja y Exportación CSV
   ========================================================================== */
function getFilteredAnalyticsOrders() {
  return store.state.orders.filter((o) => {
    const orderDate = getLocalDateISO(new Date(o.createdAt));
    if (kdsState.analyticsDate && orderDate !== kdsState.analyticsDate) return false;
    if (kdsState.analyticsStatus !== 'all' && o.status !== kdsState.analyticsStatus) return false;
    return true;
  });
}

function renderAnalyticsTab() {
  const ordersForDate = store.state.orders.filter(
    (o) => !kdsState.analyticsDate || getLocalDateISO(new Date(o.createdAt)) === kdsState.analyticsDate
  );
  const validOrders = ordersForDate.filter((o) => o.status !== 'cancelled');
  const completedOrders = ordersForDate.filter((o) => o.status === 'delivered');
  const cancelledOrders = ordersForDate.filter((o) => o.status === 'cancelled');

  const totalSalesCents = validOrders.reduce((sum, o) => sum + Number(o.totalCents || 0), 0);
  const avgTicketCents = validOrders.length ? Math.round(totalSalesCents / validOrders.length) : 0;

  // Tiempo promedio de preparación (de createdAt a readyAt o completedAt)
  const prepDurations = validOrders
    .filter((o) => o.readyAt || o.completedAt)
    .map((o) => ((o.readyAt || o.completedAt) - o.createdAt) / 60000);
  const avgPrepMin = prepDurations.length
    ? (prepDurations.reduce((a, b) => a + b, 0) / prepDurations.length).toFixed(1)
    : '0.0';

  // Platillo estrella
  const dishCounts = {};
  validOrders.forEach((o) => {
    o.items.forEach((i) => {
      dishCounts[i.name] = (dishCounts[i.name] || 0) + i.quantity;
    });
  });
  const topDishEntry = Object.entries(dishCounts).sort((a, b) => b[1] - a[1])[0];
  const topDishText = topDishEntry ? `${topDishEntry[0]} (${topDishEntry[1]})` : 'Sin datos';

  const kpiGrid = document.getElementById('analytics-kpi-grid');
  if (kpiGrid) {
    kpiGrid.innerHTML = `
      <div class="kpi-card">
        <span class="kpi-label">Ventas Totales</span>
        <span class="kpi-value lime">${formatMXN(totalSalesCents)}</span>
        <span style="font-size:0.76rem;color:var(--text-secondary);">${validOrders.length} pedidos válidos</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Ticket Promedio</span>
        <span class="kpi-value">${formatMXN(avgTicketCents)}</span>
        <span style="font-size:0.76rem;color:var(--text-secondary);">Por orden activa/entregada</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Completados vs. Cancelados</span>
        <span class="kpi-value fire">${completedOrders.length} / ${cancelledOrders.length}</span>
        <span style="font-size:0.76rem;color:var(--text-secondary);">En el periodo seleccionado</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Tiempo Prom. Preparación</span>
        <span class="kpi-value gold">${avgPrepMin} min</span>
        <span style="font-size:0.76rem;color:var(--text-secondary);">Meta SLA: &lt; 10 min</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Platillo Estrella</span>
        <span class="kpi-value" style="font-size:1.05rem;font-family:var(--font-display);">${escapeHTML(topDishText)}</span>
        <span style="font-size:0.76rem;color:var(--text-secondary);">Mayor volumen vendido</span>
      </div>
    `;
  }

  // Desglose por Modalidad
  const modCounts = { 'Para Aquí': { count: 0, cents: 0 }, 'Para Llevar': { count: 0, cents: 0 } };
  validOrders.forEach((o) => {
    const key = o.modality === 'Para Llevar' ? 'Para Llevar' : 'Para Aquí';
    modCounts[key].count++;
    modCounts[key].cents += o.totalCents;
  });

  document.getElementById('analytics-modality-breakdown').innerHTML = Object.entries(modCounts)
    .map(
      ([label, info]) => `
      <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--border-subtle);">
        <span>${escapeHTML(label)} (${info.count})</span>
        <strong style="font-family:var(--font-mono);color:var(--accent-lime);">${formatMXN(info.cents)}</strong>
      </div>
    `
    )
    .join('');

  // Desglose por Pago
  const payCounts = { Efectivo: 0, 'Transferencia SPEI': 0 };
  validOrders.forEach((o) => {
    const key = o.paymentMethod === 'Transferencia' ? 'Transferencia SPEI' : o.paymentMethod;
    payCounts[key] = (payCounts[key] || 0) + o.totalCents;
  });

  document.getElementById('analytics-payment-breakdown').innerHTML = Object.entries(payCounts)
    .map(
      ([label, cents]) => `
      <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--border-subtle);">
        <span>${escapeHTML(label)}</span>
        <strong style="font-family:var(--font-mono);color:var(--accent-lime);">${formatMXN(cents)}</strong>
      </div>
    `
    )
    .join('');

  // Tabla de Historial Filtrable
  const filteredOrders = getFilteredAnalyticsOrders();
  const ordersTbody = document.getElementById('analytics-orders-tbody');
  const statusLabels = {
    pending: '<span class="badge badge-fire">Pendiente</span>',
    preparing: '<span class="badge badge-gold">Preparación</span>',
    ready: '<span class="badge badge-lime">Listo</span>',
    delivered: '<span class="badge badge-muted">Entregado</span>',
    cancelled: '<span class="badge badge-danger">Cancelado</span>',
  };

  ordersTbody.innerHTML = filteredOrders.length
    ? filteredOrders
        .map(
          (o) => `
        <tr>
          <td style="font-family:var(--font-mono);font-weight:700;">${escapeHTML(o.folio)}</td>
          <td>${formatTime(o.createdAt)}</td>
          <td>${escapeHTML(o.customerName)}</td>
          <td>${escapeHTML(o.modality)}${o.tableNumber ? ` (${escapeHTML(o.tableNumber)})` : ''}</td>
          <td>${escapeHTML(o.paymentMethod)}</td>
          <td>${o.items.reduce((s, i) => s + i.quantity, 0)} pzas</td>
          <td style="font-family:var(--font-mono);color:var(--accent-lime);font-weight:700;">${formatMXN(o.totalCents)}</td>
          <td>${statusLabels[o.status] || escapeHTML(o.status)}</td>
          <td><button type="button" class="btn btn-sm btn-secondary" data-print-order="${escapeHTML(o.id)}">🧾</button></td>
        </tr>
      `
        )
        .join('')
    : '<tr><td colspan="9" style="text-align:center;color:var(--text-muted);padding:24px;">No hay pedidos para los filtros seleccionados.</td></tr>';

  // Tabla de Auditoría
  const auditTbody = document.getElementById('analytics-audit-tbody');
  auditTbody.innerHTML = store.state.audit.length
    ? store.state.audit
        .slice(0, 30)
        .map(
          (log) => `
        <tr>
          <td style="font-family:var(--font-mono);font-size:0.8rem;">${formatDateTime(log.timestamp)}</td>
          <td><span class="badge badge-muted">${escapeHTML(log.role)}</span></td>
          <td><strong>${escapeHTML(log.action)}</strong></td>
          <td style="color:var(--text-secondary);">${escapeHTML(log.detail)}</td>
        </tr>
      `
        )
        .join('')
    : '<tr><td colspan="4" style="text-align:center;color:var(--text-muted);padding:18px;">Sin registros de auditoría aún.</td></tr>';
}

function exportDailyCSV() {
  const orders = getFilteredAnalyticsOrders();
  if (!orders.length) {
    showToast('Sin datos para exportar', 'No hay pedidos en la fecha/filtro seleccionado.', 'warn');
    return;
  }

  const csvCell = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
  const headers = [
    'Folio',
    'FechaHora',
    'Cliente',
    'Modalidad',
    'Mesa',
    'MetodoPago',
    'Estado',
    'Articulos',
    'TotalMXN',
    'MotivoCancelacion',
  ];

  const rows = orders.map((o) => {
    const itemsSummary = o.items
      .map((i) => `${i.quantity}x ${i.name}${i.extraLabel ? ` [${i.extraLabel}]` : ''}`)
      .join(' | ');
    return [
      o.folio,
      formatDateTime(o.createdAt),
      o.customerName,
      o.modality,
      o.tableNumber || '',
      o.paymentMethod,
      o.status,
      itemsSummary,
      fromCents(o.totalCents).toFixed(2),
      o.cancelReason || '',
    ]
      .map(csvCell)
      .join(',');
  });

  const csvContent = `\uFEFF${headers.map(csvCell).join(',')}\n${rows.join('\n')}`;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `corte_taqueria_veso_${kdsState.analyticsDate || 'historico'}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  store.addAuditLog(
    kdsState.session?.role || 'Cocina',
    'Exportación CSV',
    `Corte ${kdsState.analyticsDate} (${orders.length} pedidos)`
  );
  showToast('Corte exportado', `Se descargó el archivo CSV con ${orders.length} registros.`, 'success');
}

/* ==========================================================================
   Modal Prompt Reutilizable (Nota de Cocina / Motivo de Cancelación)
   ========================================================================== */
function openKDSPrompt({ title, desc, label, initialValue = '', placeholder = '', onConfirm }) {
  document.getElementById('kds-prompt-title').textContent = title;
  document.getElementById('kds-prompt-desc').textContent = desc;
  document.getElementById('kds-prompt-label').textContent = label;
  const input = document.getElementById('kds-prompt-input');
  input.value = initialValue;
  input.placeholder = placeholder;
  kdsState.promptCallback = onConfirm;
  document.getElementById('modal-kds-prompt').classList.remove('hidden');
  input.focus();
}

/* ==========================================================================
   Generador de Comanda de Prueba (Para demostración rápida en KDS)
   ========================================================================== */
async function createSampleTestOrder() {
  const available = store.state.menu.filter((m) => m.available);
  if (!available.length) {
    showToast('Menú agotado', 'Reactiva al menos un platillo para crear una comanda de prueba.', 'warn');
    return;
  }
  const sampleItems = available.slice(0, 2).map((m) => ({
    itemId: m.id,
    name: m.name,
    category: m.category,
    quantity: 2,
    unitCents: m.priceCents,
    extraLabel: '',
    preparation: m.isDrink ? '' : 'Con Todo',
    notes: m.isDrink ? '' : 'Salsa roja aparte',
  }));

  const names = ['Sofía R.', 'Diego M.', 'Valeria T.', 'Mateo G.', 'Camila H.'];
  const customerName = names[Math.floor(Math.random() * names.length)];
  const modality = Math.random() > 0.5 ? 'Para Aquí' : 'Para Llevar';

  await store.createOrder({
    customerName,
    modality,
    tableNumber: modality === 'Para Aquí' ? `Mesa ${Math.floor(Math.random() * 8) + 1}` : '',
    paymentMethod: 'Efectivo',
    items: sampleItems,
  });
}

/* ==========================================================================
   Eventos del DOM (KDS y PIN)
   ========================================================================== */
function bindKDSEvents() {
  // Botones para abrir PIN desde sitio cliente
  document.getElementById('btn-open-pin-nav')?.addEventListener('click', openPinModal);
  document.getElementById('btn-open-pin-footer')?.addEventListener('click', openPinModal);

  // Teclado táctil PIN
  document.getElementById('pin-keypad')?.addEventListener('click', (e) => {
    const keyBtn = e.target.closest('[data-key]');
    if (!keyBtn) return;
    handlePinKey(keyBtn.dataset.key);
  });

  document.getElementById('btn-pin-submit')?.addEventListener('click', submitPin);

  // Soporte de teclado físico cuando el modal de PIN está abierto
  document.addEventListener('keydown', (e) => {
    const pinModal = document.getElementById('modal-pin');
    if (!pinModal || pinModal.classList.contains('hidden')) return;
    if (/^\d$/.test(e.key)) handlePinKey(e.key);
    else if (e.key === 'Backspace') handlePinKey('back');
    else if (e.key === 'Enter') submitPin();
    else if (e.key === 'Escape') pinModal.classList.add('hidden');
  });

  // Navegación superior KDS
  document.querySelectorAll('[data-kds-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchKDSTab(btn.dataset.kdsTab));
  });

  document.getElementById('btn-kds-sound')?.addEventListener('click', () => {
    audioAlerts.toggleMute();
    updateSoundButton();
  });

  document.getElementById('btn-kds-test-order')?.addEventListener('click', createSampleTestOrder);
  document.getElementById('btn-kds-to-customer')?.addEventListener('click', () => exitKDSView(false));
  document.getElementById('btn-kds-logout')?.addEventListener('click', () => exitKDSView(true));

  document.getElementById('btn-toggle-closed-orders')?.addEventListener('click', () => {
    kdsState.showClosedOrders = !kdsState.showClosedOrders;
    renderKanbanBoard();
  });

  // Acciones delegadas en el KDS (Tarjetas Kanban y Tabla Historial)
  document.getElementById('kds-view')?.addEventListener('click', async (e) => {
    const role = kdsState.session?.role || 'Cocina';

    // Avanzar estado
    const advBtn = e.target.closest('[data-advance-order]');
    if (advBtn) {
      await store.updateOrderStatus(advBtn.dataset.advanceOrder, advBtn.dataset.nextStatus, {
        actorRole: role,
      });
      audioAlerts.playStatusChime();
      showToast('Estado actualizado', `Comanda movida a ${advBtn.dataset.nextStatus}.`, 'success', 2000);
      return;
    }

    // Imprimir / ver ticket térmico
    const printBtn = e.target.closest('[data-print-order]');
    if (printBtn) {
      openThermalTicket(printBtn.dataset.printOrder);
      return;
    }

    // Nota interna de cocina
    const noteBtn = e.target.closest('[data-note-order]');
    if (noteBtn) {
      const order = store.state.orders.find((o) => o.id === noteBtn.dataset.noteOrder);
      if (!order) return;
      openKDSPrompt({
        title: `Nota interna — ${order.folio}`,
        desc: 'Agrega una indicación visible solo para el equipo de cocina.',
        label: 'Nota de cocina',
        initialValue: order.kitchenNote || '',
        placeholder: 'Ej. Cliente pidió limones extra...',
        onConfirm: async (val) => {
          await store.updateKitchenNote(order.id, val, role);
          showToast('Nota guardada', order.folio, 'success', 2200);
        },
      });
      return;
    }

    // Cancelar pedido con motivo
    const cancelBtn = e.target.closest('[data-cancel-order]');
    if (cancelBtn) {
      const order = store.state.orders.find((o) => o.id === cancelBtn.dataset.cancelOrder);
      if (!order) return;
      openKDSPrompt({
        title: `Cancelar pedido — ${order.folio}`,
        desc: 'Registra el motivo de la cancelación para el reporte de auditoría.',
        label: 'Motivo de cancelación *',
        placeholder: 'Ej. Cliente canceló en barra / Producto agotado',
        onConfirm: async (val) => {
          await store.updateOrderStatus(order.id, 'cancelled', {
            actorRole: role,
            cancelReason: val || 'Cancelado por cocina',
          });
          showToast('Pedido cancelado', `${order.folio} fue cancelado.`, 'error', 2800);
        },
      });
      return;
    }

    // Corte rápido por proteína (86'd)
    const protBtn = e.target.closest('[data-toggle-protein]');
    if (protBtn) {
      const protein = protBtn.dataset.toggleProtein;
      const nextAvail = protBtn.dataset.nextAvail === 'true';
      await store.toggleProteinAvailability(protein, nextAvail, role);
      showToast(
        nextAvail ? `${protein} reactivado` : `${protein} marcado agotado (86)`,
        'El menú público se actualizó en tiempo real.',
        nextAvail ? 'success' : 'warn'
      );
      return;
    }

    // Editar platillo
    const editBtn = e.target.closest('[data-edit-item]');
    if (editBtn) {
      openMenuCrudModal(editBtn.dataset.editItem);
      return;
    }

    // Eliminar platillo
    const delBtn = e.target.closest('[data-delete-item]');
    if (delBtn) {
      const item = store.state.menu.find((m) => m.id === delBtn.dataset.deleteItem);
      if (!item) return;
      const ok = await showConfirmModal({
        title: 'Eliminar producto del catálogo',
        message: `¿Seguro que deseas eliminar "${item.name}" permanentemente del menú?`,
        confirmText: 'Sí, eliminar',
      });
      if (ok) {
        await store.deleteMenuItem(item.id, role);
        showToast('Producto eliminado', item.name, 'info');
      }
      return;
    }

    // Controles rápidos de inventario
    const invDelta = e.target.closest('[data-inv-delta]');
    if (invDelta) {
      const inv = store.state.inventory.find((i) => i.id === invDelta.dataset.invDelta);
      if (inv) {
        await store.updateInventoryLevel(inv.id, inv.level + Number(invDelta.dataset.delta), role);
      }
      return;
    }

    const invSet = e.target.closest('[data-inv-set]');
    if (invSet) {
      const level = Number(invSet.dataset.level);
      await store.updateInventoryLevel(invSet.dataset.invSet, level, role);
      if (level === 0 && invSet.dataset.protein) {
        await store.toggleProteinAvailability(invSet.dataset.protein, false, role);
        showToast(
          'Stock en 0% y menú pausado',
          `Se pausaron los platillos de ${invSet.dataset.protein} en el sitio público.`,
          'warn'
        );
      }
    }
  });

  // Switch individual 86'd y slider de inventario
  document.getElementById('kds-view')?.addEventListener('change', async (e) => {
    const role = kdsState.session?.role || 'Cocina';
    if (e.target.matches('[data-toggle-item]')) {
      await store.toggleMenuItemAvailability(e.target.dataset.toggleItem, e.target.checked, role);
    } else if (e.target.matches('[data-inv-slider]')) {
      await store.updateInventoryLevel(e.target.dataset.invSlider, e.target.value, role);
    }
  });

  // Filtros de menú KDS
  document.getElementById('kds-menu-search')?.addEventListener('input', (e) => {
    kdsState.menuSearch = e.target.value;
    renderKDSMenuTab();
  });

  document.getElementById('kds-menu-cat-filter')?.addEventListener('change', (e) => {
    kdsState.menuCatFilter = e.target.value;
    renderKDSMenuTab();
  });

  document.getElementById('btn-add-menu-item')?.addEventListener('click', () => openMenuCrudModal(null));

  // Guardar CRUD Menú
  document.getElementById('form-menu-crud')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const role = kdsState.session?.role || 'Admin';
    const data = {
      id: document.getElementById('crud-item-id').value || null,
      name: document.getElementById('crud-name').value,
      category: document.getElementById('crud-category').value,
      price: Number(document.getElementById('crud-price').value),
      protein: document.getElementById('crud-protein').value,
      icon: document.getElementById('crud-icon').value,
      extraLabel: document.getElementById('crud-extra-label').value,
      extraPrice: Number(document.getElementById('crud-extra-price').value || 0),
      description: document.getElementById('crud-desc').value,
    };

    if (!data.name.trim() || data.price <= 0) {
      showToast('Datos incompletos', 'Verifica el nombre y precio del producto.', 'warn');
      return;
    }

    await store.saveMenuItem(data, role);
    document.getElementById('modal-menu-crud').classList.add('hidden');
    showToast('Catálogo actualizado', `${data.name} guardado correctamente.`, 'success');
  });

  // Confirmar prompt KDS (nota o cancelación)
  document.getElementById('btn-kds-prompt-confirm')?.addEventListener('click', async () => {
    const val = document.getElementById('kds-prompt-input').value;
    document.getElementById('modal-kds-prompt').classList.add('hidden');
    if (kdsState.promptCallback) {
      const cb = kdsState.promptCallback;
      kdsState.promptCallback = null;
      await cb(val);
    }
  });

  // Imprimir comanda térmica
  document.getElementById('btn-print-thermal')?.addEventListener('click', () => window.print());

  // Filtros de analíticas y exportación CSV
  document.getElementById('analytics-date-filter')?.addEventListener('change', (e) => {
    kdsState.analyticsDate = e.target.value;
    renderAnalyticsTab();
  });

  document.getElementById('analytics-status-filter')?.addEventListener('change', (e) => {
    kdsState.analyticsStatus = e.target.value;
    renderAnalyticsTab();
  });

  document.getElementById('btn-export-csv')?.addEventListener('click', exportDailyCSV);
}

initKDS();
