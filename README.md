# 🌮 Taquería VESO — Plataforma Web Pública + KDS (POS en Tiempo Real)

Plataforma web integral en **Dark Mode nocturno** diseñada para **Taquería VESO**, compuesta por dos módulos conectados en tiempo real y 100% compatible con **GitHub Pages** (sin compilación obligatoria y con rutas relativas).

## Arquitectura del Repositorio

```text
taqueria/
├── index.html              # Interfaz unificada (Sitio Clientes + Panel KDS + Modales POS)
├── css/
│   └── styles.css          # Sistema de diseño Dark Mode, Kanban KDS, SLA e impresión térmica
├── js/
│   ├── firebase-config.js  # Credenciales Firebase v10+, PINs, WhatsApp y Reglas Firestore
│   ├── store.js            # Capa de datos dual: Firestore en vivo + Respaldo Local (BroadcastChannel)
│   ├── audio-alerts.js     # Timbre de cocina y tonos POS sintéticos (Web Audio API)
│   ├── customer-ui.js      # Menú interactivo, configurador, carrito, seguimiento y WhatsApp
│   └── kitchen-kds.js      # Acceso PIN, Kanban SLA, 86'd, CRUD menú, insumos, métricas y CSV
├── CNAME                   # Dominio personalizado para GitHub Pages (editar antes de publicar)
├── .nojekyll               # Desactiva procesamiento Jekyll en GitHub Pages
└── README.md
```

## Credenciales de Demostración (PIN KDS)

- **PIN Cocina:** `2026`
- **PIN Administrador:** `9026`

*(Modificables en `js/firebase-config.js` dentro de `APP_CONFIG.pins`).*

## Despliegue en GitHub Pages

1. **Inicializar y subir a GitHub:**
   ```bash
   cd taqueria
   git init
   git add .
   git commit -m "feat: plataforma Taquería VESO (Web + KDS)"
   git branch -M main
   git remote add origin https://github.com/TU-USUARIO/taqueria-veso.git
   git push -u origin main
   ```
2. **Activar GitHub Pages:**
   - Ve a **Settings → Pages** en tu repositorio.
   - En **Source**, selecciona **Deploy from a branch** → rama `main` → carpeta `/ (root)` y guarda.
3. **Dominio Personalizado (Opcional):**
   - Edita el archivo `CNAME` con tu dominio real (o bórralo si usarás `https://TU-USUARIO.github.io/taqueria-veso/`).
   - En tu proveedor DNS configura los registros `A` apuntando a las IPs oficiales de GitHub Pages (`185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`) o un `CNAME` para subdominio (`www` → `TU-USUARIO.github.io`), y activa **Enforce HTTPS**.
4. **Conectar Firebase Firestore en Producción:**
   - Crea un proyecto en [Firebase Console](https://console.firebase.google.com/) y habilita **Cloud Firestore**.
   - Abre `js/firebase-config.js` y reemplaza los valores de `firebaseConfig` con las credenciales de tu app web.
   - Aplica las **Firestore Security Rules** documentadas en `js/firebase-config.js`.
   - Mientras no ingreses credenciales reales, la aplicación opera automáticamente en **Modo Respaldo Local** (`localStorage` + `BroadcastChannel`), sincronizando pedidos e inventario en tiempo real entre pestañas del mismo navegador.
