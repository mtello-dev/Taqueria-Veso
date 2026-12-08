/**
 * ============================================================================
 * Taquería VESO — Configuración de Firebase (SDK Modular v10+ vía CDN)
 * ============================================================================
 *
 * INSTRUCCIONES PARA ACTIVAR FIREBASE FIRESTORE EN PRODUCCIÓN:
 * 1. Crea un proyecto en https://console.firebase.google.com/
 * 2. Activa Cloud Firestore en modo producción.
 * 3. Registra una App Web y pega tus credenciales reales en `firebaseConfig`.
 * 4. Mientras `apiKey` sea "TU_API_KEY" o esté vacía, la plataforma operará
 *    automáticamente en Modo Respaldo Local (localStorage + BroadcastChannel),
 *    sincronizando en tiempo real entre pestañas del navegador sin errores.
 *
 * ============================================================================
 * REGLAS DE SEGURIDAD RECOMENDADAS PARA FIRESTORE (PRODUCCIÓN):
 * ============================================================================
 * ⚠️ IMPORTANTE DE SEGURIDAD FRONTEND:
 * Un PIN en el cliente sirve para agilidad operativa (POS/KDS en tablet local),
 * NO sustituye autenticación criptográfica en la nube. Para producción real:
 * - Habilita Firebase Authentication (Email/Password o Anonymous + Custom Claims
 *   para roles `kitchen` y `admin`).
 * - Aplica las siguientes reglas en Firestore > Reglas:
 *
 * rules_version = '2';
 * service cloud.firestore {
 *   match /databases/{database}/documents {
 *     // Menú público de solo lectura; solo personal autenticado puede editar
 *     match /menu_items/{itemId} {
 *       allow read: if true;
 *       allow write: if request.auth != null && request.auth.token.role in ['kitchen', 'admin'];
 *     }
 *
 *     // Clientes pueden crear pedidos válidos y leer su propio pedido por folio;
 *     // solo cocina/admin puede actualizar estados o cancelar.
 *     match /orders/{orderId} {
 *       allow create: if request.resource.data.keys().hasAll(['folio', 'customerName', 'items', 'totalCents', 'status'])
 *                     && request.resource.data.status == 'pending'
 *                     && request.resource.data.totalCents > 0;
 *       allow read: if true;
 *       allow update, delete: if request.auth != null && request.auth.token.role in ['kitchen', 'admin'];
 *     }
 *
 *     // Inventario y auditoría restringidos a personal autorizado
 *     match /inventory/{invId} {
 *       allow read, write: if request.auth != null && request.auth.token.role in ['kitchen', 'admin'];
 *     }
 *     match /audit_logs/{logId} {
 *       allow read: if request.auth != null && request.auth.token.role == 'admin';
 *       allow create: if request.auth != null && request.auth.token.role in ['kitchen', 'admin'];
 *       allow update, delete: if false;
 *     }
 *     match /meta/{docId} {
 *       allow read, write: if true; // Para contador atómico de folios (mejorar con Cloud Function en escala alta)
 *     }
 *   }
 * }
 */

export const APP_CONFIG = {
  restaurantName: 'Taquería VESO',
  whatsappNumber: '524871005818', // Formato internacional WhatsApp México (52 + 4871005818)
  slaWarningMinutes: 10,
  slaCriticalMinutes: 15,
  pins: {
    kitchen: '2026', // Acceso rápido a Cocina (Comandas, 86'd, Insumos)
    admin: '9026',   // Acceso completo Administrador (incluye eliminación y auditoría)
  },
};

export const firebaseConfig = {
  apiKey: 'AIzaSyC7B6LbNonY2A1udYFynYOIriEeZfQfsWU',
  authDomain: 'taqueria-veso.firebaseapp.com',
  projectId: 'taqueria-veso',
  storageBucket: 'taqueria-veso.firebasestorage.app',
  messagingSenderId: '249380703401',
  appId: '1:249380703401:web:f268d70cba3844c4d56db8',
  measurementId: 'G-SRY3TZRP82',
};

/**
 * Determina si el desarrollador ya insertó credenciales reales de Firebase.
 */
export function isFirebaseConfigured() {
  return Boolean(
    firebaseConfig.apiKey &&
    firebaseConfig.apiKey !== 'TU_API_KEY' &&
    firebaseConfig.projectId &&
    firebaseConfig.projectId !== 'tu-proyecto'
  );
}

/**
 * Inicializa Firebase SDK v10+ modular desde CDN únicamente si hay credenciales reales.
 * Evita peticiones fallidas cuando se ejecuta en modo demostración / GitHub Pages sin claves.
 */
export async function initFirebaseServices() {
  if (!isFirebaseConfigured()) {
    return null;
  }

  try {
    const appMod = await import('https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js');
    const fsMod = await import('https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js');

    const app = appMod.getApps().length
      ? appMod.getApp()
      : appMod.initializeApp(firebaseConfig);
    const db = fsMod.getFirestore(app);

    return { app, db, fs: fsMod };
  } catch (error) {
    console.warn('[VESO] No se pudo inicializar Firebase, activando respaldo local:', error);
    return null;
  }
}
